import type { OrgsRepo } from "../modules/orgs/repo.ts";
import { type Alerts, type ChainReader, ChainUnavailableError } from "../ports/index.ts";

// Task: A-12 (issue #17). Hourly comparison with the contract. Every budget's four
// balances, the custody equation and the token balance are read from the contract and
// compared with the indexed rows. Any difference is an alert; the job never writes.

export interface CompareDeps {
  orgs: OrgsRepo;
  chain: ChainReader;
  alerts: Alerts;
}

export interface Mismatch {
  what: string;
  expected: string;
  actual: string;
}

export async function compareBalances(deps: CompareDeps, contractId: string): Promise<Mismatch[]> {
  const mismatches: Mismatch[] = [];
  let indexed: Awaited<ReturnType<OrgsRepo["budgets"]>>;
  try {
    indexed = await deps.orgs.budgets(contractId);
    const count = await deps.chain.budgetCount(contractId);
    if (count !== indexed.length)
      mismatches.push({
        what: "budget count",
        expected: String(count),
        actual: String(indexed.length),
      });
    let sumAvailable = 0n;
    let sumReserved = 0n;
    for (const row of indexed) {
      const onChain = await deps.chain.budget(contractId, row.budgetId);
      if (onChain === null) {
        mismatches.push({
          what: `budget ${row.budgetId}`,
          expected: "exists",
          actual: "missing on-chain",
        });
        continue;
      }
      sumAvailable += onChain.available;
      sumReserved += onChain.reserved;
      for (const field of ["allocated", "available", "reserved", "spent"] as const) {
        if (onChain[field] !== row[field])
          mismatches.push({
            what: `budget ${row.budgetId} ${field}`,
            expected: onChain[field].toString(),
            actual: row[field].toString(),
          });
      }
      if (onChain.active !== row.active)
        mismatches.push({
          what: `budget ${row.budgetId} active`,
          expected: String(onChain.active),
          actual: String(row.active),
        });
      if (onChain.allocated !== onChain.available + onChain.reserved + onChain.spent) {
        mismatches.push({
          what: `budget ${row.budgetId} equation`,
          expected: "allocated = available + reserved + spent",
          actual: "does not hold on-chain",
        });
      }
    }
    const treasury = await deps.chain.treasury(contractId);
    if (treasury.custody !== treasury.unallocated + sumAvailable + sumReserved) {
      mismatches.push({
        what: "custody equation",
        expected: (treasury.unallocated + sumAvailable + sumReserved).toString(),
        actual: treasury.custody.toString(),
      });
    }
    const balance = await deps.chain.tokenBalance(contractId);
    if (balance < treasury.custody)
      mismatches.push({
        what: "token balance",
        expected: `>= ${treasury.custody}`,
        actual: balance.toString(),
      });
  } catch (error) {
    if (error instanceof ChainUnavailableError) {
      await deps.alerts.send({
        code: "compare-skipped",
        severity: "warning",
        message: "The hourly balance comparison could not read the contract.",
        contractId,
      });
      return [];
    }
    throw error;
  }
  if (mismatches.length > 0) {
    await deps.alerts.send({
      code: "balance-mismatch",
      severity: "urgent",
      message: `Indexed balances differ from the contract in ${mismatches.length} place(s): ${mismatches.map((m) => m.what).join("; ")}.`,
      contractId,
    });
  }
  return mismatches;
}
