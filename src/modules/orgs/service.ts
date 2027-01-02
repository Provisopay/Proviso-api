// Rules for organizations. Tasks: A-05, A-10. The checks every org route shares.

import { HttpError, notFound } from "../../http.ts";
import { type Access, type AccessOptions, accessFor, orderAccess } from "../../plugins/access.ts";
import type { SessionUser } from "../../plugins/session.ts";

/** Org access for the signed-in user, or a 404 that does not confirm the org exists. */
export async function requireOrgAccess(
  user: SessionUser,
  contractId: string,
  opts: AccessOptions,
  fresh = false,
): Promise<Exclude<Access, "none">> {
  const access = await accessFor(
    { address: user.address, userId: user.id },
    contractId,
    opts,
    fresh,
  );
  if (access === "none") throw notFound();
  return access;
}

export async function requireOrderAccess(
  user: SessionUser,
  contractId: string,
  poId: bigint,
  opts: AccessOptions,
  fresh = false,
): Promise<Exclude<Access, "none">> {
  const access = await orderAccess(
    { address: user.address, userId: user.id },
    contractId,
    poId,
    opts,
    fresh,
  );
  if (access === "none") throw notFound();
  return access;
}

export function requireMember(access: Access): void {
  if (access !== "member")
    throw new HttpError(403, "forbidden", "Only members of the organization can do that.");
}
