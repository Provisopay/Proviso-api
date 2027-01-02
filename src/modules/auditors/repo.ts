import { and, eq } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import type { AuditorGrant, MemoryData, User } from "../../db/memory.ts";
import { auditorGrants, users } from "../../db/schema/index.ts";

// Database queries for auditor grants. Task: A-17.

export interface AuditorsRepo {
  list(contractId: string): Promise<(AuditorGrant & { address: string })[]>;
  upsert(grant: AuditorGrant): Promise<void>;
  remove(contractId: string, userId: string): Promise<boolean>;
  userByAddress(address: string): Promise<User | undefined>;
  createUser(user: User): Promise<User>;
}

export function memoryAuditorsRepo(data: MemoryData): AuditorsRepo {
  return {
    async list(contractId) {
      return data.auditorGrants
        .find((g) => g.contractId === contractId)
        .map((g) => ({ ...g, address: data.users.get(g.userId)?.address ?? "" }));
    },
    async upsert(grant) {
      data.auditorGrants.put(grant);
    },
    async remove(contractId, userId) {
      return data.auditorGrants.delete(`${contractId}:${userId}`);
    },
    async userByAddress(address) {
      return data.users.first((u) => u.address === address);
    },
    async createUser(user) {
      return data.users.insert(user);
    },
  };
}

export function drizzleAuditorsRepo(db: Db): AuditorsRepo {
  return {
    async list(contractId) {
      const rows = await db
        .select({ grant: auditorGrants, address: users.address })
        .from(auditorGrants)
        .innerJoin(users, eq(users.id, auditorGrants.userId))
        .where(eq(auditorGrants.contractId, contractId));
      return rows.map((r) => ({ ...r.grant, address: r.address }));
    },
    async upsert(grant) {
      await db
        .insert(auditorGrants)
        .values(grant)
        .onConflictDoUpdate({
          target: [auditorGrants.contractId, auditorGrants.userId],
          set: { expiresAt: grant.expiresAt, grantedBy: grant.grantedBy },
        });
    },
    async remove(contractId, userId) {
      const rows = await db
        .delete(auditorGrants)
        .where(and(eq(auditorGrants.contractId, contractId), eq(auditorGrants.userId, userId)))
        .returning();
      return rows.length > 0;
    },
    async userByAddress(address) {
      return (await db.select().from(users).where(eq(users.address, address)).limit(1))[0];
    },
    async createUser(user) {
      const [row] = await db.insert(users).values(user).returning();
      if (row === undefined) throw new Error("insert returned no row");
      return row;
    },
  };
}
