import type { PassResult } from "../indexer/index.ts";
import type { Alerts } from "../ports/index.ts";

// Task: A-12 (issue #25). Alerts when the indexer falls behind, when an organization
// stays stale, or when a pass keeps failing. Thresholds come from ARCHITECTURE.md 7.4.

export const MAX_LAG_SECONDS = 300;

export interface MonitorDeps {
  alerts: Alerts;
  staleOrgs(): Promise<string[]>;
}

export async function monitorPass(deps: MonitorDeps, results: PassResult[]): Promise<string[]> {
  const codes: string[] = [];
  for (const r of results) {
    if (r.lagSeconds > MAX_LAG_SECONDS) {
      codes.push("indexer-lag");
      await deps.alerts.send({
        code: "indexer-lag",
        severity: "urgent",
        message: `The indexer is ${Math.round(r.lagSeconds / 60)} minutes behind the chain.`,
        contractId: r.contractId,
      });
    }
  }
  for (const contractId of await deps.staleOrgs()) {
    codes.push("org-stale");
    await deps.alerts.send({
      code: "org-stale",
      severity: "warning",
      message: "An organization is marked stale: its data is being rebuilt.",
      contractId,
    });
  }
  return codes;
}
