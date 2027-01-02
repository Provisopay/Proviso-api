// LOCKED. Task: A-08 (issue #9). Where events come from. The real source decodes
// contract events with the SDK; tests feed a fake. Values are JSON-safe: u64 and i128
// as decimal strings, addresses and hashes as text, lists as arrays.

export interface IndexedEvent {
  /** Unique across the chain: `<ledger>-<index in ledger>`, zero-padded so text order is ledger order. */
  eventId: string;
  ledger: number;
  txHash: string;
  /** The topic name as in the generated event table, such as `po_submitted`. */
  name: string;
  /** Decoded topics and data by their camelCase keys, without `version`. */
  fields: Record<string, unknown>;
  /** When the ledger closed. */
  at: Date;
}

export interface EventPage {
  events: IndexedEvent[];
  /** Where to continue. Null when nothing more is known. */
  nextCursor: string | null;
  latestLedger: number;
  /** When the ledger closed that `latestLedger` names. */
  latestLedgerAt: Date;
}

export class CursorTooOldError extends Error {
  constructor(public readonly stream: string) {
    super("The saved position is older than the events the network still keeps.");
    this.name = "CursorTooOldError";
  }
}

export interface EventSource {
  /** The newest position on the chain, to continue from after a rebuild. */
  latest(contractId: string): Promise<{ cursor: string; ledger: number }>;
  /**
   * Events of one contract after `cursor` (null for the contract's first ledger), at most
   * `limit`. Throws `CursorTooOldError` when the network no longer has that position.
   */
  read(contractId: string, cursor: string | null, limit: number): Promise<EventPage>;
}

export function eventId(ledger: number, index: number): string {
  return `${String(ledger).padStart(10, "0")}-${String(index).padStart(10, "0")}`;
}

export function asBigInt(value: unknown, what: string): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "string" && /^-?\d+$/.test(value)) return BigInt(value);
  if (typeof value === "number" && Number.isSafeInteger(value)) return BigInt(value);
  throw new Error(`event field ${what} is not a whole number`);
}

export function asNumber(value: unknown, what: string): number {
  const big = asBigInt(value, what);
  if (big < 0n || big > BigInt(Number.MAX_SAFE_INTEGER))
    throw new Error(`event field ${what} is out of range`);
  return Number(big);
}

export function asText(value: unknown, what: string): string {
  if (typeof value !== "string" || value === "") throw new Error(`event field ${what} is not text`);
  return value;
}

export function asBool(value: unknown, what: string): boolean {
  if (typeof value !== "boolean") throw new Error(`event field ${what} is not a boolean`);
  return value;
}

export function asBigInts(value: unknown, what: string): bigint[] {
  if (!Array.isArray(value)) throw new Error(`event field ${what} is not a list`);
  return value.map((v, i) => asBigInt(v, `${what}[${i}]`));
}
