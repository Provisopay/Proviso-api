import { describe, expect, it } from "vitest";
import { SEED_CONTRACT } from "../src/db/seed.ts";
import { testApp } from "./helpers.ts";

describe("app", () => {
  it("answers health without a session", async () => {
    const { app } = testApp();
    const res = await app.inject({ method: "GET", url: "/v1/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok" });
  });

  it("refuses a change that does not come from the web app", async () => {
    const t = testApp();
    const res = await t.as("admin", {
      method: "POST",
      url: "/v1/auth/logout",
      headers: { origin: "https://evil.test" },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error).toBe("bad_origin");
    const none = await t.app.inject({ method: "POST", url: "/v1/auth/logout" });
    expect(none.statusCode).toBe(403);
  });

  it("every response carries a request id and logs only approved fields", async () => {
    const lines: Record<string, unknown>[] = [];
    const t = testApp();
    t.deps.log = { write: (l) => lines.push(l as unknown as Record<string, unknown>) };
    const app = (await import("../src/app.ts")).buildApp(t.deps);
    const res = await app.inject({
      method: "GET",
      url: `/v1/orgs/${SEED_CONTRACT}?token=secret-value-abcdefghijklmnopqrstuvwxyz1234`,
    });
    expect(res.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
    expect(lines).toHaveLength(1);
    const line = lines[0] as Record<string, unknown>;
    expect(Object.keys(line).sort()).toEqual([
      "durationMs",
      "level",
      "method",
      "path",
      "requestId",
      "status",
    ]);
    expect(JSON.stringify(line)).not.toContain("secret-value");
  });
});
