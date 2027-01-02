import { describe, expect, it } from "vitest";
import { testApp } from "../../../test/helpers.ts";
import { SEED_ADDRESSES, SEED_CONTRACT, SEED_ORDERS } from "../../db/seed.ts";
import { sniffType } from "./upload.ts";

// Task: A-07 (issues #7 and #8). Design: FLOW.md section 9.

const PDF = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.from("hello")]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
const UPLOAD = `/v1/orgs/${SEED_CONTRACT}/documents?kind=quote`;

describe("uploads", () => {
  it("decides the type by content, not by the header or the name", () => {
    expect(sniffType(PDF)).toBe("application/pdf");
    expect(sniffType(PNG)).toBe("image/png");
    expect(sniffType(JPG)).toBe("image/jpeg");
    expect(sniffType(Buffer.from("<html>"))).toBeUndefined();
    expect(sniffType(Buffer.from("MZ\x90\x00"))).toBeUndefined();
    expect(sniffType(Buffer.alloc(0))).toBeUndefined();
  });

  it("a member uploads a scanned file under a random key and gets its hash", async () => {
    const t = testApp();
    const res = await t.as("requester", {
      method: "POST",
      url: UPLOAD,
      payload: PDF,
      headers: { "content-type": "text/html" },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body).toMatchObject({
      kind: "quote",
      sizeBytes: PDF.length,
      contentType: "application/pdf",
    });
    expect(body.sha256).toMatch(/^[0-9a-f]{64}$/);
    const row = t.data.documents.get(body.id);
    expect(row?.storageKey).toMatch(new RegExp(`^${SEED_CONTRACT}/[A-Za-z0-9_-]{32}\\.pdf$`));
    expect(row?.poId).toBeNull();
    expect(t.ports.files.stored.get(row?.storageKey ?? "")?.contentType).toBe("application/pdf");
    expect(t.ports.scanner.scanned).toEqual([PDF.length]);
  });

  it("refuses other types, infected files, empty and oversized files, and an offline scanner", async () => {
    const t = testApp({ env: { MAX_UPLOAD_BYTES: "100" } });
    const post = (payload: Buffer) =>
      t.as("requester", {
        method: "POST",
        url: UPLOAD,
        payload,
        headers: { "content-type": "application/pdf" },
      });
    expect((await post(Buffer.from("<script>alert(1)</script>"))).statusCode).toBe(400);
    expect((await post(Buffer.alloc(0))).statusCode).toBe(400);
    expect((await post(Buffer.concat([PDF, Buffer.alloc(200)]))).statusCode).toBe(400);
    t.ports.scanner.signatures.push(Buffer.from("EICAR"));
    const infected = await post(Buffer.concat([PDF, Buffer.from("EICAR")]));
    expect(infected.statusCode).toBe(400);
    expect(infected.json().message).toMatch(/malware/);
    t.ports.scanner.offline = true;
    const offline = await post(PDF);
    expect(offline.statusCode).toBe(503);
    expect(t.data.documents.size).toBe(1);
    expect(t.ports.files.stored.size).toBe(0);
  });

  it("only members upload", async () => {
    const t = testApp();
    for (const person of ["seller", "auditor", "outsider"] as const) {
      expect([403, 404]).toContain(
        (
          await t.as(person, {
            method: "POST",
            url: UPLOAD,
            payload: PDF,
            headers: { "content-type": "application/pdf" },
          })
        ).statusCode,
      );
    }
    expect(t.data.documents.size).toBe(1);
  });
});

describe("document links", () => {
  const DOC = "20000000-0000-4000-8000-000000000001";
  const LINK = `/v1/orgs/${SEED_CONTRACT}/documents/${DOC}/url`;

  function withChain(t: ReturnType<typeof testApp>) {
    const c = t.ports.chain.addContract(SEED_CONTRACT);
    for (const [name, bits] of [
      ["admin", 1],
      ["finance", 2],
      ["requester", 4],
      ["approver1", 8],
      ["receiver", 16],
    ] as const) {
      c.members.set(SEED_ADDRESSES[name], bits);
    }
    return c;
  }

  it("a member gets a link after a fresh on-chain check, logged first, expiring in 5 minutes", async () => {
    const t = testApp();
    withChain(t);
    const res = await t.as("requester", { method: "GET", url: LINK });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.url).toMatch(/^https:\/\/files\.test\/seed\/quote-1\?expires=300$/);
    expect(new Date(body.expiresAt).getTime() - t.ports.clock.now().getTime()).toBe(300_000);
    expect(body.sha256).toBe("cc".repeat(32));
    expect(t.ports.files.links).toEqual([{ key: "seed/quote-1", ttlSeconds: 300 }]);
    expect(t.ports.chain.calls).toContain(`member:${SEED_ADDRESSES.requester}`);
    expect(t.data.auditLog.all()).toHaveLength(1);
    expect(t.data.auditLog.all()[0]).toMatchObject({
      actor: SEED_ADDRESSES.requester,
      action: "document.link",
      target: `${SEED_CONTRACT}/${DOC}`,
    });
  });

  it("a member the contract no longer lists is denied, even though the index still lists them", async () => {
    const t = testApp();
    const c = withChain(t);
    c.members.delete(SEED_ADDRESSES.requester);
    const res = await t.as("requester", { method: "GET", url: LINK });
    expect(res.statusCode).toBe(404);
    expect(t.data.auditLog.size).toBe(0);
    expect(t.ports.files.links).toHaveLength(0);
  });

  it("denies when the chain is down, and never says whether the document exists", async () => {
    const t = testApp();
    withChain(t);
    t.ports.chain.down = true;
    const down = await t.as("admin", { method: "GET", url: LINK });
    expect(down.statusCode).toBe(404);
    t.ports.chain.down = false;
    const missing = await t.as("admin", {
      method: "GET",
      url: `/v1/orgs/${SEED_CONTRACT}/documents/20000000-0000-4000-8000-00000000ffff/url`,
    });
    expect(missing.statusCode).toBe(404);
    const outsider = await t.as("outsider", { method: "GET", url: LINK });
    expect(outsider.statusCode).toBe(404);
    expect(down.body).toBe(missing.body);
    expect(outsider.body).toBe(missing.body);
  });

  it("order parties and auditors: parties never, auditors yes", async () => {
    const t = testApp();
    withChain(t);
    // The seed document sits on the closed order, which names the seller. Sellers read
    // their orders but never private documents: orderAccess gives order_party, and
    // documents are hidden from parties in the order view, but the link route checks
    // access on its own, so it must say no too.
    expect(t.data.documents.get(DOC)?.poId).toBe(SEED_ORDERS.closed);
    const seller = await t.as("seller", { method: "GET", url: LINK });
    expect(seller.statusCode).toBe(404);
    const auditor = await t.as("auditor", { method: "GET", url: LINK });
    expect(auditor.statusCode).toBe(200);
  });
});
