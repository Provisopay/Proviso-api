// LOCKED. Task: A-04. Design: ARCHITECTURE.md section 7.5.

export type Access = "member" | "order_party" | "none";

/** Denies everyone until A-04 is built. */
export async function accessFor(_address: string, _contractId: string): Promise<Access> {
  return "none";
}
