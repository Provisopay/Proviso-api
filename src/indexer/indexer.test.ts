import { describe, expect, it } from "vitest";
import { MemoryData } from "../db/memory.ts";
import { SEED_ADDRESSES as A, SEED_CODE_HASH, SEED_TOKEN, SEED_USER_IDS } from "../db/seed.ts";
import { FakeAlerts, FakeChain, FakeClock } from "../ports/fakes.ts";
import type { ChainDelivery, ChainOrder } from "../ports/index.ts";
import { followContract, indexOnce } from "./index.ts";
import {
  CursorTooOldError,
  type EventPage,
  type EventSource,
  eventId,
  type IndexedEvent,
} from "./reader.ts";
import { rebuildOrg } from "./rebuild.ts";
import { memoryIndexerStore } from "./store.ts";

// LOCKED path. Tasks: A-08 (issues #9, #10, #11), A-09 (issue #12).
// "Restart halfway loses and duplicates nothing." "Emptied chain tables are restored."

const C = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const HASH = "07".repeat(32);
const START = new Date("2027-01-01T00:00:00Z");

/** The canonical story: allocate 1,000, order 10 x 50, accept 8, close. As events. */
function story(): IndexedEvent[] {
  let ledger = 100;
  let index = 0;
  const at = () => new Date(START.getTime() + ledger * 5000);
  const ev = (name: string, fields: Record<string, unknown>, sameLedger = false): IndexedEvent => {
    if (!sameLedger) {
      ledger += 1;
      index = 0;
    } else index += 1;
    return {
      eventId: eventId(ledger, index),
      ledger,
      txHash: `${ledger}`.padStart(64, "0"),
      name,
      fields,
      at: at(),
    };
  };
  return [
    ev("org_initialized", { token: SEED_TOKEN }),
    ev("member_set", { member: A.admin, roles: "1" }),
    ev("member_set", { member: A.finance, roles: "2" }),
    ev("member_set", { member: A.requester, roles: "4" }),
    ev("member_set", { member: A.approver1, roles: "8" }),
    ev("member_set", { member: A.approver2, roles: "8" }),
    ev("member_set", { member: A.receiver, roles: "16" }),
    ev("deposited", { from: A.finance, amount: "1000", unallocated: "1000" }),
    ev("budget_created", { budgetId: "1", nameHash: "01".repeat(32) }),
    ev("budget_changed", {
      budgetId: "1",
      allocated: "1000",
      available: "1000",
      reserved: "0",
      spent: "0",
      active: true,
    }),
    ev("po_submitted", {
      poId: "1",
      budgetId: "1",
      requester: A.requester,
      seller: A.seller,
      total: "500",
      metadataHash: HASH,
    }),
    ev("po_approved", { poId: "1", approver: A.approver1 }),
    ev("po_approved", { poId: "1", approver: A.approver2 }),
    ev(
      "po_reserved",
      { poId: "1", budgetId: "1", amount: "500", available: "500", reserved: "500" },
      true,
    ),
    ev("po_acknowledged", { poId: "1" }),
    ev("delivery_submitted", { poId: "1", number: "1", claimed: ["10"], evidenceHash: HASH }),
    ev("delivery_reviewed", { poId: "1", number: "1", accepted: ["8"] }),
    ev(
      "payment_made",
      {
        poId: "1",
        budgetId: "1",
        number: "1",
        to: A.seller,
        amount: "400",
        reserved: "100",
        spent: "400",
      },
      true,
    ),
    ev("po_closed", { poId: "1", budgetId: "1", released: "100", available: "600", reserved: "0" }),
  ];
}

const ORDER: ChainOrder = {
  poId: 1n,
  budgetId: 1,
  requester: A.requester,
  receiver: A.receiver,
  seller: A.seller,
  payout: A.seller,
  arbiter: A.arbiter,
  total: 500n,
  paid: 400n,
  refunded: 0n,
  metadataHash: HASH,
  status: "Closed",
  approvalsNeeded: 2,
  approvals: [A.approver1, A.approver2],
  pendingArbiter: null,
  lines: [{ quantity: 10n, unitPrice: 50n, accepted: 8n }],
  deliveryCount: 1,
  approvalExpiresAt: new Date("2027-01-08T00:00:00Z"),
  deliveryDeadline: new Date("2027-01-31T00:00:00Z"),
};

