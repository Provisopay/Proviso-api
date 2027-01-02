import { realPorts } from "./adapters/index.ts";
import { buildApp } from "./app.ts";
import { loadConfig } from "./config.ts";
import { createDb } from "./db/client.ts";
import { drizzleRepos } from "./db/repos.ts";

const config = loadConfig();
if (config.DATABASE_URL === undefined) throw new Error("DATABASE_URL is required.");
const db = createDb(config.DATABASE_URL);
const app = buildApp({ config, ports: realPorts(config), repos: drizzleRepos(db) });
await app.listen({ port: config.PORT, host: "127.0.0.1" });
