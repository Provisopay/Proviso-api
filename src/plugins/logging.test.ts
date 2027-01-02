import { describe, expect, it } from "vitest";
import { filterLog, pathOnly, scrub } from "./logging.ts";

describe("logging filter (A-01, issue #20)", () => {
  it("keeps only approved fields", () => {
    const line = filterLog({
      level: "info",
      requestId: "r1",
      method: "GET",
      path: "/v1/orgs",
      status: 200,
      durationMs: 3,
      cookie: "proviso_session=abc",
      authorization: "Bearer x",
      email: "someone@example.test",
      body: { title: "Lab stools" },
      headers: { cookie: "x" },
      url: "/v1/docs?sig=abc",
    });
    expect(line).toEqual({
      level: "info",
      requestId: "r1",
      method: "GET",
      path: "/v1/orgs",
      status: 200,
      durationMs: 3,
    });
  });

  it("scrubs emails and long secrets from text, and never logs objects", () => {
    expect(scrub("contact someone@example.test now")).toBe("contact [email] now");
    expect(scrub("token=AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-")).toBe("token=[redacted]");
    expect(scrub({ any: "thing" })).toBe("[object]");
    expect(scrub(12)).toBe(12);
  });

  it("drops the query string from paths", () => {
    expect(pathOnly("/v1/orgs/X/documents/Y/url?expires=5&sig=abc")).toBe(
      "/v1/orgs/X/documents/Y/url",
    );
    expect(pathOnly("/v1/health")).toBe("/v1/health");
  });
});
