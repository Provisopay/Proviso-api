import { createHash, randomBytes, randomUUID } from "node:crypto";
import { badRequest, unavailable } from "../../http.ts";
import { type FileStore, type Scanner, ScannerOfflineError } from "../../ports/index.ts";
import type { DocumentsRepo } from "./repo.ts";

// Task: A-07 (issue #7). Uploads: the type is decided by the bytes, not by the name or
// the header; the file is scanned; the storage key is random; the hash goes on the
// record so the reader can check the download. A scanner that is offline refuses.

export const ALLOWED_TYPES = {
  "application/pdf": "pdf",
  "image/png": "png",
  "image/jpeg": "jpg",
} as const;

export type AllowedType = keyof typeof ALLOWED_TYPES;

/** The content type from the first bytes, or undefined for anything not allowed. */
export function sniffType(bytes: Uint8Array): AllowedType | undefined {
  const b = bytes;
  if (
    b.length >= 5 &&
    b[0] === 0x25 &&
    b[1] === 0x50 &&
    b[2] === 0x44 &&
    b[3] === 0x46 &&
    b[4] === 0x2d
  )
    return "application/pdf";
  if (
    b.length >= 8 &&
    b[0] === 0x89 &&
    b[1] === 0x50 &&
    b[2] === 0x4e &&
    b[3] === 0x47 &&
    b[4] === 0x0d &&
    b[5] === 0x0a &&
    b[6] === 0x1a &&
    b[7] === 0x0a
  ) {
    return "image/png";
  }
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  return undefined;
}

export interface UploadOptions {
  repo: DocumentsRepo;
  files: FileStore;
  scanner: Scanner;
  maxBytes: number;
  now(): Date;
}

export interface UploadInput {
  contractId: string;
  kind: string;
  bytes: Uint8Array;
  uploadedBy: string;
}

export interface Uploaded {
  id: string;
  kind: string;
  sha256: string;
  sizeBytes: number;
  contentType: AllowedType;
}

export async function uploadDocument(opts: UploadOptions, input: UploadInput): Promise<Uploaded> {
  if (input.bytes.length === 0) throw badRequest("The file is empty.");
  if (input.bytes.length > opts.maxBytes) throw badRequest("The file is too large.");
  const contentType = sniffType(input.bytes);
  if (contentType === undefined) throw badRequest("Only PDF, PNG and JPEG files can be uploaded.");
  let scan: Awaited<ReturnType<Scanner["scan"]>>;
  try {
    scan = await opts.scanner.scan(input.bytes);
  } catch (error) {
    if (error instanceof ScannerOfflineError) throw unavailable(error.message);
    throw error;
  }
  if (scan.status === "infected") throw badRequest("The file was refused by the malware scanner.");
  const sha256 = createHash("sha256").update(input.bytes).digest("hex");
  const id = randomUUID();
  const storageKey = `${input.contractId}/${randomBytes(24).toString("base64url")}.${ALLOWED_TYPES[contentType]}`;
  await opts.files.put(storageKey, input.bytes, contentType);
  await opts.repo.insert({
    id,
    contractId: input.contractId,
    poId: null,
    kind: input.kind,
    storageKey,
    sha256,
    sizeBytes: input.bytes.length,
    uploadedBy: input.uploadedBy,
    createdAt: opts.now(),
  });
  return { id, kind: input.kind, sha256, sizeBytes: input.bytes.length, contentType };
}
