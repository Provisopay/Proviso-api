// LOCKED. Tasks: A-08, A-09. The only code that writes chain-derived tables.
// Save events, rows and position in one database transaction (FLOW.md section 10).

import type { Alerts, ChainReader } from "../ports/index.ts";
import { applyBudgetEvent } from "./budgets.ts";
import { applyOrderEvent } from "./orders.ts";
import { CursorTooOldError, type EventSource, type IndexedEvent } from "./reader.ts";
import { rebuildOrg } from "./rebuild.ts";
import type { IndexerStore } from "./store.ts";

export interface IndexerDeps {
  store: IndexerStore;
  source: EventSource;
  chain: ChainReader;
  alerts: Alerts;
  now(): Date;
  /** Events per read. */
  batch?: number;
}

export interface PassResult {
  contractId: string;
  applied: number;
  skipped: number;
  /** Seconds between the newest ledger and the saved position. */
  lagSeconds: number;
  rebuilt: boolean;
  error?: string;
}

/** Starts following a contract. Called by `POST /orgs` after its checks. */
export async function followContract(
  store: IndexerStore,
  contractId: string,
  token: string,
  codeHash: string,
  createdLedger = 0,
): Promise<void> {
  await store.transaction(async (tx) => {
    await tx.putOrg({ contractId, token, codeHash, createdLedger, stale: false });
  });
}

async function applyEvent(
  tx: Parameters<Parameters<IndexerStore["transaction"]>[0]>[0],
  contractId: string,
  event: IndexedEvent,
  chain: ChainReader,
): Promise<void> {
  await tx.insertEvent({
    eventId: event.eventId,
    contractId,
    ledger: event.ledger,
    txHash: event.txHash,
    name: event.name,
    // The ledger close time rides along so a rebuild can date payments and approvals.
    payload: jsonSafe({ ...event.fields, at: event.at }),
  });
  const handled =
    (await applyBudgetEvent(tx, contractId, event)) ||
    (await applyOrderEvent(tx, contractId, event, { chain }));
  if (!handled) throw new Error(`unknown event ${event.name}`);
}

/** One pass over one contract: read a page, apply each new event in its own transaction. */
export async function indexOnce(deps: IndexerDeps, contractId: string): Promise<PassResult> {
  const result: PassResult = { contractId, applied: 0, skipped: 0, lagSeconds: 0, rebuilt: false };
  const cursor = await deps.store.cursor(contractId);
  let page: Awaited<ReturnType<EventSource["read"]>>;
  try {
    page = await deps.source.read(contractId, cursor?.cursor ?? null, deps.batch ?? 200);
  } catch (error) {
    if (error instanceof CursorTooOldError) {
      await deps.alerts.send({
        code: "indexer-behind",
        severity: "urgent",
        message:
          "The indexer fell outside the event window. Rebuilding from the contract; events in the gap are not stored and must come from an archive provider.",
        contractId,
      });
      try {
        const rebuilt = await rebuildOrg({ store: deps.store, chain: deps.chain }, contractId);
        if (rebuilt.missingHistory.length > 0) {
          await deps.alerts.send({
            code: "payment-history-missing",
            severity: "urgent",
            message: `Payment events are missing for ${rebuilt.missingHistory.length} order(s). Totals are from the contract; fetch the history from an archive provider.`,
            contractId,
          });
        }
      } catch (rebuildError) {
        // The old rows stay and the organization stays stale. The next pass tries again.
        return {
          ...result,
          error: rebuildError instanceof Error ? rebuildError.message : String(rebuildError),
        };
      }
      const latest = await deps.source.latest(contractId);
      await deps.store.transaction(async (tx) => {
        await tx.setCursor({ stream: contractId, cursor: latest.cursor, ledger: latest.ledger });
      });
      return { ...result, rebuilt: true };
    }
    throw error;
  }
  for (const event of page.events) {
    if (await deps.store.hasEvent(event.eventId)) {
      result.skipped += 1;
      continue;
    }
    try {
      await deps.store.transaction(async (tx) => {
        await applyEvent(tx, contractId, event, deps.chain);
        await tx.setCursor({ stream: contractId, cursor: event.eventId, ledger: event.ledger });
      });
      result.applied += 1;
    } catch (error) {
      // Nothing of this event was saved. Stop here; the next pass retries it.
      result.error = error instanceof Error ? error.message : String(error);
      await deps.alerts.send({
        code: "indexer-event-failed",
        severity: "urgent",
        message: `An event could not be applied and will be retried: ${event.name}.`,
        contractId,
      });
      break;
    }
  }
  const saved = await deps.store.cursor(contractId);
  const lastAt =
    page.events.length > 0 && result.error === undefined
      ? (page.events.at(-1)?.at ?? page.latestLedgerAt)
      : page.latestLedgerAt;
  result.lagSeconds =
    saved === undefined
      ? 0
      : Math.max(
          0,
          Math.round(
            (page.latestLedgerAt.getTime() -
              (result.error === undefined && page.events.length === 0
                ? page.latestLedgerAt
                : lastAt
              ).getTime()) /
              1000,
          ),
        );
  if (result.error !== undefined)
    result.lagSeconds = Math.max(
      result.lagSeconds,
      Math.round(
        (page.latestLedgerAt.getTime() - (page.events[0]?.at ?? page.latestLedgerAt).getTime()) /
          1000,
      ),
    );
  return result;
}

/** One pass over every followed contract. */
export async function indexAll(deps: IndexerDeps): Promise<PassResult[]> {
  const results: PassResult[] = [];
  for (const org of await deps.store.followed())
    results.push(await indexOnce(deps, org.contractId));
  return results;
}

export function jsonSafe(value: unknown): unknown {
  if (typeof value === "bigint") return value.toString();
  if (Array.isArray(value)) return value.map(jsonSafe);
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, jsonSafe(v)]));
  }
  return value;
}
