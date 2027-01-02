import { and, eq } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import type { Document, MemoryData, PoDraft } from "../../db/memory.ts";
import { documents, poDrafts } from "../../db/schema/index.ts";

// Database queries for drafts. Task: A-06.

export interface DraftsRepo {
  insert(draft: PoDraft): Promise<void>;
  byHash(contractId: string, metadataHash: string): Promise<PoDraft | undefined>;
  byId(contractId: string, id: string): Promise<PoDraft | undefined>;
  /** Documents of this organization with these hashes, not yet attached to an order. */
  documentsByHash(contractId: string, sha256s: string[]): Promise<Document[]>;
}

export function memoryDraftsRepo(data: MemoryData): DraftsRepo {
  return {
    async insert(draft) {
      if (
        data.poDrafts.first(
          (d) => d.contractId === draft.contractId && d.metadataHash === draft.metadataHash,
        )
      ) {
        throw new Error("duplicate draft hash");
      }
      data.poDrafts.insert(draft);
    },
    async byHash(contractId, metadataHash) {
      return data.poDrafts.first(
        (d) => d.contractId === contractId && d.metadataHash === metadataHash,
      );
    },
    async byId(contractId, id) {
      const d = data.poDrafts.get(id);
      return d?.contractId === contractId ? d : undefined;
    },
    async documentsByHash(contractId, sha256s) {
      return data.documents.find(
        (d) => d.contractId === contractId && d.poId === null && sha256s.includes(d.sha256),
      );
    },
  };
}

export function drizzleDraftsRepo(db: Db): DraftsRepo {
  return {
    async insert(draft) {
      await db.insert(poDrafts).values(draft);
    },
    async byHash(contractId, metadataHash) {
      return (
        await db
          .select()
          .from(poDrafts)
          .where(and(eq(poDrafts.contractId, contractId), eq(poDrafts.metadataHash, metadataHash)))
          .limit(1)
      )[0];
    },
    async byId(contractId, id) {
      return (
        await db
          .select()
          .from(poDrafts)
          .where(and(eq(poDrafts.contractId, contractId), eq(poDrafts.id, id)))
          .limit(1)
      )[0];
    },
    async documentsByHash(contractId, sha256s) {
      if (sha256s.length === 0) return [];
      const { inArray, isNull } = await import("drizzle-orm");
      return db
        .select()
        .from(documents)
        .where(
          and(
            eq(documents.contractId, contractId),
            isNull(documents.poId),
            inArray(documents.sha256, sha256s),
          ),
        );
    },
  };
}