const DELIVERY: ChainDelivery = {
  number: 1,
  status: "Final",
  evidenceHash: HASH,
  reviewHash: HASH,
  inspectionEndsAt: new Date("2027-01-10T00:00:00Z"),
  contestEndsAt: new Date("2027-01-12T00:00:00Z"),
  lines: [{ claimed: 10n, accepted: 8n }],
};

class FakeSource implements EventSource {
  tooOld = false;
  readonly reads: (string | null)[] = [];
  constructor(readonly all: IndexedEvent[]) {}
  async latest(): Promise<{ cursor: string; ledger: number }> {
    const last = this.all.at(-1);
    return { cursor: last?.eventId ?? "", ledger: last?.ledger ?? 0 };
  }
  async read(_contractId: string, cursor: string | null, limit: number): Promise<EventPage> {
    this.reads.push(cursor);
    if (this.tooOld && cursor !== null) throw new CursorTooOldError(_contractId);
    const after = cursor === null ? this.all : this.all.filter((e) => e.eventId > cursor);
    const events = after.slice(0, limit);
    const last = this.all.at(-1);
    return {
      events,
      nextCursor: events.at(-1)?.eventId ?? cursor,
      latestLedger: last?.ledger ?? 0,
      latestLedgerAt: last?.at ?? START,
    };
  }
}

function setup(events = story()) {
  const data = new MemoryData();
  data.users.put({ id: SEED_USER_IDS.admin, address: A.admin, email: null, displayName: null });
  data.orgProfiles.put({
    contractId: C,
    name: "Org",
    registeredBy: SEED_USER_IDS.admin,
    createdAt: START,
  });
  const store = memoryIndexerStore(data);
  const chain = new FakeChain();
  const contract = chain.addContract(C, { codeHash: SEED_CODE_HASH, token: SEED_TOKEN });
  contract.orders.set(1n, ORDER);
  contract.deliveries.set("1:1", DELIVERY);
  contract.budgets.set(1, {
    budgetId: 1,
    nameHash: "01".repeat(32),
    allocated: 1000n,
    available: 600n,
    reserved: 0n,
    spent: 400n,
    active: true,
  });
  const source = new FakeSource(events);
  const alerts = new FakeAlerts();
  const deps = { store, source, chain, alerts, now: () => new FakeClock().now() };
  return { data, store, chain, contract, source, alerts, deps };
}

function canonical(data: MemoryData) {
  const budget = data.budgets.get(`${C}:1`);
  const order = data.purchaseOrders.get(`${C}:1`);
  return {
    available: budget?.available,
    reserved: budget?.reserved,
    spent: budget?.spent,
    paid: order?.paid,
    status: order?.status,
    accepted: data.poLines.get(`${C}:1:0`)?.accepted,
    payments: data.payments.all().map((p) => p.amount),
  };
}

const EXPECTED = {
  available: 600n,
  reserved: 0n,
  spent: 400n,
  paid: 400n,
  status: "Closed",
  accepted: 8n,
  payments: [400n],
};

