// Rules for drafts. Task: A-06 (issue #6). Design: FLOW.md section 4.
//
// A draft is the private half of an order. The API adds a random salt, hashes the
// details the same way the SDK does, and stores details, salt and hash. When the order
// appears on-chain with that hash, the indexer links them by hash alone.

import { randomUUID } from "node:crypto";
import type { z } from "zod";
import {
  MetadataError,
  metadataHash,
  newSalt,
  type OrderMetadata,
  validateMetadata,
} from "../../hash/metadata.ts";
import { badRequest } from "../../http.ts";
import type { DraftsRepo } from "./repo.ts";
import type { draftRequest, draftResponse } from "./schema.ts";

export type DraftView = z.infer<typeof draftResponse>;

export async function createDraft(
  repo: DraftsRepo,
  contractId: string,
  input: z.infer<typeof draftRequest>,
  createdBy: string,
  now: Date,
): Promise<DraftView> {
  const wanted = [...new Set(input.documents.map((d) => d.sha256))];
  if (wanted.length > 0) {
    const found = new Set((await repo.documentsByHash(contractId, wanted)).map((d) => d.sha256));
    const missing = wanted.filter((h) => !found.has(h));
    if (missing.length > 0)
      throw badRequest("Upload every document to this organization before adding it to a draft.");
  }
  const salt = newSalt();
  let metadata: OrderMetadata;
  try {
    metadata = validateMetadata({
      version: 1,
      salt,
      title: input.title,
      lines: input.lines,
      notes: input.notes,
      documents: input.documents,
    });
  } catch (error) {
    if (error instanceof MetadataError) throw badRequest(`Check this field: ${error.path}.`);
    throw error;
  }
  const hash = metadataHash(metadata);
  const id = randomUUID();
  await repo.insert({
    id,
    contractId,
    metadataHash: hash,
    metadata,
    salt,
    createdBy,
    createdAt: now,
  });
  return { id, metadataHash: hash, salt, metadata };
}

/** The stored details behind a hash, re-hashed on the way out so a corrupted row is caught. */
export function draftDetails(draft: {
  metadata: unknown;
  metadataHash: string;
}): OrderMetadata | undefined {
  try {
    const metadata = validateMetadata(draft.metadata);
    return metadataHash(metadata) === draft.metadataHash ? metadata : undefined;
  } catch {
    return undefined;
  }
}
