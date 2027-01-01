import { buildApp } from "./app.ts";
import { loadConfig } from "./config.ts";

const config = loadConfig();
await buildApp().listen({ port: config.PORT, host: "127.0.0.1" });
