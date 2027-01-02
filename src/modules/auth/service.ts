// Rules for auth. Task: A-03. Finds or creates the user behind an address.

import { randomUUID } from "node:crypto";
import type { User } from "../../db/memory.ts";
import type { AuthRepo } from "./repo.ts";

export async function userForAddress(repo: AuthRepo, address: string): Promise<User> {
  const existing = await repo.findUserByAddress(address);
  if (existing !== undefined) return existing;
  return repo.createUser({ id: randomUUID(), address, email: null, displayName: null });
}
