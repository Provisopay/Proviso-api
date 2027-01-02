// LOCKED. Task: A-04 (issue #4). Design: ARCHITECTURE.md section 7.5.
//
// Who may see what. Members of an organization see its data; a seller or arbiter sees
// only the orders that name them; an auditor (A-17) reads everything in one
// organization; everyone else gets nothing. Deny is the default: a lookup that fails or
// a network that does not answer never grants access.

import { type ChainReader, ChainUnavailableError, ROLE_BITS, type Role } from "../ports/index.ts";

export type Access = "member" | "order_party" | "auditor" | "none";
export type { Role };

export interface AccessReader {
  /** Role bits from the indexed members table, 0 for nobody. */
  memberRoles(contractId: string, address: string): Promise<number>;
  /** The orders in which this address is the seller, payout, arbiter or pending arbiter. */
  orderPartyIds(contractId: string, address: string): Promise<bigint[]>;
  /** True when the user holds a live auditor grant on the organization. */
  isAuditor(contractId: string, userId: string, now: Date): Promise<boolean>;
}

export interface AccessOptions {
  reader: AccessReader;
  /** For a fresh check straight from the contract. */
  chain?: ChainReader;
  now: () => Date;
}

export interface Who {
  address: string;
  /** The signed-in user's id, for auditor grants. */
  userId?: string;
}

export function hasRole(bits: number, role: Role): boolean {
  return (bits & ROLE_BITS[role]) !== 0;
}

export function rolesOf(bits: number): Role[] {
  return (Object.keys(ROLE_BITS) as Role[]).filter((r) => hasRole(bits, r));
}

/**
 * Access to an organization as a whole. `fresh` asks the contract instead of the
 * indexed table for membership; if the network does not answer, the answer is "none".
 */
export async function accessFor(
  who: Who,
  contractId: string,
  opts: AccessOptions,
  fresh = false,
): Promise<Access> {
  try {
    const bits = fresh
      ? await freshRoles(opts, contractId, who.address)
      : await opts.reader.memberRoles(contractId, who.address);
    if (bits !== 0) return "member";
    if (
      who.userId !== undefined &&
      (await opts.reader.isAuditor(contractId, who.userId, opts.now()))
    ) {
      return "auditor";
    }
    const parties = await opts.reader.orderPartyIds(contractId, who.address);
    return parties.length > 0 ? "order_party" : "none";
  } catch {
    return "none";
  }
}

/** Access to one order. A party sees only the orders that name them. */
export async function orderAccess(
  who: Who,
  contractId: string,
  poId: bigint,
  opts: AccessOptions,
  fresh = false,
): Promise<Access> {
  try {
    const bits = fresh
      ? await freshRoles(opts, contractId, who.address)
      : await opts.reader.memberRoles(contractId, who.address);
    if (bits !== 0) return "member";
    if (
      who.userId !== undefined &&
      (await opts.reader.isAuditor(contractId, who.userId, opts.now()))
    ) {
      return "auditor";
    }
    const parties = await opts.reader.orderPartyIds(contractId, who.address);
    return parties.includes(poId) ? "order_party" : "none";
  } catch {
    return "none";
  }
}

/** Role bits read from the contract just now. Throws when the chain cannot be read. */
export async function freshRoles(
  opts: AccessOptions,
  contractId: string,
  address: string,
): Promise<number> {
  if (opts.chain === undefined) throw new ChainUnavailableError("no chain reader is configured");
  return opts.chain.memberRoles(contractId, address);
}

/** Roles the address holds in the organization, from the index. Empty for non-members. */
export async function memberRoles(
  who: Who,
  contractId: string,
  opts: AccessOptions,
): Promise<Role[]> {
  return rolesOf(await opts.reader.memberRoles(contractId, who.address));
}

export function canRead(access: Access): boolean {
  return access !== "none";
}

/** Only members change private data. Auditors and order parties read. */
export function canChange(access: Access): boolean {
  return access === "member";
}
