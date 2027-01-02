// Task: A-01 (issue #1). The same tables as the database, in memory, for tests and for
// the mock server. Row types come from the Drizzle schema so the two cannot drift.
// Each module's repo.ts has a memory version that reads and writes these maps and a
// Drizzle version with the same interface.

import type * as s from "./schema/index.ts";

export type Row<T extends { $inferSelect: unknown }> = T["$inferSelect"];

export type User = Row<typeof s.users>;
export type Session = Row<typeof s.sessions>;
export type AuthChallenge = Row<typeof s.authChallenges>;
export type OrgProfile = Row<typeof s.orgProfiles>;
export type BudgetName = Row<typeof s.budgetNames>;
export type PoDraft = Row<typeof s.poDrafts>;
export type Document = Row<typeof s.documents>;
export type AuditEntry = Row<typeof s.auditLog>;
export type AuditorGrant = Row<typeof s.auditorGrants>;
export type Org = Row<typeof s.orgs>;
export type OrgMember = Row<typeof s.orgMembers>;
export type Budget = Row<typeof s.budgets>;
export type PurchaseOrder = Row<typeof s.purchaseOrders>;
export type PoLine = Row<typeof s.poLines>;
export type Approval = Row<typeof s.approvals>;
export type Delivery = Row<typeof s.deliveries>;
export type DeliveryLine = Row<typeof s.deliveryLines>;
export type Payment = Row<typeof s.payments>;
export type Refund = Row<typeof s.refunds>;
export type ChainEvent = Row<typeof s.chainEvents>;
export type IndexerCursor = Row<typeof s.indexerCursor>;

/** One table: rows by primary key. */
export class Table<T> {
  private readonly rows = new Map<string, T>();
  constructor(private readonly key: (row: T) => string) {}
  get(key: string): T | undefined {
    return this.rows.get(key);
  }
  has(key: string): boolean {
    return this.rows.has(key);
  }
  /** Inserts or replaces. */
  put(row: T): T {
    this.rows.set(this.key(row), row);
    return row;
  }
  /** Inserts only. Throws on a duplicate key, as the database would. */
  insert(row: T): T {
    const key = this.key(row);
    if (this.rows.has(key)) throw new DuplicateKeyError(key);
    this.rows.set(key, row);
    return row;
  }
  delete(key: string): boolean {
    return this.rows.delete(key);
  }
  all(): T[] {
    return [...this.rows.values()];
  }
  find(where: (row: T) => boolean): T[] {
    return this.all().filter(where);
  }
  first(where: (row: T) => boolean): T | undefined {
    return this.all().find(where);
  }
  clear(): void {
    this.rows.clear();
  }
  get size(): number {
    return this.rows.size;
  }
}

export class DuplicateKeyError extends Error {
  constructor(key: string) {
    super(`A row with key ${key} already exists.`);
    this.name = "DuplicateKeyError";
  }
}

export function poKey(contractId: string, poId: bigint): string {
  return `${contractId}:${poId}`;
}

export class MemoryData {
  // Private tables
  readonly users = new Table<User>((r) => r.id);
  readonly sessions = new Table<Session>((r) => r.tokenHash);
  readonly authChallenges = new Table<AuthChallenge>((r) => r.nonceHash);
  readonly orgProfiles = new Table<OrgProfile>((r) => r.contractId);
  readonly budgetNames = new Table<BudgetName>((r) => `${r.contractId}:${r.nameHash}`);
  readonly poDrafts = new Table<PoDraft>((r) => r.id);
  readonly documents = new Table<Document>((r) => r.id);
  readonly auditLog = new Table<AuditEntry>((r) => r.id);
  readonly auditorGrants = new Table<AuditorGrant>((r) => `${r.contractId}:${r.userId}`);
  // Chain-derived tables. Only the indexer and the rebuild write these.
  readonly orgs = new Table<Org>((r) => r.contractId);
  readonly orgMembers = new Table<OrgMember>((r) => `${r.contractId}:${r.address}`);
  readonly budgets = new Table<Budget>((r) => `${r.contractId}:${r.budgetId}`);
  readonly purchaseOrders = new Table<PurchaseOrder>((r) => poKey(r.contractId, r.poId));
  readonly poLines = new Table<PoLine>((r) => `${poKey(r.contractId, r.poId)}:${r.lineNo}`);
  readonly approvals = new Table<Approval>((r) => `${poKey(r.contractId, r.poId)}:${r.approver}`);
  readonly deliveries = new Table<Delivery>((r) => `${poKey(r.contractId, r.poId)}:${r.number}`);
  readonly deliveryLines = new Table<DeliveryLine>(
    (r) => `${poKey(r.contractId, r.poId)}:${r.number}:${r.lineNo}`,
  );
  readonly payments = new Table<Payment>((r) => `${r.txHash}:${r.eventIndex}`);
  readonly refunds = new Table<Refund>((r) => `${r.txHash}:${r.eventIndex}`);
  readonly chainEvents = new Table<ChainEvent>((r) => r.eventId);
  readonly indexerCursor = new Table<IndexerCursor>((r) => r.stream);

  /** The chain-derived tables, in an order safe to empty. Private tables are not here. */
  chainTables(): Table<unknown>[] {
    return [
      this.payments,
      this.refunds,
      this.deliveryLines,
      this.deliveries,
      this.approvals,
      this.poLines,
      this.purchaseOrders,
      this.budgets,
      this.orgMembers,
      this.chainEvents,
      this.indexerCursor,
      this.orgs,
    ] as Table<unknown>[];
  }

  /** Empties every chain-derived table. Private rows stay, as a rebuild needs. */
  clearChain(): void {
    for (const table of this.chainTables()) table.clear();
  }

  /** Runs `work` and rolls every table back if it throws. One unit, like a transaction. */
  transaction<T>(work: () => T): T {
    const snapshot = this.snapshot();
    try {
      return work();
    } catch (error) {
      this.restore(snapshot);
      throw error;
    }
  }

  private tables(): Table<unknown>[] {
    return Object.values(this).filter((v): v is Table<unknown> => v instanceof Table);
  }

  private snapshot(): unknown[][] {
    return this.tables().map((t) => t.all());
  }

  private restore(snapshot: unknown[][]): void {
    this.tables().forEach((t, i) => {
      t.clear();
      for (const row of snapshot[i] ?? []) t.put(row);
    });
  }
}
