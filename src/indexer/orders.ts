import type { ChainReader } from "../ports/index.ts";
import { updateBudgetBalances } from "./budgets.ts";
import type { IndexedEvent } from "./reader.ts";
import { asBigInt, asBigInts, asNumber, asText } from "./reader.ts";
import type { IndexerWrites } from "./store.ts";

// LOCKED. Task: A-08 (issue #11). Orders, deliveries, payments and refunds from events.
// Some events do not carry everything a row needs (lines, parties, window ends), so the
// handler reads the contract for those; if the network does not answer, the whole
// event fails and is retried, and the cursor does not move.

export interface OrderHandlerDeps {
  chain: ChainReader;
}

async function orderOrFail(tx: IndexerWrites, contractId: string, poId: bigint) {
  const order = await tx.getOrder(contractId, poId);
  if (order === undefined) throw new Error(`order ${poId} had an event before po_submitted`);
  return order;
}

export async function applyOrderEvent(
  tx: IndexerWrites,
  contractId: string,
  event: IndexedEvent,
  deps: OrderHandlerDeps,
): Promise<boolean> {
  const f = event.fields;
  const poIdOf = () => asBigInt(f.poId, "poId");
  switch (event.name) {
    case "po_submitted": {
      const poId = poIdOf();
      const onChain = await deps.chain.order(contractId, poId);
      if (onChain === null)
        throw new Error(`order ${poId} was submitted but the contract has no such order`);
      await tx.putOrder({
        contractId,
        poId,
        budgetId: onChain.budgetId,
        requester: onChain.requester,
        receiver: onChain.receiver,
        seller: onChain.seller,
        payout: onChain.payout,
        arbiter: onChain.arbiter,
        pendingArbiter: onChain.pendingArbiter,
        total: asBigInt(f.total, "total"),
        paid: 0n,
        refunded: 0n,
        approvalsNeeded: onChain.approvalsNeeded,
        approvalExpiresAt: onChain.approvalExpiresAt,
        deliveryDeadline: onChain.deliveryDeadline,
        metadataHash: asText(f.metadataHash, "metadataHash"),
        status: "Pending",
      });
      for (const [i, line] of onChain.lines.entries()) {
        await tx.putLine({
          contractId,
          poId,
          lineNo: i,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          accepted: 0n,
        });
      }
      await tx.attachDocuments(
        contractId,
        poId,
        await tx.draftDocumentHashes(contractId, asText(f.metadataHash, "metadataHash")),
      );
      return true;
    }
    case "po_approved":
      await tx.putApproval({
        contractId,
        poId: poIdOf(),
        approver: asText(f.approver, "approver"),
        txHash: event.txHash,
        approvedAt: event.at,
      });
      return true;
    case "po_reserved": {
      const order = await orderOrFail(tx, contractId, poIdOf());
      await tx.putOrder({ ...order, status: "Approved" });
      await updateBudgetBalances(tx, contractId, asNumber(f.budgetId, "budgetId"), {
        available: asBigInt(f.available, "available"),
        reserved: asBigInt(f.reserved, "reserved"),
      });
      return true;
    }
    case "po_rejected": {
      const order = await orderOrFail(tx, contractId, poIdOf());
      await tx.putOrder({ ...order, status: "Rejected" });
      return true;
    }
    case "po_cancelled":
    case "po_closed": {
      const order = await orderOrFail(tx, contractId, poIdOf());
      if (event.name === "po_closed") {
        // close.rs: a delivery still open when the order closes is made Final on the way.
        for (let n = 1; ; n += 1) {
          const d = await tx.getDelivery(contractId, order.poId, n);
          if (d === undefined) break;
          if (d.status !== "Final") await tx.putDelivery({ ...d, status: "Final" });
        }
      }
      await tx.putOrder({ ...order, status: event.name === "po_closed" ? "Closed" : "Cancelled" });
      await updateBudgetBalances(tx, contractId, asNumber(f.budgetId, "budgetId"), {
        available: asBigInt(f.available, "available"),
        reserved: asBigInt(f.reserved, "reserved"),
      });
      return true;
    }
    case "po_acknowledged": {
      const order = await orderOrFail(tx, contractId, poIdOf());
      await tx.putOrder({ ...order, status: "Active" });
      return true;
    }
    case "deadline_extended": {
      const order = await orderOrFail(tx, contractId, poIdOf());
      await tx.putOrder({
        ...order,
        deliveryDeadline: new Date(asNumber(f.deadline, "deadline") * 1000),
      });
      return true;
    }
    case "payout_set": {
      const order = await orderOrFail(tx, contractId, poIdOf());
      await tx.putOrder({ ...order, payout: asText(f.payout, "payout") });
      return true;
    }
    case "receiver_reassigned": {
      const order = await orderOrFail(tx, contractId, poIdOf());
      await tx.putOrder({ ...order, receiver: asText(f.receiver, "receiver") });
      return true;
    }
    case "arbiter_proposed": {
      const order = await orderOrFail(tx, contractId, poIdOf());
      await tx.putOrder({ ...order, pendingArbiter: asText(f.arbiter, "arbiter") });
      return true;
    }
    case "arbiter_replaced": {
      const order = await orderOrFail(tx, contractId, poIdOf());
      await tx.putOrder({ ...order, arbiter: asText(f.arbiter, "arbiter"), pendingArbiter: null });
      return true;
    }
    case "delivery_submitted": {
      const poId = poIdOf();
      const number = asNumber(f.number, "number");
      const onChain = await deps.chain.delivery(contractId, poId, number);
      if (onChain === null)
        throw new Error(
          `delivery ${poId}/${number} was submitted but the contract has no such delivery`,
        );
      await tx.putDelivery({
        contractId,
        poId,
        number,
        status: "Submitted",
        evidenceHash: asText(f.evidenceHash, "evidenceHash"),
        reviewHash: null,
        inspectionEndsAt: onChain.inspectionEndsAt,
        contestEndsAt: null,
      });
      const claimed = asBigInts(f.claimed, "claimed");
      for (const [i, c] of claimed.entries())
        await tx.putDeliveryLine({ contractId, poId, number, lineNo: i, claimed: c, accepted: 0n });
      return true;
    }
    case "delivery_reviewed":
    case "delivery_resolved":
    case "acceptance_raised": {
      const poId = poIdOf();
      const number = asNumber(f.number, "number");
      const delivery = await tx.getDelivery(contractId, poId, number);
      if (delivery === undefined)
        throw new Error(`delivery ${poId}/${number} reviewed before it was submitted`);
      const accepted = asBigInts(f.accepted, "accepted");
      const lines = await tx.getDeliveryLines(contractId, poId, number);
      if (lines.length !== accepted.length)
        throw new Error(
          `delivery ${poId}/${number}: ${accepted.length} accepted values for ${lines.length} lines`,
        );
      let all = true;
      for (const [i, line] of lines.entries()) {
        const value = accepted[i] ?? 0n;
        if (value < line.accepted)
          throw new Error(`delivery ${poId}/${number}: accepted went down on line ${i}`);
        if (value < line.claimed) all = false;
        await tx.putDeliveryLine({ ...line, accepted: value });
      }
      // The order's lines carry the running accepted totals across deliveries.
      const orderLines = await tx.getLines(contractId, poId);
      for (const [i, line] of orderLines.entries()) {
        const before = lines[i]?.accepted ?? 0n;
        const increase = (accepted[i] ?? 0n) - before;
        if (increase > 0n) await tx.putLine({ ...line, accepted: line.accepted + increase });
      }
      let status = delivery.status;
      if (event.name === "delivery_reviewed") {
        const onChain = await deps.chain.delivery(contractId, poId, number);
        status = all ? "Final" : "Contestable";
        await tx.putDelivery({
          ...delivery,
          status,
          reviewHash: onChain?.reviewHash ?? null,
          contestEndsAt: all ? null : (onChain?.contestEndsAt ?? null),
        });
      } else if (event.name === "delivery_resolved") {
        await tx.putDelivery({ ...delivery, status: "Final" });
      } else {
        // raise.rs: the delivery is Final only once every line equals its claim; otherwise
        // it stays Escalated and the arbiter can still rule.
        await tx.putDelivery({ ...delivery, status: all ? "Final" : delivery.status });
      }
      return true;
    }
    case "delivery_escalated":
    case "dispute_dropped": {
      const poId = poIdOf();
      const number = asNumber(f.number, "number");
      const delivery = await tx.getDelivery(contractId, poId, number);
      if (delivery === undefined)
        throw new Error(`delivery ${poId}/${number} changed before it was submitted`);
      await tx.putDelivery({
        ...delivery,
        status: event.name === "delivery_escalated" ? "Escalated" : "Final",
      });
      return true;
    }
    case "payment_made": {
      const poId = poIdOf();
      const amount = asBigInt(f.amount, "amount");
      const order = await orderOrFail(tx, contractId, poId);
      await tx.putPayment({
        txHash: event.txHash,
        eventIndex: Number(event.eventId.split("-")[1]),
        contractId,
        poId,
        deliveryNumber: asNumber(f.number, "number"),
        to: asText(f.to, "to"),
        amount,
        paidAt: event.at,
      });
      await tx.putOrder({ ...order, paid: order.paid + amount });
      await updateBudgetBalances(tx, contractId, asNumber(f.budgetId, "budgetId"), {
        reserved: asBigInt(f.reserved, "reserved"),
        spent: asBigInt(f.spent, "spent"),
      });
      return true;
    }
    case "refunded": {
      const poId = poIdOf();
      const amount = asBigInt(f.amount, "amount");
      const order = await orderOrFail(tx, contractId, poId);
      await tx.putRefund({
        txHash: event.txHash,
        eventIndex: Number(event.eventId.split("-")[1]),
        contractId,
        poId,
        amount,
        refundedAt: event.at,
      });
      await tx.putOrder({ ...order, refunded: order.refunded + amount });
      await updateBudgetBalances(tx, contractId, asNumber(f.budgetId, "budgetId"), {
        available: asBigInt(f.available, "available"),
        spent: asBigInt(f.spent, "spent"),
      });
      return true;
    }
    default:
      return false;
  }
}
