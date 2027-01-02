import type { Access } from "../../plugins/access.ts";
import type { OrdersRepo } from "../orders/repo.ts";
import type { OrgsRepo } from "../orgs/repo.ts";
import { csvFile } from "./csv.ts";
import { isoDate } from "./formatter.ts";

// Task: A-16 (issue #22). CSV of payments and of budgets (VIS-4). Totals are the
// indexed copies of on-chain amounts; the hourly comparison keeps them honest.

export async function paymentsCsv(orders: OrdersRepo, contractId: string): Promise<string> {
  const rows = await orders.paymentsFor(contractId);
  return csvFile(
    ["paid_at", "po_id", "delivery", "to", "amount", "tx_hash"],
    rows.map((p) => [isoDate(p.paidAt), p.poId, p.deliveryNumber, p.to, p.amount, p.txHash]),
  );
}

export async function budgetsCsv(
  orgs: OrgsRepo,
  contractId: string,
  access: Exclude<Access, "none">,
): Promise<string> {
  const rows = await orgs.budgets(contractId);
  const names = new Map<string, string>();
  if (access !== "order_party")
    for (const n of await orgs.budgetNames(contractId)) names.set(n.nameHash, n.name);
  return csvFile(
    ["budget_id", "name", "allocated", "available", "reserved", "spent", "active"],
    rows.map((b) => [
      b.budgetId,
      names.get(b.nameHash) ?? "",
      b.allocated,
      b.available,
      b.reserved,
      b.spent,
      b.active,
    ]),
  );
}
