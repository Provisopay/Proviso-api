import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import type {
  Approval,
  Budget,
  ChainEvent,
  Delivery,
  DeliveryLine,
  IndexerCursor,
  MemoryData,
  Org,
  OrgMember,
  Payment,
  PoLine,
  PurchaseOrder,
  Refund,
} from "../db/memory.ts";
import { poKey } from "../db/memory.ts";
import * as s from "../db/schema/index.ts";

// LOCKED. Task: A-08. Everything the indexer writes, behind one interface. This and
// rebuild.ts are the only code that writes chain-derived tables (Constraints A3).
// A memory version for tests; a Drizzle version where `transaction` is one database
// transaction, so event, rows and cursor land together or not at all.

export interface IndexerWrites {
  insertEvent(event: ChainEvent): Promise<void>;
  putOrg(org: Org): Promise<void>;
  putMember(member: OrgMember): Promise<void>;
  putBudget(budget: Budget): Promise<void>;
  getBudget(contractId: string, budgetId: number): Promise<Budget | undefined>;
  putOrder(order: PurchaseOrder): Promise<void>;
  getOrder(contractId: string, poId: bigint): Promise<PurchaseOrder | undefined>;
  putLine(line: PoLine): Promise<void>;
  getLines(contractId: string, poId: bigint): Promise<PoLine[]>;
  putApproval(approval: Approval): Promise<void>;
  putDelivery(delivery: Delivery): Promise<void>;
  getDelivery(contractId: string, poId: bigint, number: number): Promise<Delivery | undefined>;
  putDeliveryLine(line: DeliveryLine): Promise<void>;
  getDeliveryLines(contractId: string, poId: bigint, number: number): Promise<DeliveryLine[]>;
  putPayment(payment: Payment): Promise<void>;
  putRefund(refund: Refund): Promise<void>;
  setCursor(cursor: IndexerCursor): Promise<void>;
  /** Private table, allowed direction: documents learn which order carries their hashes. */
  attachDocuments(contractId: string, poId: bigint, sha256s: string[]): Promise<void>;
  draftDocumentHashes(contractId: string, metadataHash: string): Promise<string[]>;
  /** Empties derived rows of one organization. Keeps its events, cursor and org row. */
  clearDerived(contractId: string): Promise<void>;
}

export interface IndexerStore {
  followed(): Promise<Org[]>;
  org(contractId: string): Promise<Org | undefined>;
  setStale(contractId: string, stale: boolean): Promise<void>;
  cursor(stream: string): Promise<IndexerCursor | undefined>;
  hasEvent(eventId: string): Promise<boolean>;
  /** All stored events of one contract in ledger order, optionally one name. */
  events(contractId: string, name?: string): Promise<ChainEvent[]>;
  transaction(work: (tx: IndexerWrites) => Promise<void>): Promise<void>;
}

function memoryWrites(data: MemoryData): IndexerWrites {
  return {
    async insertEvent(event) {
      data.chainEvents.insert(event);
    },
    async putOrg(org) {
      data.orgs.put(org);
    },
    async putMember(member) {
      if (member.roles === 0) data.orgMembers.delete(`${member.contractId}:${member.address}`);
      else data.orgMembers.put(member);
    },
    async putBudget(budget) {
      if (budget.allocated !== budget.available + budget.reserved + budget.spent) {
        throw new Error(`budget ${budget.budgetId} does not balance`);
      }
      data.budgets.put(budget);
    },
    async getBudget(contractId, budgetId) {
      return data.budgets.get(`${contractId}:${budgetId}`);
    },
    async putOrder(order) {
      if (order.refunded > order.paid || order.paid > order.total)
        throw new Error(`order ${order.poId} paid out of range`);
      data.purchaseOrders.put(order);
    },
    async getOrder(contractId, poId) {
      return data.purchaseOrders.get(poKey(contractId, poId));
    },
    async putLine(line) {
      if (line.accepted > line.quantity) throw new Error("accepted above quantity");
      data.poLines.put(line);
    },
    async getLines(contractId, poId) {
      return data.poLines
        .find((l) => l.contractId === contractId && l.poId === poId)
        .sort((a, b) => a.lineNo - b.lineNo);
    },
    async putApproval(approval) {
      data.approvals.put(approval);
    },
    async putDelivery(delivery) {
      data.deliveries.put(delivery);
    },
    async getDelivery(contractId, poId, number) {
      return data.deliveries.get(`${poKey(contractId, poId)}:${number}`);
    },
    async putDeliveryLine(line) {
      if (line.accepted > line.claimed) throw new Error("accepted above claimed");
      data.deliveryLines.put(line);
    },
    async getDeliveryLines(contractId, poId, number) {
      return data.deliveryLines
        .find((l) => l.contractId === contractId && l.poId === poId && l.number === number)
        .sort((a, b) => a.lineNo - b.lineNo);
    },
    async putPayment(payment) {
      data.payments.insert(payment);
    },
    async putRefund(refund) {
      data.refunds.insert(refund);
    },
    async setCursor(cursor) {
      data.indexerCursor.put(cursor);
    },
    async attachDocuments(contractId, poId, sha256s) {
      for (const d of data.documents.find(
        (d) => d.contractId === contractId && d.poId === null && sha256s.includes(d.sha256),
      )) {
        data.documents.put({ ...d, poId });
      }
    },
    async clearDerived(contractId) {
      for (const table of data.chainTables()) {
        if (
          table === (data.chainEvents as unknown) ||
          table === (data.indexerCursor as unknown) ||
          table === (data.orgs as unknown)
        )
          continue;
        for (const row of table.find(
          (r) => (r as { contractId: string }).contractId === contractId,
        )) {
          table.delete(keyOf(table, row));
        }
      }
    },
    async draftDocumentHashes(contractId, metadataHash) {
      const draft = data.poDrafts.first(
        (d) => d.contractId === contractId && d.metadataHash === metadataHash,
      );
      const docs =
        (draft?.metadata as { documents?: { sha256: string }[] } | undefined)?.documents ?? [];
      return docs.map((d) => d.sha256);
    },
  };
}

