import { describe, expect, it } from "vitest";
import { openapiDocument } from "./openapi.ts";

// Task: A-13 (issue #18).

describe("openapi", () => {
  it("describes every route the app registers, with amounts as strings", () => {
    const doc = openapiDocument();
    const paths = Object.keys(doc.paths as Record<string, unknown>);
    for (const p of [
      "/auth/challenge",
      "/auth/token",
      "/orgs",
      "/orgs/{id}/budgets",
      "/orgs/{id}/drafts",
      "/orgs/{id}/orders/{po}/timeline",
      "/orgs/{id}/documents/{doc}/url",
      "/me/tasks",
      "/orgs/{id}/exports/payments.csv",
      "/orgs/{id}/auditors",
    ]) {
      expect(paths).toContain(p);
    }
    const text = JSON.stringify(doc);
    // Money and ids are strings; the only number-typed value is the literal version 1.
    for (const field of [
      "allocated",
      "available",
      "reserved",
      "spent",
      "total",
      "paid",
      "refunded",
      "amount",
      "quantity",
      "unitPrice",
      "accepted",
      "claimed",
      "poId",
    ]) {
      expect(text).not.toMatch(new RegExp(`"${field}":\\{"type":"(number|integer)"`));
      expect(text).toMatch(new RegExp(`"${field}":\\{"type":"string"`));
    }
    expect(text).toContain('"openapi":"3.1.0"');
  });
});
