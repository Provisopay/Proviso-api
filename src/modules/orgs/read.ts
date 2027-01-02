import type { z } from "zod";
import { budgetNameHash, newSalt } from "../../hash/metadata.ts";
import { notFound, text } from "../../http.ts";
import { type Access, hasRole, type Role, type Who } from "../../plugins/access.ts";
import type { OrgsRepo } from "./repo.ts";
import type { budgetNameResponse, budgetResponse, orgResponse } from "./schema.ts";

// Tasks: A-05, A-10 (issue #13). Read views of an organization for someone who is
// allowed to see it. Names come from private tables (D-022); members and auditors see
// them, order parties do not.

export type OrgView = z.infer<typeof orgResponse>;
export type BudgetView = z.infer<typeof budgetResponse>;

export async function orgView(
  repo: OrgsRepo,
  contractId: string,
  access: Exclude<Access, "none">,
  roles: Role[],
): Promise<OrgView> {
  const profile = await repo.profile(contractId);
  if (profile === undefined) throw notFound();
  const org = await repo.org(contractId);
  return {
    contractId,
    name: profile.name,
    token: org?.token ?? null,
    codeHash: org?.codeHash ?? null,
    stale: org?.stale ?? true,
    access,
    roles,
  };
}

export async function budgetViews(
  repo: OrgsRepo,
  contractId: string,
  access: Exclude<Access, "none">,
): Promise<{ budgets: BudgetView[]; stale: boolean }> {
  const org = await repo.org(contractId);
  const rows = await repo.budgets(contractId);
  const names = new Map<string, string>();
  if (access !== "order_party") {
    for (const n of await repo.budgetNames(contractId)) names.set(n.nameHash, n.name);
  }
  return {
    stale: org?.stale ?? true,
    budgets: rows.map((b) => ({
      budgetId: b.budgetId,
      name: names.get(b.nameHash) ?? null,
      nameHash: b.nameHash,
      allocated: text(b.allocated),
      available: text(b.available),
      reserved: text(b.reserved),
      spent: text(b.spent),
      active: b.active,
    })),
  };
}

/** Finance or Admin stores a name and gets the hash to put on-chain. */
export function canNameBudgets(roleBits: number): boolean {
  return hasRole(roleBits, "finance") || hasRole(roleBits, "admin");
}

export async function storeBudgetName(
  repo: OrgsRepo,
  contractId: string,
  name: string,
  who: Who & { userId: string },
  now: Date,
): Promise<z.infer<typeof budgetNameResponse>> {
  const salt = newSalt();
  const nameHash = budgetNameHash({ version: 1, salt, name });
  await repo.insertBudgetName({
    contractId,
    nameHash,
    name,
    salt,
    createdBy: who.userId,
    createdAt: now,
  });
  return { nameHash, salt, name };
}
