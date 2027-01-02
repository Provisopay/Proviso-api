import { describe, expect, it } from "vitest";
import { testApp } from "../../../test/helpers.ts";
import { SEED_ADDRESSES } from "../../db/seed.ts";
import { hashToken } from "../../plugins/session.ts";
import { parseChallenge } from "./challenge.ts";

// LOCKED path. Tasks: A-03 (issues #2 and #3).

const ADDRESS = SEED_ADDRESSES.outsider;

async function signIn(t: ReturnType<typeof testApp>, address = ADDRESS) {
  const challenge = await t.as(null, {
    method: "POST",
    url: "/v1/auth/challenge",
    payload: { address },
  });
  expect(challenge.statusCode).toBe(200);
  const text = challenge.json().challenge as string;
  const token = await t.as(null, {
    method: "POST",
    url: "/v1/auth/token",
    payload: { challenge: text, signed: `signed-by:${address}:${text}` },
  });
  return { challenge: text, token };
}

describe("sign-in challenges", () => {
  it("is bound to this site, the network, a nonce and the address", async () => {
    const t = testApp();
    const res = await t.as(null, {
      method: "POST",
      url: "/v1/auth/challenge",
      payload: { address: ADDRESS },
    });
    const parsed = parseChallenge(res.json().challenge);
    expect(parsed).toMatchObject({ homeDomain: "app.test", network: "testnet", address: ADDRESS });
    expect(parsed?.nonce).toMatch(/^[a-f0-9]{64}$/);
    expect(t.data.authChallenges.size).toBe(1);
    // The nonce itself is not stored, only its hash.
    expect(t.data.authChallenges.all()[0]?.nonceHash).not.toBe(parsed?.nonce);
    expect(new Date(res.json().expiresAt).getTime() - t.ports.clock.now().getTime()).toBe(300_000);
  });

  it("rejects a bad address", async () => {
    const t = testApp();
    const res = await t.as(null, {
      method: "POST",
      url: "/v1/auth/challenge",
      payload: { address: "not-an-address" },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/fields/);
  });

  it("a correctly signed challenge starts a session in an HTTP-only cookie", async () => {
    const t = testApp();
    const { token } = await signIn(t);
    expect(token.statusCode).toBe(200);
    expect(token.json().address).toBe(ADDRESS);
    const cookie = token.headers["set-cookie"] as string;
    expect(cookie).toMatch(
      /^proviso_session=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=86400$/,
    );
    // The cookie is not marked Secure under test; it is in production.
    const raw = cookie.split(";")[0]?.split("=")[1] ?? "";
    expect(t.data.sessions.get(hashToken(raw))).toBeDefined();
    expect(t.data.sessions.all().some((s) => s.tokenHash === raw)).toBe(false);
    const me = await t.app.inject({
      method: "GET",
      url: "/v1/auth/me",
      headers: { cookie: cookie.split(";")[0] ?? "" },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toEqual({ address: ADDRESS, displayName: "outsider", email: null });
  });

  it("a challenge works once, then never again", async () => {
    const t = testApp();
    const { challenge, token } = await signIn(t);
    expect(token.statusCode).toBe(200);
    const again = await t.as(null, {
      method: "POST",
      url: "/v1/auth/token",
      payload: { challenge, signed: `signed-by:${ADDRESS}:${challenge}` },
    });
    expect(again.statusCode).toBe(403);
    expect(again.json().message).toMatch(/expired or was already used/);
  });

  it("an expired challenge is refused", async () => {
    const t = testApp();
    const res = await t.as(null, {
      method: "POST",
      url: "/v1/auth/challenge",
      payload: { address: ADDRESS },
    });
    const challenge = res.json().challenge as string;
    t.ports.clock.advance(301);
    const token = await t.as(null, {
      method: "POST",
      url: "/v1/auth/token",
      payload: { challenge, signed: `signed-by:${ADDRESS}:${challenge}` },
    });
    expect(token.statusCode).toBe(403);
  });

  it("a signature by another wallet or a bad signature does not burn the challenge", async () => {
    const t = testApp();
    const res = await t.as(null, {
      method: "POST",
      url: "/v1/auth/challenge",
      payload: { address: ADDRESS },
    });
    const challenge = res.json().challenge as string;
    const other = await t.as(null, {
      method: "POST",
      url: "/v1/auth/token",
      payload: { challenge, signed: `signed-by:${SEED_ADDRESSES.seller}:${challenge}` },
    });
    expect(other.statusCode).toBe(403);
    const garbage = await t.as(null, {
      method: "POST",
      url: "/v1/auth/token",
      payload: { challenge, signed: "nonsense" },
    });
    expect(garbage.statusCode).toBe(403);
    const real = await t.as(null, {
      method: "POST",
      url: "/v1/auth/token",
      payload: { challenge, signed: `signed-by:${ADDRESS}:${challenge}` },
    });
    expect(real.statusCode).toBe(200);
  });

  it("a challenge for another site or network is refused even when signed", async () => {
    const t = testApp();
    const foreign = ["proviso-auth-v1", "evil.test", "testnet", "ab".repeat(32), ADDRESS].join(
      "\n",
    );
    const res = await t.as(null, {
      method: "POST",
      url: "/v1/auth/token",
      payload: { challenge: foreign, signed: `signed-by:${ADDRESS}:${foreign}` },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().message).toMatch(/another site or network/);
    const mainnet = ["proviso-auth-v1", "app.test", "public", "ab".repeat(32), ADDRESS].join("\n");
    const res2 = await t.as(null, {
      method: "POST",
      url: "/v1/auth/token",
      payload: { challenge: mainnet, signed: `signed-by:${ADDRESS}:${mainnet}` },
    });
    expect(res2.statusCode).toBe(403);
  });

  it("the same wallet always maps to the same user", async () => {
    const t = testApp();
    await signIn(t);
    await signIn(t);
    expect(t.data.users.find((u) => u.address === ADDRESS)).toHaveLength(1);
    const fresh = "GDZJ3BVPXCLY7WFNPTE5E4Y6XRJQOGIGVKQSP3C6KHOSBFTKYX37B3NS";
    await signIn(t, fresh);
    expect(t.data.users.find((u) => u.address === fresh)).toHaveLength(1);
  });
});

describe("sessions", () => {
  it("expire, and an unknown or malformed cookie is nobody", async () => {
    const t = testApp();
    const { token } = await signIn(t);
    const cookie = (token.headers["set-cookie"] as string).split(";")[0] ?? "";
    t.ports.clock.advance(86_401);
    const me = await t.app.inject({ method: "GET", url: "/v1/auth/me", headers: { cookie } });
    expect(me.statusCode).toBe(401);
    expect(
      (
        await t.app.inject({
          method: "GET",
          url: "/v1/auth/me",
          headers: { cookie: "proviso_session=short" },
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await t.app.inject({
          method: "GET",
          url: "/v1/auth/me",
          headers: { cookie: `proviso_session=${"z".repeat(43)}` },
        })
      ).statusCode,
    ).toBe(401);
    expect((await t.app.inject({ method: "GET", url: "/v1/auth/me" })).statusCode).toBe(401);
  });

  it("logout ends the session and clears the cookie", async () => {
    const t = testApp();
    const { token } = await signIn(t);
    const cookie = (token.headers["set-cookie"] as string).split(";")[0] ?? "";
    const out = await t.app.inject({
      method: "POST",
      url: "/v1/auth/logout",
      headers: { cookie, origin: "http://localhost:3000" },
    });
    expect(out.statusCode).toBe(204);
    expect(out.headers["set-cookie"]).toMatch(
      /^proviso_session=; Path=\/; HttpOnly; SameSite=Strict; Max-Age=0$/,
    );
    expect(
      (await t.app.inject({ method: "GET", url: "/v1/auth/me", headers: { cookie } })).statusCode,
    ).toBe(401);
  });

  it("a session never carries a wallet signature or key", async () => {
    const t = testApp();
    const { token } = await signIn(t);
    for (const s of t.data.sessions.all())
      expect(Object.keys(s).sort()).toEqual(["expiresAt", "tokenHash", "userId"]);
    expect(JSON.stringify(token.json())).not.toMatch(/signed|secret/i);
  });
});