describe("indexer", () => {
  it("replays the canonical story into the tables: available 600, reserved 0, spent 400, seller +400", async () => {
    const { data, store, deps } = setup();
    await followContract(store, C, SEED_TOKEN, SEED_CODE_HASH);
    const result = await indexOnce(deps, C);
    expect(result).toMatchObject({ applied: 19, skipped: 0 });
    expect(result.error).toBeUndefined();
    expect(canonical(data)).toEqual(EXPECTED);
    expect(data.orgMembers.size).toBe(6);
    expect(data.approvals.size).toBe(2);
    // Reviewed 8 of 10: Contestable, until the close made it Final (close.rs).
    expect(data.deliveries.get(`${C}:1:1`)).toMatchObject({
      status: "Final",
      contestEndsAt: DELIVERY.contestEndsAt,
    });
    expect(data.chainEvents.size).toBe(19);
    expect(data.indexerCursor.get(C)?.cursor).toBe(eventId(117, 0));
    // Every stored event carries the ledger time so the timeline can date it.
    const first = data.chainEvents.all()[0]?.payload as { at: string } | undefined;
    expect(first?.at).toBe("2027-01-01T00:08:25.000Z");
  });

  it("a restart halfway loses and duplicates nothing", async () => {
    const { data, store, deps, source } = setup();
    await followContract(store, C, SEED_TOKEN, SEED_CODE_HASH);
    const first = await indexOnce({ ...deps, batch: 7 }, C);
    expect(first.applied).toBe(7);
    // The process dies here. A new process starts from the saved cursor, and the
    // network replays some events it already saw.
    const second = await indexOnce({ ...deps, batch: 200 }, C);
    expect(second.applied).toBe(12);
    expect(source.reads[1]).toBe(eventId(107, 0));
    // Replay the whole stream again: all duplicates, nothing changes.
    const third = await indexOnce({ ...deps, source: new FakeSource(story()) }, C);
    expect(third.skipped).toBe(0); // cursor-based read returns nothing new
    const replay = {
      ...deps,
      store,
      source: {
        read: async () => ({
          events: story(),
          nextCursor: null,
          latestLedger: 117,
          latestLedgerAt: START,
        }),
        latest: source.latest.bind(source),
      },
    };
    const fourth = await indexOnce(replay, C);
    expect(fourth).toMatchObject({ applied: 0, skipped: 19 });
    expect(canonical(data)).toEqual(EXPECTED);
    expect(data.payments.size).toBe(1);
  });

  it("an event that cannot be applied saves nothing, stops the pass, alerts, and is retried", async () => {
    const { data, store, deps, chain, alerts } = setup();
    await followContract(store, C, SEED_TOKEN, SEED_CODE_HASH);
    chain.down = true; // po_submitted needs the contract
    const result = await indexOnce(deps, C);
    expect(result.applied).toBe(10);
    expect(result.error).toMatch(/Could not read the contract/);
    expect(data.chainEvents.size).toBe(10);
    expect(data.purchaseOrders.size).toBe(0);
    expect(data.indexerCursor.get(C)?.cursor).toBe(eventId(110, 0));
    expect(alerts.sent.map((a) => a.code)).toEqual(["indexer-event-failed"]);
    chain.down = false;
    const retry = await indexOnce(deps, C);
    expect(retry.applied).toBe(9);
    expect(retry.error).toBeUndefined();
    expect(canonical(data)).toEqual(EXPECTED);
  });

  it("rolls back a half-applied event: the event row and the cursor go with it", async () => {
    const { data, store, deps } = setup();
    await followContract(store, C, SEED_TOKEN, SEED_CODE_HASH);
    // Accepted above claimed breaks a table rule after the event row was written.
    const bad = story();
    const reviewed = bad.find((e) => e.name === "delivery_reviewed");
    if (reviewed === undefined) throw new Error("story");
    reviewed.fields = { ...reviewed.fields, accepted: ["11"] };
    const result = await indexOnce({ ...deps, source: new FakeSource(bad) }, C);
    expect(result.error).toMatch(/accepted above claimed/);
    expect(data.chainEvents.has(reviewed.eventId)).toBe(false);
    expect(data.indexerCursor.get(C)?.cursor).toBe(eventId(115, 0));
    expect(data.deliveryLines.get(`${C}:1:1:0`)?.accepted).toBe(0n);
  });

  it("reports how far behind the chain it is", async () => {
    const { store, deps } = setup();
    await followContract(store, C, SEED_TOKEN, SEED_CODE_HASH);
    const result = await indexOnce({ ...deps, batch: 5 }, C);
    expect(result.lagSeconds).toBe((117 - 105) * 5);
    const done = await indexOnce(deps, C);
    expect(done.lagSeconds).toBe(0);
  });

  it("a position the network no longer has triggers a rebuild from the contract", async () => {
    const { data, store, deps, source, alerts } = setup();
    await followContract(store, C, SEED_TOKEN, SEED_CODE_HASH);
    await indexOnce(deps, C);
    source.tooOld = true;
    const result = await indexOnce(deps, C);
    expect(result.rebuilt).toBe(true);
    expect(alerts.sent.map((a) => a.code)).toContain("indexer-behind");
    expect(canonical(data)).toEqual(EXPECTED);
    expect(data.orgs.get(C)?.stale).toBe(false);
  });
});

