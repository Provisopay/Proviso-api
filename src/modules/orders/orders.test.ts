import { describe, expect, it } from "vitest";
import { testApp } from "../../../test/helpers.ts";
import { SEED_ADDRESSES, SEED_CONTRACT, SEED_HASH, SEED_ORDERS } from "../../db/seed.ts";
import { describeEvent } from "./timeline.ts";

// Task: A-10 (issues #14 and #15).

const BASE = `/v1/orgs/${SEED_CONTRACT}/orders`;

describe("GET /orgs/:id/orders", () => {
  it("members see every order with its private title; amounts are strings", async () => {
    const t = testApp();
    const res = await t.as("approver1", { method: "GET", url: BASE });
    expect(res.statusCode).toBe(200);
    const orders = res.json().orders as {
      poId: string;
      status: string;
      title: string | null;
      total: string;
    }[];
    expect(orders).toHaveLength(8);
    expect(orders.map((o) => o.poId)).toEqual(["8", "7", "6", "5", "4", "3", "2", "1"]);
    expect(orders.find((o) => o.poId === "1")).toMatchObject({
      status: "Pending",
      title: "Lab stools",
      total: "500",
    });
    const filtered = await t.as("approver1", { method: "GET", url: `${BASE}?status=Closed` });
    expect(filtered.json().orders.map((o: { poId: string }) => o.poId)).toEqual(["4"]);
    expect(
      (await t.as("approver1", { method: "GET", url: `${BASE}?status=Nope` })).statusCode,
    ).toBe(400);
  });

  it("a seller sees only their own orders, without titles", async () => {
    const t = testApp();
    const c = SEED_CONTRACT;
    const po = t.data.purchaseOrders.get(`${c}:${SEED_ORDERS.active}`);
    if (po === undefined) throw new Error("seed");
    t.data.purchaseOrders.put({
      ...po,
      seller: SEED_ADDRESSES.outsider,
      payout: SEED_ADDRESSES.outsider,
    });
    const res = await t.as("seller", { method: "GET", url: BASE });
    expect(res.statusCode).toBe(200);
    const orders = res.json().orders as { poId: string; title: string | null }[];
    expect(orders.map((o) => o.poId)).not.toContain("3");
    expect(orders).toHaveLength(7);
    expect(orders.every((o) => o.title === null)).toBe(true);
    expect(JSON.stringify(res.json())).not.toContain("Lab stools");
  });

  it("outsiders get a 404", async () => {
    const t = testApp();
    expect((await t.as("outsider", { method: "GET", url: BASE })).statusCode).toBe(404);
    expect((await t.as(null, { method: "GET", url: BASE })).statusCode).toBe(401);
  });
});

describe("GET /orgs/:id/orders/:po", () => {
  it("shows a member the whole order with verified details, lines, approvals, deliveries and payments", async () => {
    const t = testApp();
    const res = await t.as("receiver", { method: "GET", url: `${BASE}/4` });
    expect(res.statusCode).toBe(200);
    const o = res.json();
    expect(o).toMatchObject({
      poId: "4",
      status: "Closed",
      total: "500",
      paid: "400",
      refunded: "0",
      approvalsNeeded: 2,
      stale: false,
    });
    expect(o.details?.title).toBe("Lab stools");
    expect(o.lines).toEqual([
      {
        lineNo: 0,
        description: "Stool, adjustable",
        quantity: "10",
        unitPrice: "50",
        accepted: "8",
      },
    ]);
    expect(o.approvals).toHaveLength(2);
    expect(o.deliveries[0]).toMatchObject({
      number: 1,
      status: "Final",
      lines: [{ lineNo: 0, claimed: "10", accepted: "8" }],
    });
    expect(o.payments).toEqual([
      {
        txHash: "2e".padStart(64, "0"),
        deliveryNumber: 1,
        to: SEED_ADDRESSES.seller,
        amount: "400",
        paidAt: "2027-01-07T00:00:00.000Z",
      },
    ]);
    expect(o.documents).toEqual([
      {
        id: "20000000-0000-4000-8000-000000000001",
        kind: "quote",
        sha256: "cc".repeat(32),
        sizeBytes: 1234,
      },
    ]);
  });

  it("links the draft to the order by hash and marks the details verified", async () => {
    const t = testApp();
    const res = await t.as("requester", { method: "GET", url: `${BASE}/1` });
    expect(res.json().details).toEqual({
      title: "Lab stools",
      notes: "",
      salt: "bb".repeat(32),
      verified: true,
    });
    expect(res.json().lines[0].description).toBe("Stool, adjustable");
  });

  it("a party sees the hash, never the details or documents; a stranger sees nothing", async () => {
    const t = testApp();
    const seller = await t.as("seller", { method: "GET", url: `${BASE}/1` });
    expect(seller.statusCode).toBe(200);
    expect(seller.json().details).toBeNull();
    expect(seller.json().lines[0].description).toBeNull();
    expect(seller.json().metadataHash).toBe(SEED_HASH);
    const closed = await t.as("seller", { method: "GET", url: `${BASE}/4` });
    expect(closed.json().documents).toEqual([]);
    expect((await t.as("outsider", { method: "GET", url: `${BASE}/1` })).statusCode).toBe(404);
    expect((await t.as("requester", { method: "GET", url: `${BASE}/99` })).statusCode).toBe(404);
    expect((await t.as("requester", { method: "GET", url: `${BASE}/0` })).statusCode).toBe(404);
    expect(
      (await t.as("requester", { method: "GET", url: `${BASE}/99999999999999999999999` }))
        .statusCode,
    ).toBe(404);
  });

  it("says when the data may be behind the contract", async () => {
    const t = testApp();
    const org = t.data.orgs.get(SEED_CONTRACT);
    if (org === undefined) throw new Error("seed");
    t.data.orgs.put({ ...org, stale: true });
    expect((await t.as("requester", { method: "GET", url: `${BASE}/1` })).json().stale).toBe(true);
  });
});

