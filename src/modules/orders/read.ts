import type { z } from "zod";
import { notFound, text } from "../../http.ts";
import type { Access } from "../../plugins/access.ts";
import { draftDetails } from "../drafts/service.ts";
import type { OrdersRepo } from "./repo.ts";
import type { orderDetail, orderSummary } from "./schema.ts";

// Task: A-10 (issue #14). Orders as the API shows them. The private details come from
// the draft whose hash the order carries, re-hashed before they are shown so a changed
// row is never presented as the order's details.

export type OrderSummary = z.infer<typeof orderSummary>;
export type OrderDetail = z.infer<typeof orderDetail>;

export interface OrderReadOptions {
  repo: OrdersRepo;
  stale(contractId: string): Promise<boolean>;
}

export async function listOrders(
  opts: OrderReadOptions,
  contractId: string,
  access: Exclude<Access, "none">,
  who: string,
  status?: OrderSummary["status"],
): Promise<OrderSummary[]> {
  const filter = access === "order_party" ? { status, party: who } : { status };
  const rows = await opts.repo.list(contractId, filter);
  const stale = await opts.stale(contractId);
  const out: OrderSummary[] = [];
  for (const po of rows) {
    let title: string | null = null;
    if (access !== "order_party") {
      const bundle = await opts.repo.bundle(contractId, po.poId);
      const details = bundle?.draft === undefined ? undefined : draftDetails(bundle.draft);
      title = details?.title ?? null;
    }
    out.push(summary(po, title, stale));
  }
  return out;
}

function summary(
  po: Awaited<ReturnType<OrdersRepo["list"]>>[number],
  title: string | null,
  stale: boolean,
): OrderSummary {
  return {
    poId: text(po.poId),
    budgetId: po.budgetId,
    status: po.status,
    total: text(po.total),
    paid: text(po.paid),
    refunded: text(po.refunded),
    seller: po.seller,
    requester: po.requester,
    deliveryDeadline: po.deliveryDeadline.toISOString(),
    title,
    stale,
  };
}

export async function orderDetailView(
  opts: OrderReadOptions,
  contractId: string,
  poId: bigint,
  access: Exclude<Access, "none">,
): Promise<OrderDetail> {
  const b = await opts.repo.bundle(contractId, poId);
  if (b === undefined) throw notFound();
  const stale = await opts.stale(contractId);
  const details =
    access === "order_party" || b.draft === undefined ? undefined : draftDetails(b.draft);
  return {
    ...summary(b.order, details?.title ?? null, stale),
    receiver: b.order.receiver,
    payout: b.order.payout,
    arbiter: b.order.arbiter,
    pendingArbiter: b.order.pendingArbiter,
    approvalsNeeded: b.order.approvalsNeeded,
    approvalExpiresAt: b.order.approvalExpiresAt.toISOString(),
    metadataHash: b.order.metadataHash,
    details:
      details === undefined
        ? null
        : { title: details.title, notes: details.notes, salt: details.salt, verified: true },
    lines: b.lines.map((l) => ({
      lineNo: l.lineNo,
      description: details?.lines[l.lineNo]?.description ?? null,
      quantity: text(l.quantity),
      unitPrice: text(l.unitPrice),
      accepted: text(l.accepted),
    })),
    approvals: b.approvals.map((a) => ({
      approver: a.approver,
      txHash: a.txHash,
      approvedAt: a.approvedAt.toISOString(),
    })),
    deliveries: b.deliveries.map((d) => ({
      number: d.number,
      status: d.status,
      evidenceHash: d.evidenceHash,
      reviewHash: d.reviewHash,
      inspectionEndsAt: d.inspectionEndsAt.toISOString(),
      contestEndsAt: d.contestEndsAt?.toISOString() ?? null,
      lines: d.lines.map((l) => ({
        lineNo: l.lineNo,
        claimed: text(l.claimed),
        accepted: text(l.accepted),
      })),
    })),
    payments: b.payments.map((p) => ({
      txHash: p.txHash,
      deliveryNumber: p.deliveryNumber,
      to: p.to,
      amount: text(p.amount),
      paidAt: p.paidAt.toISOString(),
    })),
    refunds: b.refunds.map((r) => ({
      txHash: r.txHash,
      amount: text(r.amount),
      refundedAt: r.refundedAt.toISOString(),
    })),
    // Order parties do not see private documents at all; links check access again anyway.
    documents:
      access === "order_party"
        ? []
        : b.documents.map((d) => ({
            id: d.id,
            kind: d.kind,
            sha256: d.sha256,
            sizeBytes: d.sizeBytes,
          })),
  };
}
