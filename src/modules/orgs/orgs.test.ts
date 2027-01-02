import { describe, expect, it } from "vitest";
import { testApp } from "../../../test/helpers.ts";
import {
  SEED_ADDRESSES,
  SEED_CODE_HASH,
  SEED_CONTRACT,
  SEED_OTHER_CONTRACT,
  SEED_TOKEN,
  SEED_USER_IDS,
} from "../../db/seed.ts";
import { budgetNameHash } from "../../hash/metadata.ts";

// Tasks: A-05 (issue #5), A-10 (issue #13).

const NEW_CONTRACT = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";

describe("POST /orgs", () => {
  it("registers a contract with a published code hash when an Admin asks", async () => {
    const t = testApp();
    const c = t.ports.chain.addContract(NEW_CONTRACT, { codeHash: SEED_CODE_HASH });
    c.members.set(SEED_ADDRESSES.outsider, 1);
    const res = await t.as("outsider", {
      method: "POST",
      url: "/v1/orgs",
      payload: { contractId: NEW_CONTRACT, name: "New Org" },
    });
    expect(res.statusCode).toBe(201);
    expect(t.data.orgProfiles.get(NEW_CONTRACT)?.name).toBe("New Org");
    expect(t.data.orgs.get(NEW_CONTRACT)).toMatchObject({
      token: c.token,
      codeHash: SEED_CODE_HASH,
      stale: false,
    });
    // The chain, not the index, was asked about the caller's role.
    expect(t.ports.chain.calls).toContain(`member:${SEED_ADDRESSES.outsider}`);
  });

  it("refuses an unknown code hash, a non-admin, a missing contract, a repeat and a network failure", async () => {
    const t = testApp();
    const c = t.ports.chain.addContract(NEW_CONTRACT, { codeHash: "ff".repeat(32) });
    c.members.set(SEED_ADDRESSES.outsider, 1);
    const post = (person: "outsider" | "seller", contractId = NEW_CONTRACT) =>
      t.as(person, { method: "POST", url: "/v1/orgs", payload: { contractId, name: "X" } });
    let res = await post("outsider");
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/not a published release/);
    c.codeHash = SEED_CODE_HASH;
    res = await post("seller");
    expect(res.statusCode).toBe(403);
    res = await post("outsider", `C${"A".repeat(55)}`);
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/no contract/);
    t.ports.chain
      .addContract(SEED_CONTRACT, { codeHash: SEED_CODE_HASH })
      .members.set(SEED_ADDRESSES.outsider, 1);
    res = await post("outsider", SEED_CONTRACT);
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/already registered/);
    t.ports.chain.down = true;
    res = await post("outsider");
    expect(res.statusCode).toBe(503);
    expect(t.data.orgProfiles.get(NEW_CONTRACT)).toBeUndefined();
  });

  it("a registration that failed after the profile was written can be retried", async () => {
    const t = testApp();
    t.ports.chain
      .addContract(NEW_CONTRACT, { codeHash: SEED_CODE_HASH })
      .members.set(SEED_ADDRESSES.outsider, 1);
    t.data.orgProfiles.put({
      contractId: NEW_CONTRACT,
      name: "Half",
      registeredBy: SEED_USER_IDS.outsider,
      createdAt: t.ports.clock.now(),
    });
    const res = await t.as("outsider", {
      method: "POST",
      url: "/v1/orgs",
      payload: { contractId: NEW_CONTRACT, name: "Half" },
    });
    expect(res.statusCode).toBe(201);
    expect(t.data.orgs.get(NEW_CONTRACT)).toBeDefined();
    expect(
      (
        await t.as("outsider", {
          method: "POST",
          url: "/v1/orgs",
          payload: { contractId: NEW_CONTRACT, name: "Half" },
        })
      ).statusCode,
    ).toBe(400);
  });

  it("refuses everything when no release is configured", async () => {
    const t = testApp({ env: { KNOWN_CODE_HASHES: "" } });
    t.ports.chain
      .addContract(NEW_CONTRACT, { codeHash: SEED_CODE_HASH })
      .members.set(SEED_ADDRESSES.outsider, 1);
    const res = await t.as("outsider", {
      method: "POST",
      url: "/v1/orgs",
      payload: { contractId: NEW_CONTRACT, name: "X" },
    });
    expect(res.statusCode).toBe(503);
  });

  it("needs a session", async () => {
    const t = testApp();
    const res = await t.as(null, {
      method: "POST",
      url: "/v1/orgs",
      payload: { contractId: NEW_CONTRACT, name: "X" },
    });
    expect(res.statusCode).toBe(401);
  });
});

