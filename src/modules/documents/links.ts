import { randomUUID } from "node:crypto";
import { notFound } from "../../http.ts";
import { type AccessOptions, accessFor, canRead, orderAccess } from "../../plugins/access.ts";
import type { SessionUser } from "../../plugins/session.ts";
import type { FileStore } from "../../ports/index.ts";
import type { DocumentsRepo } from "./repo.ts";

// Task: A-07 (issue #8). Design: FLOW.md section 9. A document link is issued only after
// a fresh check against the contract, is written to the audit log before it exists, and
// dies within five minutes. Denial is a 404 that does not say whether the document exists.

export const LINK_TTL_SECS = 300;

export interface LinkOptions {
  repo: DocumentsRepo;
  files: FileStore;
  access: AccessOptions;
}

export interface Link {
  url: string;
  expiresAt: Date;
  sha256: string;
}

export async function documentLink(
  opts: LinkOptions,
  user: SessionUser,
  contractId: string,
  documentId: string,
): Promise<Link> {
  const doc = await opts.repo.byId(contractId, documentId);
  if (doc === undefined) throw notFound();
  const who = { address: user.address, userId: user.id };
  // Fresh: the contract, not the index, says whether this person still belongs here.
  const access =
    doc.poId === null
      ? await accessFor(who, contractId, opts.access, true)
      : await orderAccess(who, contractId, doc.poId, opts.access, true);
  // Order parties see the order, never its private files (FLOW.md section 2).
  if (!canRead(access) || access === "order_party") throw notFound();
  const now = opts.access.now();
  await opts.repo.audit({
    id: randomUUID(),
    actor: user.address,
    action: "document.link",
    target: `${contractId}/${doc.id}`,
    at: now,
  });
  const url = await opts.files.signedUrl(doc.storageKey, LINK_TTL_SECS);
  return { url, expiresAt: new Date(now.getTime() + LINK_TTL_SECS * 1000), sha256: doc.sha256 };
}
