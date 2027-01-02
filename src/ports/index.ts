// Task: A-01 (issue #1). The outside world behind interfaces, so every feature can be
// tested without a network, a file store, a scanner or a mail server. The real versions
// live in src/adapters; the test versions in src/ports/fakes.ts.

export interface Clock {
  now(): Date;
}

export const systemClock: Clock = { now: () => new Date() };

/** Roles bits as the contract stores them. */
export const ROLE_BITS = { admin: 1, finance: 2, requester: 4, approver: 8, receiver: 16 } as const;
export type Role = keyof typeof ROLE_BITS;

export type PoStatus = "Pending" | "Approved" | "Active" | "Closed" | "Rejected" | "Cancelled";

/** What the API reads straight from the contract, never from its own tables. */
export interface ChainOrder {
  poId: bigint;
  budgetId: number;
  requester: string;
  receiver: string;
  seller: string;
  payout: string;
  arbiter: string;
  total: bigint;
  paid: bigint;
  refunded: bigint;
  metadataHash: string;
  status: PoStatus;
  approvalsNeeded: number;
  approvals: string[];
  pendingArbiter: string | null;
  lines: ChainLine[];
  deliveryCount: number;
  approvalExpiresAt: Date;
  deliveryDeadline: Date;
}

export interface ChainLine {
  quantity: bigint;
  unitPrice: bigint;
  accepted: bigint;
}

export type DeliveryStatus = "Submitted" | "Contestable" | "Escalated" | "Final";

export interface ChainDelivery {
  number: number;
  status: DeliveryStatus;
  evidenceHash: string;
  reviewHash: string | null;
  inspectionEndsAt: Date;
  contestEndsAt: Date | null;
  lines: { claimed: bigint; accepted: bigint }[];
}

export interface ChainBudget {
  budgetId: number;
  nameHash: string;
  allocated: bigint;
  available: bigint;
  reserved: bigint;
  spent: bigint;
  active: boolean;
}

export interface ChainTreasury {
  unallocated: bigint;
  custody: bigint;
}

/**
 * Fresh reads from the contract. Every method throws `ChainUnavailableError` when the
 * network cannot be reached; callers must then refuse, never guess (Constraints A2, A4).
 */
export interface ChainReader {
  /** SHA-256 of the contract's Wasm, lowercase hex, or null when the address holds no contract. */
  codeHash(contractId: string): Promise<string | null>;
  token(contractId: string): Promise<string>;
  memberRoles(contractId: string, address: string): Promise<number>;
  order(contractId: string, poId: bigint): Promise<ChainOrder | null>;
  delivery(contractId: string, poId: bigint, number: number): Promise<ChainDelivery | null>;
  budget(contractId: string, budgetId: number): Promise<ChainBudget | null>;
  budgetCount(contractId: string): Promise<number>;
  orderCount(contractId: string): Promise<bigint>;
  treasury(contractId: string): Promise<ChainTreasury>;
  /** The contract's own token balance. */
  tokenBalance(contractId: string): Promise<bigint>;
}

export class ChainUnavailableError extends Error {
  constructor(detail = "the network did not answer") {
    super(`Could not read the contract: ${detail}.`);
    this.name = "ChainUnavailableError";
  }
}

/** Private files. Keys are random; the API never derives them from names. */
export interface FileStore {
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  /** A link that stops working after `ttlSeconds`. */
  signedUrl(key: string, ttlSeconds: number): Promise<string>;
  exists(key: string): Promise<boolean>;
}

export type ScanResult = { status: "clean" } | { status: "infected"; detail: string };

/** Malware scanning. `ScannerOfflineError` means refuse the upload. */
export interface Scanner {
  scan(bytes: Uint8Array): Promise<ScanResult>;
}

export class ScannerOfflineError extends Error {
  constructor() {
    super("The file scanner is not available. The upload was refused.");
    this.name = "ScannerOfflineError";
  }
}

export interface Alert {
  /** Short, stable code such as "balance-mismatch". */
  code: string;
  severity: "warning" | "urgent";
  /** Plain words, never private data (Constraints A6). */
  message: string;
  contractId?: string;
}

export interface Alerts {
  send(alert: Alert): Promise<void>;
}

export interface Mail {
  to: string;
  subject: string;
  /** A link to the app, never the private details themselves. */
  text: string;
}

export interface Mailer {
  send(mail: Mail): Promise<void>;
}

/** Proves that a wallet signed a sign-in challenge. The real one speaks SEP-10. */
export interface WalletVerifier {
  /**
   * Returns the address that signed `signed` for `challenge`, or null when the signature,
   * the site or the network in it is wrong.
   */
  verify(challenge: string, signed: string): Promise<string | null>;
}

export interface Ports {
  clock: Clock;
  chain: ChainReader;
  files: FileStore;
  scanner: Scanner;
  alerts: Alerts;
  mailer: Mailer;
  wallet: WalletVerifier;
}
