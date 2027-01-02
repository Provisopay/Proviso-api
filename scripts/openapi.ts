import { readFileSync, writeFileSync } from "node:fs";
import { openapiText } from "../src/openapi.ts";

// Task: A-13. `tsx scripts/openapi.ts` writes openapi.json; `--check` fails if stale.

const text = openapiText();
if (process.argv.includes("--check")) {
  let current = "";
  try {
    current = readFileSync("openapi.json", "utf8");
  } catch {
    current = "";
  }
  if (current !== text) {
    console.error("openapi.json is out of date. Run `pnpm openapi` and commit the result.");
    process.exit(1);
  }
  console.log("openapi.json matches the route schemas");
} else {
  writeFileSync("openapi.json", text);
  console.log("wrote openapi.json");
}
