// Task: A-01 (issue #1). Seed data with an order in every state, for tests and for a
// local database. Addresses are well-formed but made up; nothing here exists on-chain.

import { randomUUID } from "node:crypto";
import { metadataHash } from "../hash/metadata.ts";
import { ROLE_BITS } from "../ports/index.ts";
import { MemoryData, type PurchaseOrder } from "./memory.ts";

function address(prefix: "G" | "C", n: number): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const body = Array.from({ length: 55 }, (_, i) => alphabet[(i * 7 + n * 13) % 32]).join("");
  return `${prefix}${body}`;
}

export const SEED_CONTRACT = address("C", 1);
export const SEED_OTHER_CONTRACT = address("C", 2);
export const SEED_TOKEN = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
export const SEED_CODE_HASH = "c6a6788a7ca9d9615c869967638b83dfe485291a84d23cdb61fa0370265d8634";
export const SEED_START = new Date("2027-01-01T00:00:00Z");

export const SEED_ADDRESSES = {
  admin: address("G", 1),
  finance: address("G", 2),
  requester: address("G", 3),
  approver1: address("G", 4),
  approver2: address("G", 5),
  receiver: address("G", 6),
  seller: address("G", 7),
  arbiter: address("G", 8),
  outsider: address("G", 9),
  auditor: address("G", 10),
  otherOrgAdmin: address("G", 11),
} as const;

export type SeedPerson = keyof typeof SEED_ADDRESSES;

/** Fixed user ids so tests can refer to them. */
export const SEED_USER_IDS: Record<SeedPerson, string> = {
  admin: "00000000-0000-4000-8000-000000000001",
  finance: "00000000-0000-4000-8000-000000000002",
  requester: "00000000-0000-4000-8000-000000000003",
  approver1: "00000000-0000-4000-8000-000000000004",
  approver2: "00000000-0000-4000-8000-000000000005",
  receiver: "00000000-0000-4000-8000-000000000006",
  seller: "00000000-0000-4000-8000-000000000007",
  arbiter: "00000000-0000-4000-8000-000000000008",
  outsider: "00000000-0000-4000-8000-000000000009",
  auditor: "00000000-0000-4000-8000-000000000010",
  otherOrgAdmin: "00000000-0000-4000-8000-000000000011",
};

export const SEED_ORDERS = {
  pending: 1n,
  approved: 2n,
  active: 3n,
  closed: 4n,
  rejected: 5n,
  cancelled: 6n,
  /** Active with a delivery waiting for review. */
  awaitingReview: 7n,
  /** Active with an escalated delivery. */
  escalated: 8n,
} as const;

export const SEED_METADATA = {
  version: 1 as const,
  salt: "bb".repeat(32),
  title: "Lab stools",
  lines: [{ description: "Stool, adjustable" }],
  notes: "",
  documents: [] as { sha256: string }[],
};
/** Every seeded order carries the hash of SEED_METADATA, so the one draft matches them all. */
export const SEED_HASH = metadataHash(SEED_METADATA);

function days(n: number): Date {
  return new Date(SEED_START.getTime() + n * 86_400_000);
}

function tx(n: number): string {
  return n.toString(16).padStart(64, "0");
}

