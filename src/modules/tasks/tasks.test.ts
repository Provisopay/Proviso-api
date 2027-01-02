import { describe, expect, it } from "vitest";
import { testApp } from "../../../test/helpers.ts";
import { SEED_ADDRESSES, SEED_CONTRACT, SEED_ORDERS } from "../../db/seed.ts";

// Task: A-11 (issue #16). "Correct list for each role."

type Task = { kind: string; poId: string; deliveryNumber: number | null; dueAt: string | null };

async function tasksOf(
  t: ReturnType<typeof testApp>,
  person: Parameters<typeof t.as>[0],
): Promise<Task[]> {
  const res = await t.as(person, { method: "GET", url: "/v1/me/tasks" });
  expect(res.statusCode).toBe(200);
  return res.json().tasks;
}

describe("GET /me/tasks", () => {
  it("an approver sees pending orders they have not approved, never their own", async () => {
    const t = testApp();
    // approver1 already approved order 1; approver2 has not.
    expect(await tasksOf(t, "approver1")).toEqual([]);
    expect(await tasksOf(t, "approver2")).toEqual([
      {
        kind: "approve",
        contractId: SEED_CONTRACT,
        poId: "1",
        deliveryNumber: null,
        text: "Approve or reject order 1",
        dueAt: "2027-01-08T00:00:00.000Z",
      },
    ]);
    // Past the approval expiry nothing is left.
    t.ports.clock.advance(8 * 86_400);
    expect(await tasksOf(t, "approver2")).toEqual([]);
  });

  it("a requester who is also an approver never approves their own order", async () => {
    const t = testApp();
    t.data.orgMembers.put({
      contractId: SEED_CONTRACT,
      address: SEED_ADDRESSES.requester,
      roles: 4 | 8,
    });
    expect(await tasksOf(t, "requester")).toEqual([]);
  });

  it("the receiver reviews submitted deliveries", async () => {
    const t = testApp();
    const tasks = await tasksOf(t, "receiver");
    expect(tasks).toEqual([
      {
        kind: "review",
        contractId: SEED_CONTRACT,
        poId: "7",
        deliveryNumber: 1,
        text: "Review delivery 1 of order 7",
        dueAt: "2027-01-13T00:00:00.000Z",
      },
    ]);
  });

  it("the seller acknowledges, delivers, contests, or escalates when the receiver is silent", async () => {
    const t = testApp();
    let kinds = (await tasksOf(t, "seller")).map((x) => `${x.kind}:${x.poId}`);
    expect(kinds).toEqual(["deliver:3", "acknowledge:2"]);
    t.ports.clock.advance(13 * 86_400);
    kinds = (await tasksOf(t, "seller")).map((x) => `${x.kind}:${x.poId}`);
    expect(kinds).toContain("escalate:7");
    expect(kinds).toContain("deliver:3");
    // A contestable review with an open window.
    const d = t.data.deliveries.get(`${SEED_CONTRACT}:${SEED_ORDERS.awaitingReview}:1`);
    if (d === undefined) throw new Error("seed");
    t.data.deliveries.put({
      ...d,
      status: "Contestable",
      contestEndsAt: new Date(t.ports.clock.now().getTime() + 3_600_000),
    });
    kinds = (await tasksOf(t, "seller")).map((x) => `${x.kind}:${x.poId}`);
    expect(kinds).toContain("contest:7");
    expect(kinds).not.toContain("escalate:7");
  });

  it("the arbiter rules on escalated deliveries", async () => {
    const t = testApp();
    expect(await tasksOf(t, "arbiter")).toEqual([
      {
        kind: "rule",
        contractId: SEED_CONTRACT,
        poId: "8",
        deliveryNumber: 1,
        text: "Rule on delivery 1 of order 8",
        dueAt: null,
      },
    ]);
  });

  it("finance closes active orders past the deadline with nothing unresolved", async () => {
    const t = testApp();
    expect(await tasksOf(t, "finance")).toEqual([]);
    t.ports.clock.advance(31 * 86_400);
    const tasks = await tasksOf(t, "finance");
    expect(tasks.map((x) => `${x.kind}:${x.poId}`)).toEqual(["close:3"]);
  });

  it("outsiders, admins and auditors have nothing to do; sign-in is required", async () => {
    const t = testApp();
    expect(await tasksOf(t, "outsider")).toEqual([]);
    expect(await tasksOf(t, "admin")).toEqual([]);
    expect(await tasksOf(t, "auditor")).toEqual([]);
    expect((await t.as(null, { method: "GET", url: "/v1/me/tasks" })).statusCode).toBe(401);
  });
});
