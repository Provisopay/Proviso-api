/**
 * Copies of on-chain data. Only the indexer may write here. All of it can be rebuilt.
 * These tables may reference private tables, never the reverse (D-022).
 * LOCKED. Design: ARCHITECTURE.md section 7.2. Task: A-02.
 */
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
} from "drizzle-orm/pg-core";
import { amount, time, u64 } from "./columns.ts";
import { orgProfiles } from "./private.ts";

export const poStatus = pgEnum("po_status", [
  "Pending",
  "Approved",
  "Active",
  "Closed",
  "Rejected",
  "Cancelled",
]);

export const deliveryStatus = pgEnum("delivery_status", [
  "Submitted",
  "Contestable",
  "Escalated",
  "Final",
]);

export const orgs = pgTable("orgs", {
  contractId: text("contract_id")
    .primaryKey()
    .references(() => orgProfiles.contractId),
  token: text("token").notNull(),
  codeHash: text("code_hash").notNull(),
  createdLedger: integer("created_ledger").notNull(),
  /** True while data is being rebuilt from the contract. */
  stale: boolean("stale").notNull().default(false),
});

export const orgMembers = pgTable(
  "org_members",
  {
    contractId: text("contract_id")
      .notNull()
      .references(() => orgs.contractId),
    address: text("address").notNull(),
    roles: integer("roles").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.contractId, t.address] }),
    index("org_members_address_idx").on(t.address),
  ],
);

export const budgets = pgTable(
  "budgets",
  {
    contractId: text("contract_id")
      .notNull()
      .references(() => orgs.contractId),
    budgetId: integer("budget_id").notNull(),
    /** The name itself is private. See budget_names. */
    nameHash: text("name_hash").notNull(),
    allocated: amount("allocated").notNull(),
    available: amount("available").notNull(),
    reserved: amount("reserved").notNull(),
    spent: amount("spent").notNull(),
    active: boolean("active").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.contractId, t.budgetId] }),
    check("budgets_balanced", sql`${t.allocated} = ${t.available} + ${t.reserved} + ${t.spent}`),
  ],
);

export const purchaseOrders = pgTable(
  "purchase_orders",
  {
    contractId: text("contract_id").notNull(),
    poId: u64("po_id").notNull(),
    budgetId: integer("budget_id").notNull(),
    requester: text("requester").notNull(),
    receiver: text("receiver").notNull(),
    seller: text("seller").notNull(),
    payout: text("payout").notNull(),
    arbiter: text("arbiter").notNull(),
    pendingArbiter: text("pending_arbiter"),
    total: amount("total").notNull(),
    paid: amount("paid").notNull(),
    refunded: amount("refunded").notNull(),
    approvalsNeeded: integer("approvals_needed").notNull(),
    approvalExpiresAt: time("approval_expires_at").notNull(),
    deliveryDeadline: time("delivery_deadline").notNull(),
    metadataHash: text("metadata_hash").notNull(),
    status: poStatus("status").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.contractId, t.poId] }),
    foreignKey({
      columns: [t.contractId, t.budgetId],
      foreignColumns: [budgets.contractId, budgets.budgetId],
    }),
    index("purchase_orders_seller_idx").on(t.seller),
    index("purchase_orders_arbiter_idx").on(t.arbiter),
    index("purchase_orders_status_idx").on(t.contractId, t.status),
    check("purchase_orders_paid", sql`${t.refunded} <= ${t.paid} and ${t.paid} <= ${t.total}`),
  ],
);

export const poLines = pgTable(
  "po_lines",
  {
    contractId: text("contract_id").notNull(),
    poId: u64("po_id").notNull(),
    lineNo: integer("line_no").notNull(),
    quantity: u64("quantity").notNull(),
    unitPrice: amount("unit_price").notNull(),
    accepted: u64("accepted").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.contractId, t.poId, t.lineNo] }),
    foreignKey({
      columns: [t.contractId, t.poId],
      foreignColumns: [purchaseOrders.contractId, purchaseOrders.poId],
    }),
    check("po_lines_accepted", sql`${t.accepted} <= ${t.quantity}`),
  ],
);

