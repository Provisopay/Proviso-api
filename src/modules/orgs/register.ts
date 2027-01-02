import { badRequest, forbidden, unavailable } from "../../http.ts";
import type { ChainReader } from "../../ports/index.ts";
import { ChainUnavailableError } from "../../ports/index.ts";
import type { OrgsRepo } from "./repo.ts";

// Task: A-05 (issue #5). Registering an organization means: the contract at that
// address runs a published release of the org contract, the caller is an Admin on it
// right now, and nobody registered it before. The indexer then follows its events.

export interface RegisterOptions {
  repo: OrgsRepo;
  chain: ChainReader;
  knownCodeHashes: readonly string[];
  /** Tells the indexer to follow the contract. Writes the chain-derived `orgs` row. */
  follow(contractId: string, token: string, codeHash: string): Promise<void>;
  now(): Date;
}

export interface RegisterInput {
  contractId: string;
  name: string;
  caller: { userId: string; address: string };
}

export async function registerOrg(opts: RegisterOptions, input: RegisterInput): Promise<void> {
  if (opts.knownCodeHashes.length === 0) {
    throw unavailable("No contract release is configured for registration yet.");
  }
  let codeHash: string | null;
  let roles: number;
  let token: string;
  try {
    codeHash = await opts.chain.codeHash(input.contractId);
    if (codeHash === null) throw badRequest("There is no contract at that address.");
    if (!opts.knownCodeHashes.includes(codeHash)) {
      throw badRequest(
        "That contract is not a published release of the Proviso organization contract.",
      );
    }
    roles = await opts.chain.memberRoles(input.contractId, input.caller.address);
    token = await opts.chain.token(input.contractId);
  } catch (error) {
    if (error instanceof ChainUnavailableError)
      throw unavailable("The network did not answer. Try again in a moment.");
    throw error;
  }
  if ((roles & 1) === 0) throw forbidden("Only an Admin of the contract can register it.");
  const existing = await opts.repo.profile(input.contractId);
  if (existing !== undefined) {
    // A profile without an org row is an earlier attempt that failed before the indexer
    // began following. Finish it; otherwise it is a repeat.
    if ((await opts.repo.org(input.contractId)) !== undefined) {
      throw badRequest("This organization is already registered.");
    }
    await opts.follow(input.contractId, token, codeHash);
    return;
  }
  try {
    await opts.repo.createProfile({
      contractId: input.contractId,
      name: input.name,
      registeredBy: input.caller.userId,
      createdAt: opts.now(),
    });
  } catch (error) {
    // Two registrations at once: the second loses on the primary key.
    if ((await opts.repo.profile(input.contractId)) !== undefined) {
      throw badRequest("This organization is already registered.");
    }
    throw error;
  }
  await opts.follow(input.contractId, token, codeHash);
}
