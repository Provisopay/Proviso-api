import type { z } from "zod";
import type { ChainEvent } from "../../db/memory.ts";
import type { OrdersRepo } from "./repo.ts";
import type { timelineEntry } from "./schema.ts";

// Task: A-10 (issue #15). The order's history in plain words, one entry per event,
// each linked to its transaction (VIS-2).

export type TimelineEntry = z.infer<typeof timelineEntry>;

export function explorerUrl(network: "testnet" | "local", txHash: string): string {
  return network === "testnet"
    ? `https://stellar.expert/explorer/testnet/tx/${txHash}`
    : `http://localhost:8000/tx/${txHash}`;
}

function short(address: unknown): string {
  return typeof address === "string" && address.length > 8
    ? `${address.slice(0, 4)}…${address.slice(-4)}`
    : String(address);
}

function amount(value: unknown): string {
  return typeof value === "string" ? value : "?";
}

/** One sentence per event. Never includes private details: those are not in events. */
export function describeEvent(name: string, p: Record<string, unknown>): string {
  switch (name) {
    case "po_submitted":
      return `Order submitted by ${short(p.requester)} to seller ${short(p.seller)} for ${amount(p.total)}.`;
    case "po_approved":
      return `Approved by ${short(p.approver)}.`;
    case "po_reserved":
      return `Final approval: ${amount(p.amount)} reserved from budget ${String(p.budgetId)}.`;
    case "po_rejected":
      return `Rejected by ${short(p.approver)}.`;
    case "po_cancelled":
      return `Cancelled. ${amount(p.released)} returned to budget ${String(p.budgetId)}.`;
    case "po_acknowledged":
      return "Seller acknowledged the order.";
    case "po_closed":
      return `Closed. ${amount(p.released)} returned to budget ${String(p.budgetId)}.`;
    case "deadline_extended":
      return `Delivery deadline extended to ${new Date(Number(p.deadline) * 1000).toISOString()}.`;
    case "payout_set":
      return `Payout address set to ${short(p.payout)}.`;
    case "receiver_reassigned":
      return `Receiver changed to ${short(p.receiver)}.`;
    case "arbiter_proposed":
      return `New arbiter ${short(p.arbiter)} proposed.`;
    case "arbiter_replaced":
      return `Arbiter changed to ${short(p.arbiter)}.`;
    case "delivery_submitted":
      return `Delivery ${String(p.number)} submitted, claiming ${(p.claimed as unknown[] | undefined)?.join(", ") ?? "?"}.`;
    case "delivery_reviewed":
      return `Delivery ${String(p.number)} reviewed, accepting ${(p.accepted as unknown[] | undefined)?.join(", ") ?? "?"}.`;
    case "delivery_escalated":
      return `Delivery ${String(p.number)} escalated to the arbiter.`;
    case "delivery_resolved":
      return `Arbiter ruled on delivery ${String(p.number)}, accepting ${(p.accepted as unknown[] | undefined)?.join(", ") ?? "?"}.`;
    case "dispute_dropped":
      return `Seller dropped the dispute on delivery ${String(p.number)}.`;
    case "acceptance_raised":
      return `Buyer raised the accepted quantities on delivery ${String(p.number)} to ${(p.accepted as unknown[] | undefined)?.join(", ") ?? "?"}.`;
    case "payment_made":
      return `Paid ${amount(p.amount)} to ${short(p.to)} for delivery ${String(p.number)}.`;
    case "refunded":
      return `Seller refunded ${amount(p.amount)} to budget ${String(p.budgetId)}.`;
    default:
      return name.replaceAll("_", " ");
  }
}

export function timelineOf(events: ChainEvent[], network: "testnet" | "local"): TimelineEntry[] {
  return events.map((e) => {
    const p = e.payload as Record<string, unknown>;
    const at = typeof p.at === "string" ? p.at : new Date(0).toISOString();
    return {
      at,
      text: describeEvent(e.name, p),
      event: e.name,
      txHash: e.txHash,
      txUrl: explorerUrl(network, e.txHash),
      ledger: e.ledger,
    };
  });
}

export async function orderTimeline(
  repo: OrdersRepo,
  contractId: string,
  poId: bigint,
  network: "testnet" | "local",
): Promise<TimelineEntry[]> {
  return timelineOf(await repo.events(contractId, poId), network);
}
