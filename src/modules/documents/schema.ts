import { z } from "zod";

// Zod shapes for documents. Task: A-07.

export const documentKinds = z.enum(["quote", "photo", "evidence", "review", "ruling", "other"]);

export const uploadQuery = z.object({ kind: documentKinds.default("other") });

export const documentResponse = z.object({
  id: z.string().uuid(),
  kind: documentKinds,
  sha256: z.string(),
  sizeBytes: z.number().int(),
  contentType: z.string(),
});

export const linkResponse = z.object({
  url: z.string().url(),
  expiresAt: z.string().datetime(),
  /** Compare the downloaded file with this. */
  sha256: z.string(),
});
