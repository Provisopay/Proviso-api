import Fastify, { type FastifyInstance } from "fastify";
import type { Config } from "./config.ts";
import { memoryAccessReader } from "./db/access-reader.ts";
import { MemoryData } from "./db/memory.ts";
import { followContract } from "./indexer/index.ts";
import { type IndexerStore, memoryIndexerStore } from "./indexer/store.ts";
import { type AuditorsRepo, memoryAuditorsRepo } from "./modules/auditors/repo.ts";
import { auditorsRoutes } from "./modules/auditors/routes.ts";
import { type AuthRepo, memoryAuthRepo } from "./modules/auth/repo.ts";
import { authRoutes } from "./modules/auth/routes.ts";
import { type DocumentsRepo, memoryDocumentsRepo } from "./modules/documents/repo.ts";
import { documentsRoutes } from "./modules/documents/routes.ts";
import { type DraftsRepo, memoryDraftsRepo } from "./modules/drafts/repo.ts";
import { draftsRoutes } from "./modules/drafts/routes.ts";
import { exportsRoutes } from "./modules/exports/routes.ts";
import { memoryOrdersRepo, type OrdersRepo } from "./modules/orders/repo.ts";
import { ordersRoutes } from "./modules/orders/routes.ts";
import { memoryOrgsRepo, type OrgsRepo } from "./modules/orgs/repo.ts";
import { orgsRoutes } from "./modules/orgs/routes.ts";
import { tasksRoutes } from "./modules/tasks/routes.ts";
import type { AccessOptions, AccessReader } from "./plugins/access.ts";
import { consoleSink, type LogSink, registerLogging } from "./plugins/logging.ts";
import { registerSession } from "./plugins/session.ts";
import { fakePorts } from "./ports/fakes.ts";
import type { Ports } from "./ports/index.ts";

// Task: A-01 (issue #1). The app takes everything replaceable as input: the ports, the
// repositories and the config. server.ts builds the real ones; tests build fakes.

export interface Repos {
  auth: AuthRepo;
  access: AccessReader;
  orgs: OrgsRepo;
  drafts: DraftsRepo;
  documents: DocumentsRepo;
  orders: OrdersRepo;
  auditors: AuditorsRepo;
  indexer: IndexerStore;
}

export interface AppDeps {
  config: Config;
  ports: Ports;
  repos: Repos;
  log?: LogSink;
}

export function memoryRepos(data: MemoryData): Repos {
  return {
    auth: memoryAuthRepo(data),
    access: memoryAccessReader(data),
    orgs: memoryOrgsRepo(data),
    drafts: memoryDraftsRepo(data),
    documents: memoryDocumentsRepo(data),
    orders: memoryOrdersRepo(data),
    auditors: memoryAuditorsRepo(data),
    indexer: memoryIndexerStore(data),
  };
}

/** Deps for tests and for a mock server: in-memory data and fake ports. */
export function memoryDeps(
  config: Config,
  data = new MemoryData(),
  ports: Ports = fakePorts(),
): AppDeps {
  return { config, ports, repos: memoryRepos(data), log: { write: () => undefined } };
}

export function buildApp(deps: AppDeps): FastifyInstance {
  const { config, ports, repos } = deps;
  // Fastify's own logger stays off: the logging plugin writes only approved fields.
  const app = Fastify({ logger: false, bodyLimit: config.MAX_UPLOAD_BYTES + 64 * 1024 });

  registerLogging(app, { sink: deps.log ?? consoleSink });
  registerSession(app, { sessions: repos.auth, clock: ports.clock, webOrigin: config.WEB_ORIGIN });

  const access: AccessOptions = {
    reader: repos.access,
    chain: ports.chain,
    now: () => ports.clock.now(),
  };
  const stale = async (contractId: string) => (await repos.orgs.org(contractId))?.stale ?? true;

  app.register(
    async (v1) => {
      v1.get("/health", async () => ({ status: "ok" }));
      v1.register(authRoutes, {
        challenge: {
          repo: repos.auth,
          clock: ports.clock,
          wallet: ports.wallet,
          homeDomain: config.HOME_DOMAIN,
          network: config.STELLAR_NETWORK,
        },
        session: {
          repo: repos.auth,
          clock: ports.clock,
          ttlSecs: config.SESSION_TTL_SECS,
          secure: config.NODE_ENV === "production",
        },
      });
      v1.register(orgsRoutes, {
        repo: repos.orgs,
        access,
        register: {
          repo: repos.orgs,
          chain: ports.chain,
          knownCodeHashes: config.KNOWN_CODE_HASHES,
          follow: (contractId, token, codeHash) =>
            followContract(repos.indexer, contractId, token, codeHash),
          now: () => ports.clock.now(),
        },
      });
      v1.register(draftsRoutes, { repo: repos.drafts, access });
      v1.register(ordersRoutes, {
        repo: repos.orders,
        stale,
        access,
        network: config.STELLAR_NETWORK,
      });
      v1.register(documentsRoutes, {
        repo: repos.documents,
        files: ports.files,
        scanner: ports.scanner,
        access,
        maxBytes: config.MAX_UPLOAD_BYTES,
      });
      v1.register(tasksRoutes, {
        orders: repos.orders,
        orgs: repos.orgs,
        memberRoles: (c, a) => repos.access.memberRoles(c, a),
        now: () => ports.clock.now(),
      });
      v1.register(exportsRoutes, { orders: repos.orders, orgs: repos.orgs, access });
      v1.register(auditorsRoutes, { repo: repos.auditors, access });
    },
    { prefix: "/v1" },
  );

  return app;
}
