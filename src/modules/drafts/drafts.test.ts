import { describe, expect, it } from "vitest";
import { testApp } from "../../../test/helpers.ts";
import { SEED_CONTRACT } from "../../db/seed.ts";
import { metadataHash } from "../../hash/metadata.ts";

// Task: A-06 (issue #6). Design: FLOW.md section 4.

const URL = `/v1/orgs/${SEED_CONTRACT}/drafts`;
const DRAFT = {
  title: "Lab stools",
  lines: [{ description: "Stool, adjustable" }, { description: "Stool, fixed" }],
  notes: "Deliver to room 4",
};

describe("POST /orgs/:id/drafts", () => {
  it("a requester gets a salt and a hash the SDK recomputes from the same details", async () => {
    const t = testApp();
    const res = await t.as("requester", { method: "POST", url: URL, payload: DRAFT });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.salt).toMatch(/^[0-9a-f]{64}$/);
    expect(body.metadata).toEqual({
      version: 1,
      salt: body.salt,
      title: "Lab stools",
      lines: DRAFT.lines,
      notes: "Deliver to room 4",
      documents: [],
    });
    expect(body.metadataHash).toBe(metadataHash(body.metadata));
    const stored = t.data.poDrafts.get(body.id);
    expect(stored?.metadataHash).toBe(body.metadataHash);
    // Two drafts with the same details get different salts and hashes.
    const again = await t.as("requester", { method: "POST", url: URL, payload: DRAFT });
    expect(again.json().metadataHash).not.toBe(body.metadataHash);
  });

  it("only a requester of this organization may draft", async () => {
    const t = testApp();
    for (const person of ["approver1", "seller", "auditor", "outsider", "otherOrgAdmin"] as const) {
      const res = await t.as(person, { method: "POST", url: URL, payload: DRAFT });
      expect([403, 404]).toContain(res.statusCode);
    }
    expect((await t.as(null, { method: "POST", url: URL, payload: DRAFT })).statusCode).toBe(401);
    expect(t.data.poDrafts.size).toBe(1);
  });

  it("rejects bad input and documents that were not uploaded", async () => {
    const t = testApp();
    expect(
      (await t.as("requester", { method: "POST", url: URL, payload: { ...DRAFT, lines: [] } }))
        .statusCode,
    ).toBe(400);
    expect(
      (
        await t.as("requester", {
          method: "POST",
          url: URL,
          payload: { ...DRAFT, lines: Array.from({ length: 11 }, () => ({ description: "x" })) },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await t.as("requester", {
          method: "POST",
          url: URL,
          payload: { ...DRAFT, salt: "ab".repeat(32) },
        })
      ).statusCode,
    ).toBe(201);
    const missing = await t.as("requester", {
      method: "POST",
      url: URL,
      payload: { ...DRAFT, documents: [{ sha256: "dd".repeat(32) }] },
    });
    expect(missing.statusCode).toBe(400);
    expect(missing.json().message).toMatch(/Upload every document/);
    // The seed document already belongs to order 4, so a new draft cannot claim it.
    const attached = await t.as("requester", {
      method: "POST",
      url: URL,
      payload: { ...DRAFT, documents: [{ sha256: "cc".repeat(32) }] },
    });
    expect(attached.statusCode).toBe(400);
    const doc = t.data.documents.get("20000000-0000-4000-8000-000000000001");
    if (doc === undefined) throw new Error("seed");
    t.data.documents.put({ ...doc, poId: null });
    const present = await t.as("requester", {
      method: "POST",
      url: URL,
      payload: { ...DRAFT, documents: [{ sha256: "cc".repeat(32) }] },
    });
    expect(present.statusCode).toBe(201);
  });

  it("a member reads a draft by hash; the details are re-hashed on the way out", async () => {
    const t = testApp();
    const res = await t.as("requester", { method: "POST", url: URL, payload: DRAFT });
    const hash = res.json().metadataHash as string;
    const read = await t.as("approver1", { method: "GET", url: `${URL}/${hash}` });
    expect(read.statusCode).toBe(200);
    expect(read.json().metadata.title).toBe("Lab stools");
    expect((await t.as("seller", { method: "GET", url: `${URL}/${hash}` })).statusCode).toBe(403);
    expect((await t.as("outsider", { method: "GET", url: `${URL}/${hash}` })).statusCode).toBe(404);
    expect(
      (await t.as("approver1", { method: "GET", url: `${URL}/${"00".repeat(32)}` })).statusCode,
    ).toBe(404);
    // A corrupted row no longer matches its hash and is not shown as the order's details.
    const row = t.data.poDrafts.get(res.json().id);
    if (row === undefined) throw new Error("draft missing");
    t.data.poDrafts.put({ ...row, metadata: { ...(row.metadata as object), title: "Changed" } });
    expect((await t.as("approver1", { method: "GET", url: `${URL}/${hash}` })).statusCode).toBe(
      404,
    );
  });
});