describe("rebuild", () => {
  it("restores emptied chain tables to matching balances and keeps private rows", async () => {
    const { data, store, deps, chain } = setup();
    await followContract(store, C, SEED_TOKEN, SEED_CODE_HASH);
    await indexOnce(deps, C);
    const before = canonical(data);
    data.poDrafts.put({
      id: "d1",
      contractId: C,
      metadataHash: HASH,
      metadata: {},
      salt: "",
      createdBy: SEED_USER_IDS.admin,
      createdAt: START,
    });
    await store.transaction(async (tx) => tx.clearDerived(C));
    expect(data.budgets.size).toBe(0);
    expect(data.purchaseOrders.size).toBe(0);
    expect(data.chainEvents.size).toBe(19);
    const result = await rebuildOrg({ store, chain }, C);
    expect(result).toMatchObject({ budgets: 1, orders: 1, deliveries: 1 });
    expect(canonical(data)).toEqual(before);
    expect(data.orgMembers.size).toBe(6);
    expect(data.approvals.size).toBe(2);
    expect(data.deliveries.get(`${C}:1:1`)?.status).toBe("Final");
    expect(data.poDrafts.get("d1")).toBeDefined();
    expect(data.orgProfiles.get(C)).toBeDefined();
    expect(data.orgs.get(C)?.stale).toBe(false);
  });

  it("leaves the old rows in place and the organization stale when the contract cannot be read", async () => {
    const { data, store, deps, chain } = setup();
    await followContract(store, C, SEED_TOKEN, SEED_CODE_HASH);
    await indexOnce(deps, C);
    chain.down = true;
    await expect(rebuildOrg({ store, chain }, C)).rejects.toThrow(/Could not read/);
    expect(canonical(data)).toEqual(EXPECTED);
    expect(data.orgs.get(C)?.stale).toBe(true);
  });

  it("keeps the contract's totals and reports orders whose payment history is missing", async () => {
    const { data, store, deps, chain, contract } = setup();
    await followContract(store, C, SEED_TOKEN, SEED_CODE_HASH);
    await indexOnce(deps, C);
    contract.orders.set(1n, { ...ORDER, paid: 450n });
    const result = await rebuildOrg({ store, chain }, C);
    expect(result.missingHistory).toEqual([1n]);
    expect(data.purchaseOrders.get(`${C}:1`)?.paid).toBe(450n);
    expect(data.payments.size).toBe(1);
    expect(data.orgs.get(C)?.stale).toBe(false);
  });

  it("an escalated delivery stays Escalated when the buyer raises acceptance below the claim", async () => {
    const { data, store, deps } = setup();
    await followContract(store, C, SEED_TOKEN, SEED_CODE_HASH);
    const events = story().filter((e) => e.name !== "po_closed");
    const last = events.at(-1);
    if (last === undefined) throw new Error("story");
    const after = (name: string, fields: Record<string, unknown>, n: number): IndexedEvent => ({
      eventId: eventId(last.ledger + n, 0),
      ledger: last.ledger + n,
      txHash: `${last.ledger + n}`.padStart(64, "0"),
      name,
      fields,
      at: new Date(last.at.getTime() + n * 5000),
    });
    events.push(
      after("delivery_escalated", { poId: "1", number: "1" }, 1),
      after("acceptance_raised", { poId: "1", number: "1", accepted: ["9"] }, 2),
      after(
        "payment_made",
        {
          poId: "1",
          budgetId: "1",
          number: "1",
          to: A.seller,
          amount: "50",
          reserved: "50",
          spent: "450",
        },
        3,
      ),
    );
    const result = await indexOnce({ ...deps, source: new FakeSource(events) }, C);
    expect(result.error).toBeUndefined();
    expect(data.deliveries.get(`${C}:1:1`)?.status).toBe("Escalated");
    expect(data.poLines.get(`${C}:1:0`)?.accepted).toBe(9n);
    expect(data.purchaseOrders.get(`${C}:1`)?.paid).toBe(450n);
    const more = await indexOnce(
      {
        ...deps,
        source: new FakeSource([
          ...events,
          after("acceptance_raised", { poId: "1", number: "1", accepted: ["10"] }, 4),
        ]),
      },
      C,
    );
    expect(more.error).toBeUndefined();
    expect(data.deliveries.get(`${C}:1:1`)?.status).toBe("Final");
  });
});