export const approvals = pgTable(
  "approvals",
  {
    contractId: text("contract_id").notNull(),
    poId: u64("po_id").notNull(),
    approver: text("approver").notNull(),
    txHash: text("tx_hash").notNull(),
    approvedAt: time("approved_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.contractId, t.poId, t.approver] }),
    foreignKey({
      columns: [t.contractId, t.poId],
      foreignColumns: [purchaseOrders.contractId, purchaseOrders.poId],
    }),
  ],
);

export const deliveries = pgTable(
  "deliveries",
  {
    contractId: text("contract_id").notNull(),
    poId: u64("po_id").notNull(),
    number: integer("number").notNull(),
    status: deliveryStatus("status").notNull(),
    evidenceHash: text("evidence_hash").notNull(),
    reviewHash: text("review_hash"),
    inspectionEndsAt: time("inspection_ends_at").notNull(),
    contestEndsAt: time("contest_ends_at"),
  },
  (t) => [
    primaryKey({ columns: [t.contractId, t.poId, t.number] }),
    foreignKey({
      columns: [t.contractId, t.poId],
      foreignColumns: [purchaseOrders.contractId, purchaseOrders.poId],
    }),
  ],
);

export const deliveryLines = pgTable(
  "delivery_lines",
  {
    contractId: text("contract_id").notNull(),
    poId: u64("po_id").notNull(),
    number: integer("number").notNull(),
    lineNo: integer("line_no").notNull(),
    claimed: u64("claimed").notNull(),
    accepted: u64("accepted").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.contractId, t.poId, t.number, t.lineNo] }),
    foreignKey({
      columns: [t.contractId, t.poId, t.number],
      foreignColumns: [deliveries.contractId, deliveries.poId, deliveries.number],
    }),
    check("delivery_lines_accepted", sql`${t.accepted} <= ${t.claimed}`),
  ],
);

export const payments = pgTable(
  "payments",
  {
    txHash: text("tx_hash").notNull(),
    eventIndex: integer("event_index").notNull(),
    contractId: text("contract_id").notNull(),
    poId: u64("po_id").notNull(),
    deliveryNumber: integer("delivery_number").notNull(),
    to: text("to").notNull(),
    amount: amount("amount").notNull(),
    paidAt: time("paid_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.txHash, t.eventIndex] }),
    foreignKey({
      columns: [t.contractId, t.poId, t.deliveryNumber],
      foreignColumns: [deliveries.contractId, deliveries.poId, deliveries.number],
    }),
  ],
);

export const refunds = pgTable(
  "refunds",
  {
    txHash: text("tx_hash").notNull(),
    eventIndex: integer("event_index").notNull(),
    contractId: text("contract_id").notNull(),
    poId: u64("po_id").notNull(),
    amount: amount("amount").notNull(),
    refundedAt: time("refunded_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.txHash, t.eventIndex] }),
    foreignKey({
      columns: [t.contractId, t.poId],
      foreignColumns: [purchaseOrders.contractId, purchaseOrders.poId],
    }),
  ],
);

export const chainEvents = pgTable(
  "chain_events",
  {
    eventId: text("event_id").primaryKey(),
    contractId: text("contract_id").notNull(),
    ledger: integer("ledger").notNull(),
    txHash: text("tx_hash").notNull(),
    name: text("name").notNull(),
    payload: jsonb("payload").notNull(),
  },
  (t) => [index("chain_events_contract_idx").on(t.contractId, t.ledger)],
);

export const indexerCursor = pgTable("indexer_cursor", {
  stream: text("stream").primaryKey(),
  cursor: text("cursor").notNull(),
  ledger: integer("ledger").notNull(),
});
