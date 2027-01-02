import { and, eq, gt, or } from "drizzle-orm";
import type { AccessReader } from "../plugins/access.ts";
import type { Db } from "./client.ts";
import type { MemoryData } from "./memory.ts";
import { auditorGrants, orgMembers, purchaseOrders } from "./schema/index.ts";

// Task: A-04. What the access rules read, from memory or from the database.

export function memoryAccessReader(data: MemoryData): AccessReader {
  return {
    async memberRoles(contractId, address) {
      return data.orgMembers.get(`${contractId}:${address}`)?.roles ?? 0;
    },
    async orderPartyIds(contractId, address) {
      return data.purchaseOrders
        .find(
          (po) =>
            po.contractId === contractId &&
            (po.seller === address ||
              po.payout === address ||
              po.arbiter === address ||
              po.pendingArbiter === address),
        )
        .map((po) => po.poId);
    },
    async isAuditor(contractId, userId, now) {
      const grant = data.auditorGrants.get(`${contractId}:${userId}`);
      return grant !== undefined && grant.expiresAt.getTime() > now.getTime();
    },
  };
}

export function drizzleAccessReader(db: Db): AccessReader {
  return {
    async memberRoles(contractId, address) {
      const [row] = await db
        .select({ roles: orgMembers.roles })
        .from(orgMembers)
        .where(and(eq(orgMembers.contractId, contractId), eq(orgMembers.address, address)))
        .limit(1);
      return row?.roles ?? 0;
    },
    async orderPartyIds(contractId, address) {
      const rows = await db
        .select({ poId: purchaseOrders.poId })
        .from(purchaseOrders)
        .where(
          and(
            eq(purchaseOrders.contractId, contractId),
            or(
              eq(purchaseOrders.seller, address),
              eq(purchaseOrders.payout, address),
              eq(purchaseOrders.arbiter, address),
              eq(purchaseOrders.pendingArbiter, address),
            ),
          ),
        );
      return rows.map((r) => r.poId);
    },
    async isAuditor(contractId, userId, now) {
      const [row] = await db
        .select({ userId: auditorGrants.userId })
        .from(auditorGrants)
        .where(
          and(
            eq(auditorGrants.contractId, contractId),
            eq(auditorGrants.userId, userId),
            gt(auditorGrants.expiresAt, now),
          ),
        )
        .limit(1);
      return row !== undefined;
    },
  };
}
