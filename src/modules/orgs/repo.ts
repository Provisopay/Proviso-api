import { and, eq } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import type { Budget, BudgetName, MemoryData, Org, OrgProfile } from "../../db/memory.ts";
import { budgetNames, budgets, orgProfiles, orgs } from "../../db/schema/index.ts";

// Database queries for organizations. Tasks: A-05, A-10. Chain-derived rows are read
// only; the indexer writes them.

export interface OrgsRepo {
  profile(contractId: string): Promise<OrgProfile | undefined>;
  createProfile(profile: OrgProfile): Promise<void>;
  org(contractId: string): Promise<Org | undefined>;
  budgets(contractId: string): Promise<Budget[]>;
  budgetNames(contractId: string): Promise<BudgetName[]>;
  insertBudgetName(row: BudgetName): Promise<void>;
  /** Every organization the address is a member of, or that user has an auditor grant on. */
  orgsFor(address: string, userId: string, now: Date): Promise<string[]>;
}

export function memoryOrgsRepo(data: MemoryData): OrgsRepo {
  return {
    async profile(contractId) {
      return data.orgProfiles.get(contractId);
    },
    async createProfile(profile) {
      data.orgProfiles.insert(profile);
    },
    async org(contractId) {
      return data.orgs.get(contractId);
    },
    async budgets(contractId) {
      return data.budgets
        .find((b) => b.contractId === contractId)
        .sort((a, b) => a.budgetId - b.budgetId);
    },
    async budgetNames(contractId) {
      return data.budgetNames.find((n) => n.contractId === contractId);
    },
    async insertBudgetName(row) {
      data.budgetNames.insert(row);
    },
    async orgsFor(address, userId, now) {
      const ids = new Set<string>();
      for (const m of data.orgMembers.find((m) => m.address === address)) ids.add(m.contractId);
      for (const g of data.auditorGrants.find(
        (g) => g.userId === userId && g.expiresAt.getTime() > now.getTime(),
      )) {
        ids.add(g.contractId);
      }
      for (const po of data.purchaseOrders.find(
        (po) => po.seller === address || po.arbiter === address || po.payout === address,
      )) {
        ids.add(po.contractId);
      }
      return [...ids].sort();
    },
  };
}

export function drizzleOrgsRepo(db: Db): OrgsRepo {
  return {
    async profile(contractId) {
      return (
        await db.select().from(orgProfiles).where(eq(orgProfiles.contractId, contractId)).limit(1)
      )[0];
    },
    async createProfile(profile) {
      await db.insert(orgProfiles).values(profile);
    },
    async org(contractId) {
      return (await db.select().from(orgs).where(eq(orgs.contractId, contractId)).limit(1))[0];
    },
    async budgets(contractId) {
      return db
        .select()
        .from(budgets)
        .where(eq(budgets.contractId, contractId))
        .orderBy(budgets.budgetId);
    },
    async budgetNames(contractId) {
      return db.select().from(budgetNames).where(eq(budgetNames.contractId, contractId));
    },
    async insertBudgetName(row) {
      await db.insert(budgetNames).values(row);
    },
    async orgsFor(address, userId, now) {
      const { auditorGrants, orgMembers, purchaseOrders } = await import(
        "../../db/schema/index.ts"
      );
      const { gt, or } = await import("drizzle-orm");
      const ids = new Set<string>();
      for (const r of await db
        .select({ id: orgMembers.contractId })
        .from(orgMembers)
        .where(eq(orgMembers.address, address)))
        ids.add(r.id);
      for (const r of await db
        .select({ id: auditorGrants.contractId })
        .from(auditorGrants)
        .where(and(eq(auditorGrants.userId, userId), gt(auditorGrants.expiresAt, now)))) {
        ids.add(r.id);
      }
      for (const r of await db
        .select({ id: purchaseOrders.contractId })
        .from(purchaseOrders)
        .where(
          or(
            eq(purchaseOrders.seller, address),
            eq(purchaseOrders.arbiter, address),
            eq(purchaseOrders.payout, address),
          ),
        )) {
        ids.add(r.id);
      }
      return [...ids].sort();
    },
  };
}
