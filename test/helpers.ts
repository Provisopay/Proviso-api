import type { FastifyInstance, InjectOptions, LightMyRequestResponse } from "fastify";
import { type AppDeps, buildApp, memoryDeps } from "../src/app.ts";
import { type Config, loadConfig } from "../src/config.ts";
import { MemoryData } from "../src/db/memory.ts";
import { SEED_ADDRESSES, SEED_USER_IDS, type SeedPerson, seedMemory } from "../src/db/seed.ts";
import { COOKIE_NAME, hashToken } from "../src/plugins/session.ts";
import { fakePorts } from "../src/ports/fakes.ts";

// Test helpers: an app on seeded memory data with fake ports, and a way to act as any
// seeded person without going through sign-in.

export const WEB_ORIGIN = "http://localhost:3000";

export function testConfig(overrides: Partial<NodeJS.ProcessEnv> = {}): Config {
  return loadConfig({
    NODE_ENV: "test",
    WEB_ORIGIN,
    HOME_DOMAIN: "app.test",
    KNOWN_CODE_HASHES: "c6a6788a7ca9d9615c869967638b83dfe485291a84d23cdb61fa0370265d8634",
    ...overrides,
  });
}

export interface TestApp {
  app: FastifyInstance;
  data: MemoryData;
  ports: ReturnType<typeof fakePorts>;
  deps: AppDeps;
  /** A request as the named person, with the app's origin on changing requests. */
  as(person: SeedPerson | null, options: InjectOptions): Promise<LightMyRequestResponse>;
}

export function testApp(
  options: { seed?: boolean; env?: Partial<NodeJS.ProcessEnv> } = {},
): TestApp {
  const data = options.seed === false ? new MemoryData() : seedMemory();
  const ports = fakePorts();
  const deps = memoryDeps(testConfig(options.env), data, ports);
  const app = buildApp(deps);
  const tokens = new Map<SeedPerson, string>();
  for (const person of Object.keys(SEED_ADDRESSES) as SeedPerson[]) {
    const token = `test-token-${person}-${"x".repeat(24)}`;
    tokens.set(person, token);
    if (data.users.has(SEED_USER_IDS[person])) {
      data.sessions.put({
        tokenHash: hashToken(token),
        userId: SEED_USER_IDS[person],
        expiresAt: new Date("2028-01-01T00:00:00Z"),
      });
    }
  }
  return {
    app,
    data,
    ports,
    deps,
    as(person, inject) {
      const headers: Record<string, string> = {
        ...((inject.headers as Record<string, string>) ?? {}),
      };
      const method = (inject.method ?? "GET").toString().toUpperCase();
      if (method !== "GET" && method !== "HEAD" && headers.origin === undefined)
        headers.origin = WEB_ORIGIN;
      if (person !== null) headers.cookie = `${COOKIE_NAME}=${tokens.get(person)}`;
      return app.inject({ ...inject, headers });
    },
  };
}