export function seedMemory(data = new MemoryData()): MemoryData {
  const c = SEED_CONTRACT;
  for (const [name, addr] of Object.entries(SEED_ADDRESSES) as [SeedPerson, string][]) {
    data.users.put({
      id: SEED_USER_IDS[name],
      address: addr,
      email: name === "outsider" ? null : `${name}@example.test`,
      displayName: name,
    });
  }
  data.orgProfiles.put({
    contractId: c,
    name: "Demo School District",
    registeredBy: SEED_USER_IDS.admin,
    createdAt: SEED_START,
  });
  data.orgProfiles.put({
    contractId: SEED_OTHER_CONTRACT,
    name: "Other Org",
    registeredBy: SEED_USER_IDS.otherOrgAdmin,
    createdAt: SEED_START,
  });
  data.orgs.put({
    contractId: c,
    token: SEED_TOKEN,
    codeHash: SEED_CODE_HASH,
    createdLedger: 100,
    stale: false,
  });
  data.orgs.put({
    contractId: SEED_OTHER_CONTRACT,
    token: SEED_TOKEN,
    codeHash: SEED_CODE_HASH,
    createdLedger: 100,
    stale: false,
  });
  const roles: [SeedPerson, number][] = [
    ["admin", ROLE_BITS.admin],
    ["finance", ROLE_BITS.finance],
    ["requester", ROLE_BITS.requester],
    ["approver1", ROLE_BITS.approver],
    ["approver2", ROLE_BITS.approver],
    ["receiver", ROLE_BITS.receiver],
  ];
  for (const [name, bits] of roles)
    data.orgMembers.put({ contractId: c, address: SEED_ADDRESSES[name], roles: bits });
  data.orgMembers.put({
    contractId: SEED_OTHER_CONTRACT,
    address: SEED_ADDRESSES.otherOrgAdmin,
    roles: ROLE_BITS.admin,
  });

  data.budgetNames.put({
    contractId: c,
    nameHash: "01".repeat(32),
    name: "Science",
    salt: "aa".repeat(32),
    createdBy: SEED_USER_IDS.finance,
    createdAt: SEED_START,
  });
  data.budgets.put({
    contractId: c,
    budgetId: 1,
    nameHash: "01".repeat(32),
    allocated: 10_000n,
    available: 7_600n,
    reserved: 2_000n,
    spent: 400n,
    active: true,
  });
  // Budget 2 has no stored name on purpose.
  data.budgets.put({
    contractId: c,
    budgetId: 2,
    nameHash: "02".repeat(32),
    allocated: 500n,
    available: 500n,
    reserved: 0n,
    spent: 0n,
    active: false,
  });

  const a = SEED_ADDRESSES;
  const order = (poId: bigint, status: PurchaseOrder["status"], paid = 0n, deliveryCount = 0) => {
    data.purchaseOrders.put({
      contractId: c,
      poId,
      budgetId: 1,
      requester: a.requester,
      receiver: a.receiver,
      seller: a.seller,
      payout: a.seller,
      arbiter: a.arbiter,
      pendingArbiter: null,
      total: 500n,
      paid,
      refunded: 0n,
      approvalsNeeded: 2,
      approvalExpiresAt: days(7),
      deliveryDeadline: days(30),
      metadataHash: SEED_HASH,
      status,
    });
    data.poLines.put({
      contractId: c,
      poId,
      lineNo: 0,
      quantity: 10n,
      unitPrice: 50n,
      accepted: paid / 50n,
    });
    void deliveryCount;
  };
  order(SEED_ORDERS.pending, "Pending");
  order(SEED_ORDERS.approved, "Approved");
  order(SEED_ORDERS.active, "Active");
  order(SEED_ORDERS.closed, "Closed", 400n);
  order(SEED_ORDERS.rejected, "Rejected");
  order(SEED_ORDERS.cancelled, "Cancelled");
  order(SEED_ORDERS.awaitingReview, "Active");
  order(SEED_ORDERS.escalated, "Active");

  for (const poId of [
    SEED_ORDERS.approved,
    SEED_ORDERS.active,
    SEED_ORDERS.closed,
    SEED_ORDERS.awaitingReview,
    SEED_ORDERS.escalated,
  ]) {
    data.approvals.put({
      contractId: c,
      poId,
      approver: a.approver1,
      txHash: tx(Number(poId) * 10 + 1),
      approvedAt: days(1),
    });
    data.approvals.put({
      contractId: c,
      poId,
      approver: a.approver2,
      txHash: tx(Number(poId) * 10 + 2),
      approvedAt: days(2),
    });
  }
  data.approvals.put({
    contractId: c,
    poId: SEED_ORDERS.pending,
    approver: a.approver1,
    txHash: tx(11),
    approvedAt: days(1),
  });

  // Closed order: delivery of 10, 8 accepted, paid 400.
  data.deliveries.put({
    contractId: c,
    poId: SEED_ORDERS.closed,
    number: 1,
    status: "Final",
    evidenceHash: SEED_HASH,
    reviewHash: SEED_HASH,
    inspectionEndsAt: days(12),
    contestEndsAt: null,
  });
  data.deliveryLines.put({
    contractId: c,
    poId: SEED_ORDERS.closed,
    number: 1,
    lineNo: 0,
    claimed: 10n,
    accepted: 8n,
  });
  data.payments.put({
    txHash: tx(46),
    eventIndex: 0,
    contractId: c,
    poId: SEED_ORDERS.closed,
    deliveryNumber: 1,
    to: a.seller,
    amount: 400n,
    paidAt: days(6),
  });
  // Awaiting review: submitted, inspection window open.
  data.deliveries.put({
    contractId: c,
    poId: SEED_ORDERS.awaitingReview,
    number: 1,
    status: "Submitted",
    evidenceHash: SEED_HASH,
    reviewHash: null,
    inspectionEndsAt: days(12),
    contestEndsAt: null,
  });
  data.deliveryLines.put({
    contractId: c,
    poId: SEED_ORDERS.awaitingReview,
    number: 1,
    lineNo: 0,
    claimed: 10n,
    accepted: 0n,
  });
  // Escalated: waits for the arbiter.
  data.deliveries.put({
    contractId: c,
    poId: SEED_ORDERS.escalated,
    number: 1,
    status: "Escalated",
    evidenceHash: SEED_HASH,
    reviewHash: SEED_HASH,
    inspectionEndsAt: days(12),
    contestEndsAt: days(19),
  });
  data.deliveryLines.put({
    contractId: c,
    poId: SEED_ORDERS.escalated,
    number: 1,
    lineNo: 0,
    claimed: 10n,
    accepted: 5n,
  });

  // Timeline events for the closed order, in ledger order.
  const events: [number, string, Record<string, unknown>][] = [
    [
      100,
      "po_submitted",
      {
        poId: "4",
        budgetId: "1",
        requester: a.requester,
        seller: a.seller,
        total: "500",
        metadataHash: SEED_HASH,
      },
    ],
    [101, "po_approved", { poId: "4", approver: a.approver1 }],
    [102, "po_approved", { poId: "4", approver: a.approver2 }],
    [
      102,
      "po_reserved",
      { poId: "4", budgetId: "1", amount: "500", available: "7600", reserved: "2500" },
    ],
    [103, "po_acknowledged", { poId: "4" }],
    [
      104,
      "delivery_submitted",
      { poId: "4", number: "1", claimed: ["10"], evidenceHash: SEED_HASH },
    ],
    [105, "delivery_reviewed", { poId: "4", number: "1", accepted: ["8"] }],
    [
      105,
      "payment_made",
      {
        poId: "4",
        budgetId: "1",
        number: "1",
        to: a.seller,
        amount: "400",
        reserved: "2100",
        spent: "400",
      },
    ],
    [
      140,
      "po_closed",
      { poId: "4", budgetId: "1", released: "100", available: "7600", reserved: "2000" },
    ],
  ];
  events.forEach(([ledger, name, payload], i) => {
    data.chainEvents.put({
      eventId: `${String(ledger).padStart(10, "0")}-${String(i).padStart(10, "0")}`,
      contractId: c,
      ledger,
      txHash: tx(1000 + i),
      name,
      payload: { ...payload, at: new Date(SEED_START.getTime() + ledger * 5000).toISOString() },
    });
  });
  data.indexerCursor.put({ stream: c, cursor: "0000000140-0000000008", ledger: 140 });

  // A draft for the pending order, matched by hash, and a document on it.
  data.poDrafts.put({
    id: "10000000-0000-4000-8000-000000000001",
    contractId: c,
    metadataHash: SEED_HASH,
    metadata: SEED_METADATA,
    salt: "bb".repeat(32),
    createdBy: SEED_USER_IDS.requester,
    createdAt: SEED_START,
  });
  data.documents.put({
    id: "20000000-0000-4000-8000-000000000001",
    contractId: c,
    poId: SEED_ORDERS.closed,
    kind: "quote",
    storageKey: "seed/quote-1",
    sha256: "cc".repeat(32),
    sizeBytes: 1234,
    uploadedBy: SEED_USER_IDS.requester,
    createdAt: SEED_START,
  });
  data.auditorGrants.put({
    contractId: c,
    userId: SEED_USER_IDS.auditor,
    grantedBy: SEED_USER_IDS.admin,
    expiresAt: days(365),
    createdAt: SEED_START,
  });
  return data;
}

export function newId(): string {
  return randomUUID();
}
