// Tasks: A-08, A-12, A-15. Starts the indexer loop and the scheduled jobs on pg-boss.
// The worker never moves money and never writes chain tables outside the indexer.

import { PgBoss } from "pg-boss";
import { realPorts } from "./adapters/index.ts";
import { loadConfig } from "./config.ts";
import { createDb } from "./db/client.ts";
import { drizzleRepos } from "./db/repos.ts";
import { indexAll } from "./indexer/index.ts";
import { compareBalances } from "./jobs/compare-balances.ts";
import { monitorPass } from "./jobs/monitoring.ts";
import { deadlineNotices, sendNotices } from "./jobs/notifications.ts";

const config = loadConfig();
if (config.DATABASE_URL === undefined) throw new Error("DATABASE_URL is required.");
const db = createDb(config.DATABASE_URL);
const repos = drizzleRepos(db);
const ports = realPorts(config);
const { unavailableSource } = await import("./adapters/events.ts");

const boss = new PgBoss(config.DATABASE_URL);
await boss.start();

const INDEX = "indexer.pass";
const COMPARE = "balances.compare";
const DEADLINES = "notifications.deadlines";

await boss.createQueue(INDEX);
await boss.createQueue(COMPARE);
await boss.createQueue(DEADLINES);

await boss.work(INDEX, async () => {
  const results = await indexAll({
    store: repos.indexer,
    source: unavailableSource,
    chain: ports.chain,
    alerts: ports.alerts,
    now: () => ports.clock.now(),
  });
  await monitorPass(
    {
      alerts: ports.alerts,
      staleOrgs: async () =>
        (await repos.indexer.followed()).filter((o) => o.stale).map((o) => o.contractId),
    },
    results,
  );
});

await boss.work(COMPARE, async () => {
  for (const org of await repos.indexer.followed())
    await compareBalances(
      { orgs: repos.orgs, chain: ports.chain, alerts: ports.alerts },
      org.contractId,
    );
});

await boss.work(DEADLINES, async () => {
  const orgs = await repos.indexer.followed();
  const orders = await repos.orders.ordersFor(orgs.map((o) => o.contractId));
  const notices = await deadlineNotices(
    {
      mailer: ports.mailer,
      appUrl: config.WEB_ORIGIN,
      emailFor: async (address) => (await repos.auth.findUserByAddress(address))?.email ?? null,
      membersWithRole: async () => [],
      order: async (contractId, poId) => (await repos.orders.bundle(contractId, poId))?.order,
    },
    orders,
    ports.clock.now(),
  );
  await sendNotices(ports.mailer, notices);
});

// pg-boss schedules run at minute granularity. The indexer pass is queued every minute
// as a singleton, and a job that finds more than a batch keeps going until it is caught
// up; the RPC event window is days, so a minute of lag is harmless. Hourly the balances
// are compared; daily the deadline reminders go out.
await boss.schedule(INDEX, "* * * * *", null, { singletonKey: INDEX });
await boss.schedule(COMPARE, "0 * * * *");
await boss.schedule(DEADLINES, "0 8 * * *");
console.log("worker started");
