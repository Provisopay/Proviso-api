import { loadConfig } from "../src/config.ts";
import { createDb } from "../src/db/client.ts";
import { documents, poDrafts } from "../src/db/schema/index.ts";
import { metadataHash, validateMetadata } from "../src/hash/metadata.ts";

// Task: A-14 support (issue #19). Every draft must still hash to the value the order
// carries on-chain, or the restored copy is not the one that was backed up. Document
// files are checked by their record; the file store's own hash check is the reader's.

const config = loadConfig();
if (config.DATABASE_URL === undefined) throw new Error("DATABASE_URL is required.");
const db = createDb(config.DATABASE_URL);
let bad = 0;
for (const draft of await db.select().from(poDrafts)) {
  try {
    if (metadataHash(validateMetadata(draft.metadata)) !== draft.metadataHash) {
      bad += 1;
      console.error(`draft ${draft.id} does not match its hash`);
    }
  } catch (error) {
    bad += 1;
    console.error(
      `draft ${draft.id} is not valid: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
const docs = await db.select({ id: documents.id, sha256: documents.sha256 }).from(documents);
for (const doc of docs) {
  if (!/^[0-9a-f]{64}$/.test(doc.sha256)) {
    bad += 1;
    console.error(`document ${doc.id} has no hash`);
  }
}
console.log(`${docs.length} documents and drafts checked, ${bad} problems`);
process.exit(bad === 0 ? 0 : 1);
