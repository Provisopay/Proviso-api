import { createHash, randomBytes } from "node:crypto";

// Task: A-06 (issue #6). Design: ARCHITECTURE.md section 7.3. The same rules as
// proviso-sdk/src/hash: RFC 8785 canonical JSON of the details, then SHA-256. The SDK's
// vectors in test/vectors/metadata-hash.json prove both sides agree. Budget names use the
// same rules (D-023).

export type Hash = string;

export interface OrderMetadata {
  version: 1;
  salt: Hash;
  title: string;
  lines: { description: string }[];
  notes: string;
  documents: { sha256: Hash }[];
}

export interface BudgetNameInput {
  version: 1;
  salt: Hash;
  name: string;
}

const HEX_64 = /^[0-9a-f]{64}$/;
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

export class MetadataError extends Error {
  readonly path: string;
  constructor(path: string, message: string) {
    super(`${path}: ${message}`);
    this.name = "MetadataError";
    this.path = path;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function expectKeys(path: string, value: Record<string, unknown>, keys: readonly string[]): void {
  for (const key of Object.keys(value)) {
    if (!keys.includes(key)) throw new MetadataError(`${path}.${key}`, "unknown field");
  }
  for (const key of keys) {
    if (!(key in value)) throw new MetadataError(`${path}.${key}`, "missing field");
  }
}

function expectText(path: string, value: unknown): string {
  if (typeof value !== "string") throw new MetadataError(path, "must be text");
  if (LONE_SURROGATE.test(value)) throw new MetadataError(path, "broken Unicode text");
  return value;
}

function expectHex(path: string, value: unknown): Hash {
  const text = expectText(path, value);
  if (!HEX_64.test(text)) throw new MetadataError(path, "must be 64 lowercase hex characters");
  return text;
}

function expectList(path: string, value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new MetadataError(path, "must be a list");
  return value;
}

export function validateMetadata(input: unknown): OrderMetadata {
  if (!isRecord(input)) throw new MetadataError("metadata", "must be an object");
  expectKeys("metadata", input, ["version", "salt", "title", "lines", "notes", "documents"]);
  if (input.version !== 1) throw new MetadataError("metadata.version", "must be 1");
  const lines = expectList("metadata.lines", input.lines).map((line, i) => {
    const path = `metadata.lines[${i}]`;
    if (!isRecord(line)) throw new MetadataError(path, "must be an object");
    expectKeys(path, line, ["description"]);
    return { description: expectText(`${path}.description`, line.description) };
  });
  const documents = expectList("metadata.documents", input.documents).map((doc, i) => {
    const path = `metadata.documents[${i}]`;
    if (!isRecord(doc)) throw new MetadataError(path, "must be an object");
    expectKeys(path, doc, ["sha256"]);
    return { sha256: expectHex(`${path}.sha256`, doc.sha256) };
  });
  return {
    version: 1,
    salt: expectHex("metadata.salt", input.salt),
    title: expectText("metadata.title", input.title),
    lines,
    notes: expectText("metadata.notes", input.notes),
    documents,
  };
}

export function validateBudgetName(input: unknown): BudgetNameInput {
  if (!isRecord(input)) throw new MetadataError("name", "must be an object");
  expectKeys("name", input, ["version", "salt", "name"]);
  if (input.version !== 1) throw new MetadataError("name.version", "must be 1");
  return {
    version: 1,
    salt: expectHex("name.salt", input.salt),
    name: expectText("name.name", input.name),
  };
}

/** RFC 8785 serialization of plain JSON data: sorted keys, no whitespace. */
export function canonicalize(value: unknown): string {
  if (value === null || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new MetadataError("canonicalize", "number is not finite");
    return JSON.stringify(value);
  }
  if (typeof value === "string") {
    if (LONE_SURROGATE.test(value)) throw new MetadataError("canonicalize", "broken Unicode text");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(",")}]`;
  if (isRecord(value)) {
    const keys = Object.keys(value).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalize(value[key])}`).join(",")}}`;
  }
  throw new MetadataError("canonicalize", `cannot serialize a ${typeof value}`);
}

export function sha256Hex(text: string): Hash {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

export function canonicalMetadata(metadata: unknown): string {
  return canonicalize(validateMetadata(metadata));
}

export function metadataHash(metadata: unknown): Hash {
  return sha256Hex(canonicalMetadata(metadata));
}

export function budgetNameHash(input: unknown): Hash {
  return sha256Hex(canonicalize(validateBudgetName(input)));
}

export function newSalt(): Hash {
  return randomBytes(32).toString("hex");
}
