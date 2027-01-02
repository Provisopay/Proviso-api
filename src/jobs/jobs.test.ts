import { describe, expect, it } from "vitest";
import { SEED_ADDRESSES as A, SEED_CONTRACT as C, SEED_ORDERS, seedMemory } from "../db/seed.ts";
import { memoryOrgsRepo } from "../modules/orgs/repo.ts";
import { FakeAlerts, FakeChain, FakeMailer } from "../ports/fakes.ts";
import { compareBalances } from "./compare-balances.ts";
import { MAX_LAG_SECONDS, monitorPass } from "./monitoring.ts";
import { deadlineNotices, noticesFor, sendNotices } from "./notifications.ts";

// Tasks: A-12 (issues #17 and #25), A-15 (issue #21).

function chainMatchingSeed() {
  const chain = new FakeChain();
  const c = chain.addContract(C);
  c.budgets.set(1, {
    budgetId: 1,
    nameHash: "01".repeat(32),
    allocated: 10_000n,
    available: 7_600n,
    reserved: 2_000n,
    spent: 400n,
    active: true,
  });
  c.budgets.set(2, {
    budgetId: 2,
    nameHash: "02".repeat(32),
    allocated: 500n,
    available: 500n,
    reserved: 0n,
    spent: 0n,
    active: false,
  });
  c.treasury = { unallocated: 100n, custody: 100n + 7_600n + 2_000n + 500n };
  c.tokenBalance = c.treasury.custody + 5n;
  return { chain, c };
}

describe("hourly comparison", () => {
  it("is quiet when the index matches the contract", async () => {
    const data = seedMemory();
    const { chain } = chainMatchingSeed();
    const alerts = new FakeAlerts();
    expect(await compareBalances({ orgs: memoryOrgsRepo(data), chain, alerts }, C)).toEqual([]);
    expect(alerts.sent).toEqual([]);
  });

  it("a planted mismatch triggers an alert that names the place but no private data", async () => {
    const data = seedMemory();
    const { chain } = chainMatchingSeed();
    const alerts = new FakeAlerts();
    const row = data.budgets.get(`${C}:1`);
    if (row === undefined) throw new Error("seed");
    data.budgets.put({ ...row, available: 7_500n, spent: 500n });
    const mismatches = await compareBalances({ orgs: memoryOrgsRepo(data), chain, alerts }, C);
    expect(mismatches.map((m) => m.what)).toEqual(["budget 1 available", "budget 1 spent"]);
    expect(alerts.sent).toHaveLength(1);
    expect(alerts.sent[0]).toMatchObject({
      code: "balance-mismatch",
      severity: "urgent",
      contractId: C,
    });
    expect(alerts.sent[0]?.message).not.toContain("Science");
  });

  it("checks the custody equation and the token balance on the contract itself", async () => {
    const data = seedMemory();
    const { chain, c } = chainMatchingSeed();
    c.tokenBalance = c.treasury.custody - 1n;
    c.treasury = { ...c.treasury, custody: c.treasury.custody + 1n };
    const alerts = new FakeAlerts();
    const m = await compareBalances({ orgs: memoryOrgsRepo(data), chain, alerts }, C);
    expect(m.map((x) => x.what)).toEqual(["custody equation", "token balance"]);
  });

  it("a network failure is a warning, not a mismatch", async () => {
    const data = seedMemory();
    const { chain } = chainMatchingSeed();
    chain.down = true;
    const alerts = new FakeAlerts();
    expect(await compareBalances({ orgs: memoryOrgsRepo(data), chain, alerts }, C)).toEqual([]);
    expect(alerts.sent.map((a) => a.code)).toEqual(["compare-skipped"]);
  });
});

describe("monitoring", () => {
  it("alerts on lag above five minutes and on stale organizations", async () => {
    const alerts = new FakeAlerts();
    const codes = await monitorPass({ alerts, staleOrgs: async () => [C] }, [
      { contractId: C, applied: 0, skipped: 0, lagSeconds: MAX_LAG_SECONDS + 1, rebuilt: false },
      { contractId: "other", applied: 0, skipped: 0, lagSeconds: 10, rebuilt: false },
    ]);
    expect(codes).toEqual(["indexer-lag", "org-stale"]);
  });
});

