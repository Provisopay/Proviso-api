import { describe, expect, it } from "vitest";
import { testApp } from "../../../test/helpers.ts";
import { SEED_CONTRACT } from "../../db/seed.ts";
import { csvCell, csvFile } from "./csv.ts";

// Task: A-16 (issue #22).

describe("csv", () => {
  it("quotes every cell and neutralises formulas", () => {
    expect(csvCell("plain")).toBe('"plain"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell("=SUM(A1)")).toBe('"\'=SUM(A1)"');
    expect(csvCell("+1")).toBe('"\'+1"');
    expect(csvCell("-1")).toBe('"\'-1"');
    expect(csvCell("@cmd")).toBe('"\'@cmd"');
    expect(csvCell("\tx")).toBe('"\'\tx"');
    expect(csvCell(400n)).toBe('"400"');
    expect(csvCell(null)).toBe('""');
    expect(csvFile(["a", "b"], [["1", "=2"]])).toBe('\uFEFF"a","b"\r\n"1","\'=2"\r\n');
  });
});

describe("exports", () => {
  it("payments.csv totals match the indexed payments", async () => {
    const t = testApp();
    const res = await t.as("finance", {
      method: "GET",
      url: `/v1/orgs/${SEED_CONTRACT}/exports/payments.csv`,
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe("text/csv; charset=utf-8");
    const lines = res.body.replace("\uFEFF", "").trim().split("\r\n");
    expect(lines[0]).toBe('"paid_at","po_id","delivery","to","amount","tx_hash"');
    expect(lines).toHaveLength(2);
    const total = lines
      .slice(1)
      .reduce((sum, l) => sum + BigInt(l.split(",")[4]?.replaceAll('"', "") ?? "0"), 0n);
    expect(total).toBe(400n);
  });

  it("budgets.csv carries the four balances and the private name for members", async () => {
    const t = testApp();
    const res = await t.as("admin", {
      method: "GET",
      url: `/v1/orgs/${SEED_CONTRACT}/exports/budgets.csv`,
    });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('"1","Science","10000","7600","2000","400","true"');
  });

  it("order parties and outsiders cannot export", async () => {
    const t = testApp();
    expect(
      (
        await t.as("seller", {
          method: "GET",
          url: `/v1/orgs/${SEED_CONTRACT}/exports/payments.csv`,
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await t.as("outsider", {
          method: "GET",
          url: `/v1/orgs/${SEED_CONTRACT}/exports/payments.csv`,
        })
      ).statusCode,
    ).toBe(404);
  });
});
