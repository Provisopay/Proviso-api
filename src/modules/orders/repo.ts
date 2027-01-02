import { and, desc, eq } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import type {
  Approval,
  ChainEvent,
  Delivery,
  DeliveryLine,
  Document,
  MemoryData,
  Payment,
  PoDraft,
  PoLine,
  PurchaseOrder,
  Refund,
} from "../../db/memory.ts";
import * as s from "../../db/schema/index.ts";

// Database queries for orders. Tasks: A-10, A-11. Read only.

export interface OrderBundle {
  order: PurchaseOrder;
  lines: PoLine[];
  approvals: Approval[];
  deliveries: (Delivery & { lines: DeliveryLine[] })[];
  payments: Payment[];
  refunds: Refund[];
  draft: PoDraft | undefined;
  documents: Document[];
}

export interface OrdersRepo {
  list(
    contractId: string,
    filter: { status?: PurchaseOrder["status"] | undefined; party?: string | undefined },
  ): Promise<PurchaseOrder[]>;
  bundle(contractId: string, poId: bigint): Promise<OrderBundle | undefined>;
  events(contractId: string, poId: bigint): Promise<ChainEvent[]>;
  /** Orders across every organization where the address is a party or a member acts. */
  ordersFor(contractIds: string[]): Promise<PurchaseOrder[]>;
  deliveriesFor(contractIds: string[]): Promise<Delivery[]>;
  approvalsFor(contractIds: string[]): Promise<Approval[]>;
  paymentsFor(contractId: string): Promise<Payment[]>;
}

export function memoryOrdersRepo(data: MemoryData): OrdersRepo {
  return {
    async list(contractId, filter) {
      return data.purchaseOrders
        .find(
          (po) =>
            po.contractId === contractId &&
            (filter.status === undefined || po.status === filter.status) &&
            (filter.party === undefined ||
              po.seller === filter.party ||
              po.payout === filter.party ||
              po.arbiter === filter.party ||
              po.pendingArbiter === filter.party),
        )
        .sort((a, b) => (a.poId < b.poId ? 1 : -1));
    },
    async bundle(contractId, poId) {
      const order = data.purchaseOrders.get(`${contractId}:${poId}`);
      if (order === undefined) return undefined;
      const deliveries = data.deliveries
        .find((d) => d.contractId === contractId && d.poId === poId)
        .sort((a, b) => a.number - b.number)
        .map((d) => ({
          ...d,
          lines: data.deliveryLines
            .find((l) => l.contractId === contractId && l.poId === poId && l.number === d.number)
            .sort((a, b) => a.lineNo - b.lineNo),
        }));
      return {
        order,
        lines: data.poLines
          .find((l) => l.contractId === contractId && l.poId === poId)
          .sort((a, b) => a.lineNo - b.lineNo),
        approvals: data.approvals
          .find((a) => a.contractId === contractId && a.poId === poId)
          .sort((a, b) => a.approvedAt.getTime() - b.approvedAt.getTime()),
        deliveries,
        payments: data.payments
          .find((p) => p.contractId === contractId && p.poId === poId)
          .sort((a, b) => a.paidAt.getTime() - b.paidAt.getTime()),
        refunds: data.refunds.find((r) => r.contractId === contractId && r.poId === poId),
        draft: data.poDrafts.first(
          (d) => d.contractId === contractId && d.metadataHash === order.metadataHash,
        ),
        documents: data.documents.find((d) => d.contractId === contractId && d.poId === poId),
      };
    },
    async events(contractId, poId) {
      const id = poId.toString();
      return data.chainEvents
        .find((e) => e.contractId === contractId && (e.payload as { poId?: string }).poId === id)
        .sort((a, b) => a.eventId.localeCompare(b.eventId));
    },
    async ordersFor(contractIds) {
      return data.purchaseOrders.find((po) => contractIds.includes(po.contractId));
    },
    async deliveriesFor(contractIds) {
      return data.deliveries.find((d) => contractIds.includes(d.contractId));
    },
    async approvalsFor(contractIds) {
      return data.approvals.find((a) => contractIds.includes(a.contractId));
    },
    async paymentsFor(contractId) {
      return data.payments
        .find((p) => p.contractId === contractId)
        .sort((a, b) => a.paidAt.getTime() - b.paidAt.getTime());
    },
  };
}

