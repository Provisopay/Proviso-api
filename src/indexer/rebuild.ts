import type { ChainBudget, ChainDelivery, ChainOrder, ChainReader } from "../ports/index.ts";
import { asBigInt, asNumber, asText } from "./reader.ts";
import type { IndexerStore } from "./store.ts";

// LOCKED. Task: A-09 (issue #12). Rebuilds one organization's derived rows from the
// contract's views. Stored events stay: members come from the member_set history, and
// payments and refunds from their events, because no view lists them. Private tables
// are never touched (D-022).

export interface RebuildDeps {
  store: IndexerStore;
  chain: ChainReader;
}

export interface RebuildResult {
  contractId: string;
  budgets: number;
  orders: number;
  deliveries: number;
  members: number;
  /** Orders whose stored payment or refund events do not add up to the contract's totals. */
  missingHistory: bigint[];
}

export async function rebuildOrg(deps: RebuildDeps, contractId: string): Promise<RebuildResult> {
  const { store, chain } = deps;
  await store.setStale(contractId, true);
  // Read everything first, so a network failure leaves the old rows in place.
  const budgetCount = await chain.budgetCount(contractId);
  const budgets: ChainBudget[] = [];
  for (let id = 1; id <= budgetCount; id += 1) {
    const b = await chain.budget(contractId, id);
    if (b !== null) budgets.push(b);
  }
  const orderCount = await chain.orderCount(contractId);
  const orders: ChainOrder[] = [];
  const deliveries: { poId: bigint; delivery: ChainDelivery }[] = [];
  for (let id = 1n; id <= orderCount; id += 1n) {
    const o = await chain.order(contractId, id);
    if (o === null) continue;
    orders.push(o);
    for (let n = 1; n <= o.deliveryCount; n += 1) {
      const d = await chain.delivery(contractId, id, n);
      if (d !== null) deliveries.push({ poId: id, delivery: d });
    }
  }
  const memberEvents = await store.events(contractId, "member_set");
  const payments = await store.events(contractId, "payment_made");
  const refunds = await store.events(contractId, "refunded");
  const approvals = await store.events(contractId, "po_approved");

  const missingHistory: bigint[] = [];
  await store.transaction(async (tx) => {
    // Emptying and refilling happen in one transaction: a failure leaves the old rows.
    await tx.clearDerived(contractId);
    const latestRoles = new Map<string, number>();
    for (const e of memberEvents) {
      const p = e.payload as Record<string, unknown>;
      latestRoles.set(asText(p.member, "member"), asNumber(p.roles, "roles"));
    }
    for (const [address, roles] of latestRoles) await tx.putMember({ contractId, address, roles });
    for (const b of budgets) await tx.putBudget({ contractId, ...b });
    const paid = new Map<bigint, bigint>();
    for (const e of payments) {
      const p = e.payload as Record<string, unknown>;
      const poId = asBigInt(p.poId, "poId");
      paid.set(poId, (paid.get(poId) ?? 0n) + asBigInt(p.amount, "amount"));
    }
    const refunded = new Map<bigint, bigint>();
    for (const e of refunds) {
      const p = e.payload as Record<string, unknown>;
      const poId = asBigInt(p.poId, "poId");
      refunded.set(poId, (refunded.get(poId) ?? 0n) + asBigInt(p.amount, "amount"));
    }
    for (const o of orders) {
      await tx.putOrder({
        contractId,
        poId: o.poId,
        budgetId: o.budgetId,
        requester: o.requester,
        receiver: o.receiver,
        seller: o.seller,
        payout: o.payout,
        arbiter: o.arbiter,
        pendingArbiter: o.pendingArbiter,
        total: o.total,
        paid: o.paid,
        refunded: o.refunded,
        approvalsNeeded: o.approvalsNeeded,
        approvalExpiresAt: o.approvalExpiresAt,
        deliveryDeadline: o.deliveryDeadline,
        metadataHash: o.metadataHash,
        status: o.status,
      });
      // The order row carries the contract's own totals. If the stored events do not add
      // up to them, the payment list is incomplete; the caller alerts so history can be
      // fetched from an archive, and the totals stay right meanwhile.
      if ((paid.get(o.poId) ?? 0n) !== o.paid || (refunded.get(o.poId) ?? 0n) !== o.refunded) {
        missingHistory.push(o.poId);
      }
      for (const [i, line] of o.lines.entries())
        await tx.putLine({ contractId, poId: o.poId, lineNo: i, ...line });
      for (const approver of o.approvals) {
        const e = approvals.find((ev) => {
          const p = ev.payload as Record<string, unknown>;
          return asBigInt(p.poId, "poId") === o.poId && p.approver === approver;
        });
        const at = e === undefined ? undefined : (e.payload as Record<string, unknown>).at;
        await tx.putApproval({
          contractId,
          poId: o.poId,
          approver,
          txHash: e?.txHash ?? "",
          approvedAt: typeof at === "string" ? new Date(at) : new Date(0),
        });
      }
    }
    for (const { poId, delivery } of deliveries) {
      await tx.putDelivery({
        contractId,
        poId,
        number: delivery.number,
        status: delivery.status,
        evidenceHash: delivery.evidenceHash,
        reviewHash: delivery.reviewHash,
        inspectionEndsAt: delivery.inspectionEndsAt,
        contestEndsAt: delivery.contestEndsAt,
      });
      for (const [i, line] of delivery.lines.entries())
        await tx.putDeliveryLine({ contractId, poId, number: delivery.number, lineNo: i, ...line });
    }
    for (const e of payments) {
      const p = e.payload as Record<string, unknown>;
      await tx.putPayment({
        txHash: e.txHash,
        eventIndex: Number(e.eventId.split("-")[1]),
        contractId,
        poId: asBigInt(p.poId, "poId"),
        deliveryNumber: asNumber(p.number, "number"),
        to: asText(p.to, "to"),
        amount: asBigInt(p.amount, "amount"),
        paidAt: new Date(asText(p.at, "at")),
      });
    }
    for (const e of refunds) {
      const p = e.payload as Record<string, unknown>;
      await tx.putRefund({
        txHash: e.txHash,
        eventIndex: Number(e.eventId.split("-")[1]),
        contractId,
        poId: asBigInt(p.poId, "poId"),
        amount: asBigInt(p.amount, "amount"),
        refundedAt: new Date(asText(p.at, "at")),
      });
    }
  });
  await store.setStale(contractId, false);
  return {
    contractId,
    budgets: budgets.length,
    orders: orders.length,
    deliveries: deliveries.length,
    members: memberEvents.length,
    missingHistory,
  };
}
