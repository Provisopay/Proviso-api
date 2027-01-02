import type { IndexedEvent } from "./reader.ts";
import { asBigInt, asBool, asNumber, asText } from "./reader.ts";
import type { IndexerWrites } from "./store.ts";

// LOCKED. Task: A-08 (issue #10). Members and budgets from events. Money events carry
// the budget's balances (D-024), so a row is replaced, never adjusted.

export async function applyBudgetEvent(
  tx: IndexerWrites,
  contractId: string,
  event: IndexedEvent,
): Promise<boolean> {
  const f = event.fields;
  switch (event.name) {
    case "member_set":
      await tx.putMember({
        contractId,
        address: asText(f.member, "member"),
        roles: asNumber(f.roles, "roles"),
      });
      return true;
    case "budget_created":
      await tx.putBudget({
        contractId,
        budgetId: asNumber(f.budgetId, "budgetId"),
        nameHash: asText(f.nameHash, "nameHash"),
        allocated: 0n,
        available: 0n,
        reserved: 0n,
        spent: 0n,
        active: true,
      });
      return true;
    case "budget_changed": {
      const budgetId = asNumber(f.budgetId, "budgetId");
      const current = await tx.getBudget(contractId, budgetId);
      if (current === undefined)
        throw new Error(`budget ${budgetId} changed before it was created`);
      await tx.putBudget({
        ...current,
        allocated: asBigInt(f.allocated, "allocated"),
        available: asBigInt(f.available, "available"),
        reserved: asBigInt(f.reserved, "reserved"),
        spent: asBigInt(f.spent, "spent"),
        active: asBool(f.active, "active"),
      });
      return true;
    }
    // Treasury-level events have no table; the hourly comparison reads the contract.
    case "org_initialized":
    case "config_set":
    case "frozen_set":
    case "deposited":
    case "withdrawal_requested":
    case "withdrawn":
    case "reconciled":
      return true;
    default:
      return false;
  }
}

/** Budget balances carried by an order event. Applied on top of the current row. */
export async function updateBudgetBalances(
  tx: IndexerWrites,
  contractId: string,
  budgetId: number,
  changes: Partial<{ available: bigint; reserved: bigint; spent: bigint }>,
): Promise<void> {
  const current = await tx.getBudget(contractId, budgetId);
  if (current === undefined) throw new Error(`budget ${budgetId} is unknown`);
  await tx.putBudget({ ...current, ...changes });
}