export function memoryIndexerStore(data: MemoryData): IndexerStore {
  return {
    async followed() {
      return data.orgs.all();
    },
    async org(contractId) {
      return data.orgs.get(contractId);
    },
    async setStale(contractId, stale) {
      const org = data.orgs.get(contractId);
      if (org !== undefined) data.orgs.put({ ...org, stale });
    },
    async cursor(stream) {
      return data.indexerCursor.get(stream);
    },
    async hasEvent(eventId) {
      return data.chainEvents.has(eventId);
    },
    async events(contractId, name) {
      return data.chainEvents
        .find((e) => e.contractId === contractId && (name === undefined || e.name === name))
        .sort((a, b) => a.eventId.localeCompare(b.eventId));
    },
    async transaction(work) {
      // Rows are never changed in place, only replaced, so a snapshot of references is a
      // full copy. On a throw every table goes back, like a database rollback.
      const tables = [
        ...data.chainTables(),
        data.documents as unknown as typeof data.chainTables extends () => (infer T)[] ? T : never,
      ];
      const snapshot = tables.map((t) => t.all());
      try {
        await work(memoryWrites(data));
      } catch (error) {
        tables.forEach((t, i) => {
          t.clear();
          for (const row of snapshot[i] ?? []) t.put(row);
        });
        throw error;
      }
    },
  };
}

function keyOf(table: unknown, row: unknown): string {
  return (table as { key: (r: unknown) => string }).key(row);
}

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