describe("timeline", () => {
  it("lists every event of the order in plain words with a transaction link", async () => {
    const t = testApp();
    const res = await t.as("seller", { method: "GET", url: `${BASE}/4/timeline` });
    expect(res.statusCode).toBe(200);
    const entries = res.json().timeline as {
      event: string;
      text: string;
      txUrl: string;
      ledger: number;
    }[];
    expect(entries.map((e) => e.event)).toEqual([
      "po_submitted",
      "po_approved",
      "po_approved",
      "po_reserved",
      "po_acknowledged",
      "delivery_submitted",
      "delivery_reviewed",
      "payment_made",
      "po_closed",
    ]);
    expect(entries[7]?.text).toBe(
      `Paid 400 to ${SEED_ADDRESSES.seller.slice(0, 4)}…${SEED_ADDRESSES.seller.slice(-4)} for delivery 1.`,
    );
    expect(entries[0]?.txUrl).toMatch(
      /^https:\/\/stellar\.expert\/explorer\/testnet\/tx\/[0-9a-f]{64}$/,
    );
    expect((await t.as("outsider", { method: "GET", url: `${BASE}/4/timeline` })).statusCode).toBe(
      404,
    );
    expect(
      (await t.as("requester", { method: "GET", url: `${BASE}/1/timeline` })).json().timeline,
    ).toEqual([]);
  });

  it("describes every event kind without private data", () => {
    const names = [
      "po_submitted",
      "po_approved",
      "po_reserved",
      "po_rejected",
      "po_cancelled",
      "po_acknowledged",
      "po_closed",
      "deadline_extended",
      "payout_set",
      "receiver_reassigned",
      "arbiter_proposed",
      "arbiter_replaced",
      "delivery_submitted",
      "delivery_reviewed",
      "delivery_escalated",
      "delivery_resolved",
      "dispute_dropped",
      "acceptance_raised",
      "payment_made",
      "refunded",
      "something_new",
    ];
    for (const name of names) {
      const text = describeEvent(name, {
        poId: "1",
        number: 1,
        amount: "5",
        released: "5",
        total: "5",
        claimed: ["1"],
        accepted: ["1"],
        deadline: "1800000000",
        budgetId: 1,
        requester: SEED_ADDRESSES.requester,
        seller: SEED_ADDRESSES.seller,
        to: SEED_ADDRESSES.seller,
        approver: SEED_ADDRESSES.approver1,
        payout: SEED_ADDRESSES.seller,
        receiver: SEED_ADDRESSES.receiver,
        arbiter: SEED_ADDRESSES.arbiter,
      });
      expect(text.length).toBeGreaterThan(5);
      expect(text).not.toContain(SEED_ADDRESSES.seller);
    }
  });
});