describe("notifications", () => {
  function deps(mailer = new FakeMailer()) {
    const data = seedMemory();
    return {
      mailer,
      appUrl: "https://app.test",
      emailFor: async (address: string) =>
        data.users.first((u) => u.address === address)?.email ?? null,
      membersWithRole: async (_c: string, role: "approver" | "finance") =>
        data.orgMembers
          .find((m) => (m.roles & (role === "approver" ? 8 : 2)) !== 0)
          .map((m) => m.address),
      order: async (_c: string, poId: bigint) => data.purchaseOrders.get(`${C}:${poId}`),
    };
  }

  const event = (name: string, fields: Record<string, unknown>) => ({
    eventId: "1-0",
    ledger: 1,
    txHash: "t",
    name,
    fields,
    at: new Date(),
  });

  it("covers approvals, deliveries, payments and deadlines, linking to the app without details", async () => {
    const d = deps();
    const submitted = await noticesFor(
      d,
      C,
      event("po_submitted", { poId: SEED_ORDERS.pending.toString() }),
    );
    expect(submitted.map((n) => n.to).sort()).toEqual([
      "approver1@example.test",
      "approver2@example.test",
    ]);
    expect(submitted[0]?.text).toContain(`https://app.test/orgs/${C}/orders/1`);
    expect(submitted[0]?.text).not.toContain("Lab stools");
    const reserved = await noticesFor(d, C, event("po_reserved", { poId: "2" }));
    expect(reserved.map((n) => n.to).sort()).toEqual([
      "requester@example.test",
      "seller@example.test",
    ]);
    const delivered = await noticesFor(
      d,
      C,
      event("delivery_submitted", { poId: "7", number: "1" }),
    );
    expect(delivered.map((n) => n.to)).toEqual(["receiver@example.test"]);
    const paid = await noticesFor(d, C, event("payment_made", { poId: "4" }));
    expect(paid.map((n) => n.to).sort()).toEqual(["requester@example.test", "seller@example.test"]);
    const escalated = await noticesFor(
      d,
      C,
      event("delivery_escalated", { poId: "8", number: "1" }),
    );
    expect(escalated.map((n) => n.to)).toEqual(["arbiter@example.test"]);
    expect(await noticesFor(d, C, event("member_set", { member: A.admin }))).toEqual([]);
    expect(await noticesFor(d, C, event("po_submitted", { poId: "999" }))).toEqual([]);
  });

  it("deadline reminders go out within a day of the deadline, for active orders only", async () => {
    const d = deps();
    const orders = [
      {
        contractId: C,
        poId: 3n,
        seller: A.seller,
        requester: A.requester,
        deliveryDeadline: new Date("2027-01-31T00:00:00Z"),
        status: "Active",
      },
      {
        contractId: C,
        poId: 4n,
        seller: A.seller,
        requester: A.requester,
        deliveryDeadline: new Date("2027-01-31T00:00:00Z"),
        status: "Closed",
      },
    ];
    expect(await deadlineNotices(d, orders, new Date("2027-01-29T00:00:00Z"))).toEqual([]);
    const due = await deadlineNotices(d, orders, new Date("2027-01-30T12:00:00Z"));
    expect(due.map((n) => n.to)).toEqual(["seller@example.test", "requester@example.test"]);
    expect(await deadlineNotices(d, orders, new Date("2027-02-01T00:00:00Z"))).toEqual([]);
  });

  it("a failing mail server does not stop the rest", async () => {
    const mailer = new FakeMailer();
    mailer.failing = true;
    expect(await sendNotices(mailer, [{ to: "a@example.test", subject: "s", text: "t" }])).toEqual({
      sent: 0,
      failed: 1,
    });
    mailer.failing = false;
    expect(await sendNotices(mailer, [{ to: "a@example.test", subject: "s", text: "t" }])).toEqual({
      sent: 1,
      failed: 0,
    });
  });
});
