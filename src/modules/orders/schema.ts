import { z } from "zod";

// Zod shapes for orders. Task: A-10. Money and ids are strings.

export const poStatus = z.enum([
  "Pending",
  "Approved",
  "Active",
  "Closed",
  "Rejected",
  "Cancelled",
]);
export const deliveryStatus = z.enum(["Submitted", "Contestable", "Escalated", "Final"]);

export const listQuery = z.object({ status: poStatus.optional() });

export const orderSummary = z.object({
  poId: z.string(),
  budgetId: z.number().int(),
  status: poStatus,
  total: z.string(),
  paid: z.string(),
  refunded: z.string(),
  seller: z.string(),
  requester: z.string(),
  deliveryDeadline: z.string().datetime(),
  /** Null for order parties and when no draft matches the hash. */
  title: z.string().nullable(),
  /** True when the row may be behind the contract. */
  stale: z.boolean(),
});

export const orderDetail = orderSummary.extend({
  receiver: z.string(),
  payout: z.string(),
  arbiter: z.string(),
  pendingArbiter: z.string().nullable(),
  approvalsNeeded: z.number().int(),
  approvalExpiresAt: z.string().datetime(),
  metadataHash: z.string(),
  /** Members see the private details behind the hash; order parties see only the hash. */
  details: z
    .object({
      title: z.string(),
      notes: z.string(),
      salt: z.string(),
      verified: z.literal(true),
    })
    .nullable(),
  lines: z.array(
    z.object({
      lineNo: z.number().int(),
      description: z.string().nullable(),
      quantity: z.string(),
      unitPrice: z.string(),
      accepted: z.string(),
    }),
  ),
  approvals: z.array(
    z.object({ approver: z.string(), txHash: z.string(), approvedAt: z.string().datetime() }),
  ),
  deliveries: z.array(
    z.object({
      number: z.number().int(),
      status: deliveryStatus,
      evidenceHash: z.string(),
      reviewHash: z.string().nullable(),
      inspectionEndsAt: z.string().datetime(),
      contestEndsAt: z.string().datetime().nullable(),
      lines: z.array(
        z.object({ lineNo: z.number().int(), claimed: z.string(), accepted: z.string() }),
      ),
    }),
  ),
  payments: z.array(
    z.object({
      txHash: z.string(),
      deliveryNumber: z.number().int(),
      to: z.string(),
      amount: z.string(),
      paidAt: z.string().datetime(),
    }),
  ),
  refunds: z.array(
    z.object({ txHash: z.string(), amount: z.string(), refundedAt: z.string().datetime() }),
  ),
  documents: z.array(
    z.object({ id: z.string(), kind: z.string(), sha256: z.string(), sizeBytes: z.number().int() }),
  ),
});

export const ordersResponse = z.object({ orders: z.array(orderSummary) });

export const timelineEntry = z.object({
  at: z.string().datetime(),
  /** Plain words, such as "Approved by GABC…". */
  text: z.string(),
  event: z.string(),
  txHash: z.string(),
  /** A link to the transaction on a block explorer. */
  txUrl: z.string().url(),
  ledger: z.number().int(),
});

export const timelineResponse = z.object({ timeline: z.array(timelineEntry) });
