import { z } from "zod";

// Zod shapes for drafts. Task: A-06. The salt is never supplied by the client.

const hex64 = z.string().regex(/^[0-9a-f]{64}$/, "64 lowercase hex characters");

export const draftRequest = z.object({
  title: z.string().max(500),
  lines: z
    .array(z.object({ description: z.string().max(2000) }))
    .min(1)
    .max(10),
  notes: z.string().max(10_000).default(""),
  /** Hashes of documents already uploaded to this organization. */
  documents: z
    .array(z.object({ sha256: hex64 }))
    .max(20)
    .default([]),
});

export const draftResponse = z.object({
  id: z.string().uuid(),
  /** Put this on-chain as the order's metadata hash. The SDK recalculates it first. */
  metadataHash: hex64,
  salt: hex64,
  /** The exact details that were hashed. */
  metadata: z.object({
    version: z.literal(1),
    salt: hex64,
    title: z.string(),
    lines: z.array(z.object({ description: z.string() })),
    notes: z.string(),
    documents: z.array(z.object({ sha256: hex64 })),
  }),
});
