// Task: A-16 (issue #22). CSV that spreadsheets open safely. A cell that starts with
// =, +, -, @ or a tab or carriage return could run as a formula, so it is prefixed with
// a single quote. Every cell is quoted; quotes are doubled.

const FORMULA_START = /^[=+\-@\t\r]/;

export function csvCell(value: string | number | bigint | boolean | null | undefined): string {
  if (value === null || value === undefined) return '""';
  let text = typeof value === "string" ? value : String(value);
  if (FORMULA_START.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

export function csvLine(cells: (string | number | bigint | boolean | null | undefined)[]): string {
  return cells.map(csvCell).join(",");
}

/** Rows to a file: header first, CRLF line ends, UTF-8 byte order mark for Excel. */
export function csvFile(
  header: string[],
  rows: (string | number | bigint | boolean | null | undefined)[][],
): string {
  return `\uFEFF${[csvLine(header), ...rows.map(csvLine)].join("\r\n")}\r\n`;
}
