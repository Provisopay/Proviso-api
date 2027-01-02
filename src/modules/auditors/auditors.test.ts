import { describe, expect, it } from "vitest";
import { testApp } from "../../../test/helpers.ts";
import { SEED_ADDRESSES, SEED_CONTRACT } from "../../db/seed.ts";

// Task: A-17 (issue #23).

const URL = `/v1/orgs/${SEED_CONTRACT}/auditors`;
const NEW = "GDZJ3BVPXCLY7WFNPTE5E4Y6XRJQOGIGVKQSP3C6KHOSBFTKYX37B3NS";

function withAdminOnChain(t: ReturnType<typeof testApp>) {
  t.ports.chain.addContract(SEED_CONTRACT).members.set(SEED_ADDRESSES.admin, 1);
}

describe("auditor grants", () => {
  it("an Admin, checked on-chain, grants read access to an outside wallet until a date", async () => {
    const t = testApp();
    withAdminOnChain(t);
    const res = await t.as("admin", {
      method: "POST",
      url: URL,
      payload: { address: NEW, days: 30 },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().address).toBe(NEW);
    expect(new Date(res.json().expiresAt).getTime() - t.ports.clock.now().getTime()).toBe(
      30 * 86_400_000,
    );
    const user = t.data.users.first((u) => u.address === NEW);
    expect(user).toBeDefined();
    expect(t.data.auditorGrants.get(`${SEED_CONTRACT}:${user?.id}`)).toBeDefined();
    const list = await t.as("admin", { method: "GET", url: URL });
    expect(
      list
        .json()
        .auditors.map((a: { address: string }) => a.address)
        .sort(),
    ).toEqual([SEED_ADDRESSES.auditor, NEW].sort());
  });

  it("nobody else manages auditors, and a member cannot be made one", async () => {
    const t = testApp();
    withAdminOnChain(t);
    for (const person of ["finance", "auditor", "seller", "outsider"] as const) {
      expect([403, 404]).toContain(
        (await t.as(person, { method: "POST", url: URL, payload: { address: NEW } })).statusCode,
      );
    }
    expect(
      (
        await t.as("admin", {
          method: "POST",
          url: URL,
          payload: { address: SEED_ADDRESSES.finance },
        })
      ).statusCode,
    ).toBe(400);
    // The index says admin, the contract says Finance now: denied.
    t.ports.chain.contracts.get(SEED_CONTRACT)?.members.set(SEED_ADDRESSES.admin, 2);
    expect(
      (await t.as("admin", { method: "POST", url: URL, payload: { address: NEW } })).statusCode,
    ).toBe(403);
    // The index says admin, the contract says nothing: denied.
    t.ports.chain.contracts.get(SEED_CONTRACT)?.members.delete(SEED_ADDRESSES.admin);
    expect(
      (await t.as("admin", { method: "POST", url: URL, payload: { address: NEW } })).statusCode,
    ).toBe(404);
  });

  it("an auditor reads but changes nothing", async () => {
    const t = testApp();
    withAdminOnChain(t);
    const reads = [
      `/v1/orgs/${SEED_CONTRACT}`,
      `/v1/orgs/${SEED_CONTRACT}/budgets`,
      `/v1/orgs/${SEED_CONTRACT}/orders`,
      `/v1/orgs/${SEED_CONTRACT}/orders/4`,
      `/v1/orgs/${SEED_CONTRACT}/orders/4/timeline`,
      `/v1/orgs/${SEED_CONTRACT}/exports/payments.csv`,
    ];
    for (const url of reads)
      expect((await t.as("auditor", { method: "GET", url })).statusCode, url).toBe(200);
    const changes: {
      method: "POST" | "DELETE";
      url: string;
      payload?: Record<string, unknown> | Buffer;
    }[] = [
      {
        method: "POST",
        url: `/v1/orgs/${SEED_CONTRACT}/drafts`,
        payload: { title: "x", lines: [{ description: "y" }] },
      },
      { method: "POST", url: `/v1/orgs/${SEED_CONTRACT}/budget-names`, payload: { name: "x" } },
      {
        method: "POST",
        url: `/v1/orgs/${SEED_CONTRACT}/documents`,
        payload: Buffer.from("%PDF-1.4 x"),
      },
      { method: "POST", url: URL, payload: { address: NEW } },
      { method: "DELETE", url: `${URL}/${SEED_ADDRESSES.auditor}` },
    ];
    for (const c of changes) {
      const headers = Buffer.isBuffer(c.payload)
        ? { "content-type": "application/octet-stream" }
        : {};
      const res = await t.as("auditor", {
        method: c.method,
        url: c.url,
        headers,
        ...(c.payload === undefined ? {} : { payload: c.payload }),
      });
      expect([403, 404]).toContain(res.statusCode);
    }
  });

  it("removal ends access at once", async () => {
    const t = testApp();
    withAdminOnChain(t);
    expect(
      (await t.as("admin", { method: "DELETE", url: `${URL}/${SEED_ADDRESSES.auditor}` }))
        .statusCode,
    ).toBe(204);
    expect(
      (await t.as("auditor", { method: "GET", url: `/v1/orgs/${SEED_CONTRACT}` })).statusCode,
    ).toBe(404);
    expect(
      (await t.as("admin", { method: "DELETE", url: `${URL}/${SEED_ADDRESSES.auditor}` }))
        .statusCode,
    ).toBe(404);
  });
});
