import { z } from "zod";
import { CONTRACT } from "../../http.ts";

// Zod request and response shapes for organizations. Tasks: A-05, A-10.

export const registerRequest = z.object({
  contractId: z.string().regex(CONTRACT, "a contract address"),
  /** Private. Never shown as verified: it has no on-chain proof. */
  name: z.string().trim().min(1).max(200),
});

export const orgResponse = z.object({
  contractId: z.string(),
  name: z.string(),
  token: z.string().nullable(),
  codeHash: z.string().nullable(),
  /** True while the indexer rebuilds this organization's data. */
  stale: z.boolean(),
  /** How the signed-in user relates to this organization. */
  access: z.enum(["member", "order_party", "auditor"]),
  roles: z.array(z.enum(["admin", "finance", "requester", "approver", "receiver"])),
});

export const budgetResponse = z.object({
  budgetId: z.number().int(),
  /** Null for order parties, who do not see budget names, and for names never stored. */
  name: z.string().nullable(),
  nameHash: z.string(),
  allocated: z.string(),
  available: z.string(),
  reserved: z.string(),
  spent: z.string(),
  active: z.boolean(),
});

export const budgetsResponse = z.object({ budgets: z.array(budgetResponse), stale: z.boolean() });

export const budgetNameRequest = z.object({ name: z.string().trim().min(1).max(200) });

export const budgetNameResponse = z.object({
  /** Pass to `create_budget`. The SDK recalculates it from name and salt first. */
  nameHash: z.string(),
  salt: z.string(),
  name: z.string(),
});