export function drizzleOrdersRepo(db: Db): OrdersRepo {
  return {
    async list(contractId, filter) {
      const { or } = await import("drizzle-orm");
      const conditions = [eq(s.purchaseOrders.contractId, contractId)];
      if (filter.status !== undefined) conditions.push(eq(s.purchaseOrders.status, filter.status));
      if (filter.party !== undefined) {
        const party = filter.party;
        const any = or(
          eq(s.purchaseOrders.seller, party),
          eq(s.purchaseOrders.payout, party),
          eq(s.purchaseOrders.arbiter, party),
          eq(s.purchaseOrders.pendingArbiter, party),
        );
        if (any !== undefined) conditions.push(any);
      }
      return db
        .select()
        .from(s.purchaseOrders)
        .where(and(...conditions))
        .orderBy(desc(s.purchaseOrders.poId));
    },
    async bundle(contractId, poId) {
      const key = and(eq(s.purchaseOrders.contractId, contractId), eq(s.purchaseOrders.poId, poId));
      const [order] = await db.select().from(s.purchaseOrders).where(key).limit(1);
      if (order === undefined) return undefined;
      const deliveries = await db
        .select()
        .from(s.deliveries)
        .where(and(eq(s.deliveries.contractId, contractId), eq(s.deliveries.poId, poId)))
        .orderBy(s.deliveries.number);
      const deliveryLines = await db
        .select()
        .from(s.deliveryLines)
        .where(and(eq(s.deliveryLines.contractId, contractId), eq(s.deliveryLines.poId, poId)))
        .orderBy(s.deliveryLines.lineNo);
      const [draft] = await db
        .select()
        .from(s.poDrafts)
        .where(
          and(
            eq(s.poDrafts.contractId, contractId),
            eq(s.poDrafts.metadataHash, order.metadataHash),
          ),
        )
        .limit(1);
      return {
        order,
        lines: await db
          .select()
          .from(s.poLines)
          .where(and(eq(s.poLines.contractId, contractId), eq(s.poLines.poId, poId)))
          .orderBy(s.poLines.lineNo),
        approvals: await db
          .select()
          .from(s.approvals)
          .where(and(eq(s.approvals.contractId, contractId), eq(s.approvals.poId, poId)))
          .orderBy(s.approvals.approvedAt),
        deliveries: deliveries.map((d) => ({
          ...d,
          lines: deliveryLines.filter((l) => l.number === d.number),
        })),
        payments: await db
          .select()
          .from(s.payments)
          .where(and(eq(s.payments.contractId, contractId), eq(s.payments.poId, poId)))
          .orderBy(s.payments.paidAt),
        refunds: await db
          .select()
          .from(s.refunds)
          .where(and(eq(s.refunds.contractId, contractId), eq(s.refunds.poId, poId))),
        draft,
        documents: await db
          .select()
          .from(s.documents)
          .where(and(eq(s.documents.contractId, contractId), eq(s.documents.poId, poId))),
      };
    },
    async events(contractId, poId) {
      const { sql } = await import("drizzle-orm");
      return db
        .select()
        .from(s.chainEvents)
        .where(
          and(
            eq(s.chainEvents.contractId, contractId),
            sql`${s.chainEvents.payload}->>'poId' = ${poId.toString()}`,
          ),
        )
        .orderBy(s.chainEvents.eventId);
    },
    async ordersFor(contractIds) {
      if (contractIds.length === 0) return [];
      const { inArray } = await import("drizzle-orm");
      return db
        .select()
        .from(s.purchaseOrders)
        .where(inArray(s.purchaseOrders.contractId, contractIds));
    },
    async deliveriesFor(contractIds) {
      if (contractIds.length === 0) return [];
      const { inArray } = await import("drizzle-orm");
      return db.select().from(s.deliveries).where(inArray(s.deliveries.contractId, contractIds));
    },
    async approvalsFor(contractIds) {
      if (contractIds.length === 0) return [];
      const { inArray } = await import("drizzle-orm");
      return db.select().from(s.approvals).where(inArray(s.approvals.contractId, contractIds));
    },
    async paymentsFor(contractId) {
      return db
        .select()
        .from(s.payments)
        .where(eq(s.payments.contractId, contractId))
        .orderBy(s.payments.paidAt);
    },
  };
}