function drizzleWrites(tx: Tx): IndexerWrites {
  return {
    async insertEvent(event) {
      await tx.insert(s.chainEvents).values(event);
    },
    async putOrg(org) {
      await tx
        .insert(s.orgs)
        .values(org)
        .onConflictDoUpdate({ target: s.orgs.contractId, set: org });
    },
    async putMember(member) {
      if (member.roles === 0) {
        await tx
          .delete(s.orgMembers)
          .where(
            and(
              eq(s.orgMembers.contractId, member.contractId),
              eq(s.orgMembers.address, member.address),
            ),
          );
      } else {
        await tx
          .insert(s.orgMembers)
          .values(member)
          .onConflictDoUpdate({
            target: [s.orgMembers.contractId, s.orgMembers.address],
            set: { roles: member.roles },
          });
      }
    },
    async putBudget(budget) {
      await tx
        .insert(s.budgets)
        .values(budget)
        .onConflictDoUpdate({ target: [s.budgets.contractId, s.budgets.budgetId], set: budget });
    },
    async getBudget(contractId, budgetId) {
      return (
        await tx
          .select()
          .from(s.budgets)
          .where(and(eq(s.budgets.contractId, contractId), eq(s.budgets.budgetId, budgetId)))
          .limit(1)
      )[0];
    },
    async putOrder(order) {
      await tx
        .insert(s.purchaseOrders)
        .values(order)
        .onConflictDoUpdate({
          target: [s.purchaseOrders.contractId, s.purchaseOrders.poId],
          set: order,
        });
    },
    async getOrder(contractId, poId) {
      return (
        await tx
          .select()
          .from(s.purchaseOrders)
          .where(and(eq(s.purchaseOrders.contractId, contractId), eq(s.purchaseOrders.poId, poId)))
          .limit(1)
      )[0];
    },
    async putLine(line) {
      await tx
        .insert(s.poLines)
        .values(line)
        .onConflictDoUpdate({
          target: [s.poLines.contractId, s.poLines.poId, s.poLines.lineNo],
          set: line,
        });
    },
    async getLines(contractId, poId) {
      return tx
        .select()
        .from(s.poLines)
        .where(and(eq(s.poLines.contractId, contractId), eq(s.poLines.poId, poId)))
        .orderBy(s.poLines.lineNo);
    },
    async putApproval(approval) {
      await tx.insert(s.approvals).values(approval).onConflictDoNothing();
    },
    async putDelivery(delivery) {
      await tx
        .insert(s.deliveries)
        .values(delivery)
        .onConflictDoUpdate({
          target: [s.deliveries.contractId, s.deliveries.poId, s.deliveries.number],
          set: delivery,
        });
    },
    async getDelivery(contractId, poId, number) {
      return (
        await tx
          .select()
          .from(s.deliveries)
          .where(
            and(
              eq(s.deliveries.contractId, contractId),
              eq(s.deliveries.poId, poId),
              eq(s.deliveries.number, number),
            ),
          )
          .limit(1)
      )[0];
    },
    async putDeliveryLine(line) {
      await tx
        .insert(s.deliveryLines)
        .values(line)
        .onConflictDoUpdate({
          target: [
            s.deliveryLines.contractId,
            s.deliveryLines.poId,
            s.deliveryLines.number,
            s.deliveryLines.lineNo,
          ],
          set: line,
        });
    },
    async getDeliveryLines(contractId, poId, number) {
      return tx
        .select()
        .from(s.deliveryLines)
        .where(
          and(
            eq(s.deliveryLines.contractId, contractId),
            eq(s.deliveryLines.poId, poId),
            eq(s.deliveryLines.number, number),
          ),
        )
        .orderBy(s.deliveryLines.lineNo);
    },
    async putPayment(payment) {
      await tx.insert(s.payments).values(payment);
    },
    async putRefund(refund) {
      await tx.insert(s.refunds).values(refund);
    },
    async setCursor(cursor) {
      await tx
        .insert(s.indexerCursor)
        .values(cursor)
        .onConflictDoUpdate({
          target: s.indexerCursor.stream,
          set: { cursor: cursor.cursor, ledger: cursor.ledger },
        });
    },
    async attachDocuments(contractId, poId, sha256s) {
      if (sha256s.length === 0) return;
      const { inArray, isNull } = await import("drizzle-orm");
      await tx
        .update(s.documents)
        .set({ poId })
        .where(
          and(
            eq(s.documents.contractId, contractId),
            isNull(s.documents.poId),
            inArray(s.documents.sha256, sha256s),
          ),
        );
    },
    async clearDerived(contractId) {
      await tx.delete(s.payments).where(eq(s.payments.contractId, contractId));
      await tx.delete(s.refunds).where(eq(s.refunds.contractId, contractId));
      await tx.delete(s.deliveryLines).where(eq(s.deliveryLines.contractId, contractId));
      await tx.delete(s.deliveries).where(eq(s.deliveries.contractId, contractId));
      await tx.delete(s.approvals).where(eq(s.approvals.contractId, contractId));
      await tx.delete(s.poLines).where(eq(s.poLines.contractId, contractId));
      await tx.delete(s.purchaseOrders).where(eq(s.purchaseOrders.contractId, contractId));
      await tx.delete(s.budgets).where(eq(s.budgets.contractId, contractId));
      await tx.delete(s.orgMembers).where(eq(s.orgMembers.contractId, contractId));
    },
    async draftDocumentHashes(contractId, metadataHash) {
      const [draft] = await tx
        .select({ metadata: s.poDrafts.metadata })
        .from(s.poDrafts)
        .where(
          and(eq(s.poDrafts.contractId, contractId), eq(s.poDrafts.metadataHash, metadataHash)),
        )
        .limit(1);
      const docs =
        (draft?.metadata as { documents?: { sha256: string }[] } | undefined)?.documents ?? [];
      return docs.map((d) => d.sha256);
    },
  };
}

export function drizzleIndexerStore(db: Db): IndexerStore {
  return {
    async followed() {
      return db.select().from(s.orgs);
    },
    async org(contractId) {
      return (await db.select().from(s.orgs).where(eq(s.orgs.contractId, contractId)).limit(1))[0];
    },
    async setStale(contractId, stale) {
      await db.update(s.orgs).set({ stale }).where(eq(s.orgs.contractId, contractId));
    },
    async cursor(stream) {
      return (
        await db.select().from(s.indexerCursor).where(eq(s.indexerCursor.stream, stream)).limit(1)
      )[0];
    },
    async hasEvent(eventId) {
      return (
        (
          await db
            .select({ id: s.chainEvents.eventId })
            .from(s.chainEvents)
            .where(eq(s.chainEvents.eventId, eventId))
            .limit(1)
        ).length > 0
      );
    },
    async events(contractId, name) {
      const where =
        name === undefined
          ? eq(s.chainEvents.contractId, contractId)
          : and(eq(s.chainEvents.contractId, contractId), eq(s.chainEvents.name, name));
      return db.select().from(s.chainEvents).where(where).orderBy(s.chainEvents.eventId);
    },
    async transaction(work) {
      await db.transaction(async (tx) => work(drizzleWrites(tx)));
    },
  };
}