describe("GET /orgs/:id and budgets", () => {
  it("shows a member the organization with their roles", async () => {
    const t = testApp();
    const res = await t.as("finance", { method: "GET", url: `/v1/orgs/${SEED_CONTRACT}` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      contractId: SEED_CONTRACT,
      name: "Demo School District",
      token: SEED_TOKEN,
      codeHash: SEED_CODE_HASH,
      stale: false,
      access: "member",
      roles: ["finance"],
    });
  });

  it("is a 404 for outsiders, members of other organizations and bad ids", async () => {
    const t = testApp();
    expect(
      (await t.as("outsider", { method: "GET", url: `/v1/orgs/${SEED_CONTRACT}` })).statusCode,
    ).toBe(404);
    expect(
      (await t.as("admin", { method: "GET", url: `/v1/orgs/${SEED_OTHER_CONTRACT}` })).statusCode,
    ).toBe(404);
    expect(
      (await t.as("admin", { method: "GET", url: "/v1/orgs/not-a-contract" })).statusCode,
    ).toBe(404);
    expect(
      (await t.as("admin", { method: "GET", url: `/v1/orgs/${NEW_CONTRACT}` })).statusCode,
    ).toBe(404);
  });

  it("budgets carry amounts as strings; names only for members and auditors", async () => {
    const t = testApp();
    const member = await t.as("requester", {
      method: "GET",
      url: `/v1/orgs/${SEED_CONTRACT}/budgets`,
    });
    expect(member.statusCode).toBe(200);
    expect(member.json().budgets).toEqual([
      {
        budgetId: 1,
        name: "Science",
        nameHash: "01".repeat(32),
        allocated: "10000",
        available: "7600",
        reserved: "2000",
        spent: "400",
        active: true,
      },
      {
        budgetId: 2,
        name: null,
        nameHash: "02".repeat(32),
        allocated: "500",
        available: "500",
        reserved: "0",
        spent: "0",
        active: false,
      },
    ]);
    const auditor = await t.as("auditor", {
      method: "GET",
      url: `/v1/orgs/${SEED_CONTRACT}/budgets`,
    });
    expect(auditor.json().budgets[0].name).toBe("Science");
    const seller = await t.as("seller", {
      method: "GET",
      url: `/v1/orgs/${SEED_CONTRACT}/budgets`,
    });
    expect(seller.statusCode).toBe(200);
    expect(seller.json().budgets.map((b: { name: string | null }) => b.name)).toEqual([null, null]);
    const body = JSON.stringify(seller.json());
    expect(body).not.toContain("Science");
  });

  it("Finance stores a budget name and gets back a hash the SDK can recompute", async () => {
    const t = testApp();
    const res = await t.as("finance", {
      method: "POST",
      url: `/v1/orgs/${SEED_CONTRACT}/budget-names`,
      payload: { name: "Arts" },
    });
    expect(res.statusCode).toBe(201);
    const { nameHash, salt, name } = res.json();
    expect(name).toBe("Arts");
    expect(nameHash).toBe(budgetNameHash({ version: 1, salt, name: "Arts" }));
    expect(t.data.budgetNames.get(`${SEED_CONTRACT}:${nameHash}`)?.name).toBe("Arts");
    expect(
      (
        await t.as("requester", {
          method: "POST",
          url: `/v1/orgs/${SEED_CONTRACT}/budget-names`,
          payload: { name: "No" },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await t.as("auditor", {
          method: "POST",
          url: `/v1/orgs/${SEED_CONTRACT}/budget-names`,
          payload: { name: "No" },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await t.as("finance", {
          method: "POST",
          url: `/v1/orgs/${SEED_CONTRACT}/budget-names`,
          payload: { name: "" },
        })
      ).statusCode,
    ).toBe(400);
  });
});
