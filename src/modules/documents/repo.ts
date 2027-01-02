import { and, eq } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import type { AuditEntry, Document, MemoryData } from "../../db/memory.ts";
import { auditLog, documents } from "../../db/schema/index.ts";

// Database queries for documents. Task: A-07.

export interface DocumentsRepo {
  insert(doc: Document): Promise<void>;
  byId(contractId: string, id: string): Promise<Document | undefined>;
  forOrder(contractId: string, poId: bigint): Promise<Document[]>;
  /** Attaches uploaded documents to the order that now carries their hashes. */
  attach(contractId: string, poId: bigint, sha256s: string[]): Promise<void>;
  audit(entry: AuditEntry): Promise<void>;
}

export function memoryDocumentsRepo(data: MemoryData): DocumentsRepo {
  return {
    async insert(doc) {
      data.documents.insert(doc);
    },
    async byId(contractId, id) {
      const d = data.documents.get(id);
      return d?.contractId === contractId ? d : undefined;
    },
    async forOrder(contractId, poId) {
      return data.documents.find((d) => d.contractId === contractId && d.poId === poId);
    },
    async attach(contractId, poId, sha256s) {
      for (const d of data.documents.find(
        (d) => d.contractId === contractId && d.poId === null && sha256s.includes(d.sha256),
      )) {
        data.documents.put({ ...d, poId });
      }
    },
    async audit(entry) {
      data.auditLog.insert(entry);
    },
  };
}

export function drizzleDocumentsRepo(db: Db): DocumentsRepo {
  return {
    async insert(doc) {
      await db.insert(documents).values(doc);
    },
    async byId(contractId, id) {
      return (
        await db
          .select()
          .from(documents)
          .where(and(eq(documents.contractId, contractId), eq(documents.id, id)))
          .limit(1)
      )[0];
    },
    async forOrder(contractId, poId) {
      return db
        .select()
        .from(documents)
        .where(and(eq(documents.contractId, contractId), eq(documents.poId, poId)));
    },
    async attach(contractId, poId, sha256s) {
      if (sha256s.length === 0) return;
      const { inArray, isNull } = await import("drizzle-orm");
      await db
        .update(documents)
        .set({ poId })
        .where(
          and(
            eq(documents.contractId, contractId),
            isNull(documents.poId),
            inArray(documents.sha256, sha256s),
          ),
        );
    },
    async audit(entry) {
      await db.insert(auditLog).values(entry);
    },
  };
}
