import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  budgetNameHash,
  canonicalMetadata,
  MetadataError,
  metadataHash,
  validateMetadata,
} from "./metadata.ts";

// Task: A-06. The vectors are the SDK's own file, copied byte for byte.

interface Vector {
  name: string;
  input: unknown;
  canonical?: string;
  sha256?: string;
  error?: string;
}

const vectors = JSON.parse(
  readFileSync(new URL("../../test/vectors/metadata-hash.json", import.meta.url), "utf8"),
) as Vector[];

describe("metadata hash matches the SDK vectors", () => {
  for (const v of vectors) {
    it(v.name, () => {
      if (v.error !== undefined) {
        expect(() => validateMetadata(v.input)).toThrow(MetadataError);
        return;
      }
      expect(canonicalMetadata(v.input)).toBe(v.canonical);
      expect(metadataHash(v.input)).toBe(v.sha256);
    });
  }

  it("covers at least the documented cases", () => {
    expect(vectors.length).toBeGreaterThanOrEqual(8);
  });

  it("rejects unknown fields, wrong types and broken text, never silently fixing them", () => {
    const base = {
      version: 1,
      salt: "ab".repeat(32),
      title: "T",
      lines: [],
      notes: "",
      documents: [],
    };
    expect(() => validateMetadata({ ...base, extra: 1 })).toThrow(/metadata.extra: unknown field/);
    expect(() => validateMetadata({ ...base, version: 2 })).toThrow(/version/);
    expect(() => validateMetadata({ ...base, lines: [{ description: 5 }] })).toThrow(
      /lines\[0\].description/,
    );
    expect(() => validateMetadata({ ...base, title: "\uD800" })).toThrow(/broken Unicode/);
    expect(() => validateMetadata({ ...base, documents: [{ sha256: "AB".repeat(32) }] })).toThrow(
      /lowercase hex/,
    );
    expect(metadataHash({ ...base, title: " T" })).not.toBe(metadataHash(base));
  });
});

describe("budget name hash", () => {
  it("hashes the canonical form of version, salt and name", () => {
    const salt = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    const hash = budgetNameHash({ version: 1, salt, name: "Science" });
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(budgetNameHash({ name: "Science", salt, version: 1 })).toBe(hash);
    expect(budgetNameHash({ version: 1, salt, name: "science" })).not.toBe(hash);
    expect(() => budgetNameHash({ version: 1, salt, name: "x", extra: 1 })).toThrow(MetadataError);
  });
});
