import type { Repos } from "../app.ts";
import { drizzleIndexerStore } from "../indexer/store.ts";
import { drizzleAuditorsRepo } from "../modules/auditors/repo.ts";
import { drizzleAuthRepo } from "../modules/auth/repo.ts";
import { drizzleDocumentsRepo } from "../modules/documents/repo.ts";
import { drizzleDraftsRepo } from "../modules/drafts/repo.ts";
import { drizzleOrdersRepo } from "../modules/orders/repo.ts";
import { drizzleOrgsRepo } from "../modules/orgs/repo.ts";
import { drizzleAccessReader } from "./access-reader.ts";
import type { Db } from "./client.ts";

// Task: A-01. Every repository on a real database.

export function drizzleRepos(db: Db): Repos {
  return {
    auth: drizzleAuthRepo(db),
    access: drizzleAccessReader(db),
    orgs: drizzleOrgsRepo(db),
    drafts: drizzleDraftsRepo(db),
    documents: drizzleDocumentsRepo(db),
    orders: drizzleOrdersRepo(db),
    auditors: drizzleAuditorsRepo(db),
    indexer: drizzleIndexerStore(db),
  };
}
