// Task: A-16. Plain formats for accounting software. Amounts stay whole-number strings
// in the token's smallest unit; the caller knows the token's decimals.

export function isoDate(date: Date): string {
  return date.toISOString();
}

export function shortAddress(address: string): string {
  return address;
}
