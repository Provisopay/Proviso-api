import { createHash, randomBytes } from "node:crypto";
import { ACCOUNT, badRequest, forbidden } from "../../http.ts";
import type { Clock, WalletVerifier } from "../../ports/index.ts";
import type { AuthRepo } from "./repo.ts";

// LOCKED. Task: A-03 (issue #2). Sign-in challenges in the shape SEP-10 needs: bound to
// this site and network, random, short-lived and usable once. The wallet signature is
// checked by the `WalletVerifier` port, whose real version speaks SEP-10 with the Stellar
// SDK; this file owns everything else: expiry, single use, site and address binding.

export const CHALLENGE_TTL_SECS = 300;

export interface ChallengeOptions {
  repo: AuthRepo;
  clock: Clock;
  wallet: WalletVerifier;
  homeDomain: string;
  network: string;
}

export interface Challenge {
  /** The text the wallet signs. Carries the site, the network, the nonce and the address. */
  challenge: string;
  expiresAt: Date;
}

function hashNonce(nonce: string): string {
  return createHash("sha256").update(nonce).digest("hex");
}

/** Reads the parts of a challenge back out. Returns undefined for anything malformed. */
export function parseChallenge(
  text: string,
): { homeDomain: string; network: string; nonce: string; address: string } | undefined {
  const parts = text.split("\n");
  if (parts.length !== 5 || parts[0] !== "proviso-auth-v1") return undefined;
  const [, homeDomain, network, nonce, address] = parts as [string, string, string, string, string];
  if (!/^[a-f0-9]{64}$/.test(nonce) || !ACCOUNT.test(address)) return undefined;
  return { homeDomain, network, nonce, address };
}

export async function createChallenge(opts: ChallengeOptions, address: string): Promise<Challenge> {
  if (!ACCOUNT.test(address)) throw badRequest("Enter a Stellar account address starting with G.");
  const nonce = randomBytes(32).toString("hex");
  const now = opts.clock.now();
  const expiresAt = new Date(now.getTime() + CHALLENGE_TTL_SECS * 1000);
  await opts.repo.insertChallenge({
    nonceHash: hashNonce(nonce),
    address,
    expiresAt,
    usedAt: null,
  });
  return {
    challenge: ["proviso-auth-v1", opts.homeDomain, opts.network, nonce, address].join("\n"),
    expiresAt,
  };
}

/**
 * Checks a signed challenge and returns the address it proves. Fails on a wrong site or
 * network, an expired, unknown or already used challenge, or a signature by anyone but
 * the address the challenge was issued for.
 */
export async function redeemChallenge(
  opts: ChallengeOptions,
  challenge: string,
  signed: string,
): Promise<string> {
  const parsed = parseChallenge(challenge);
  if (parsed === undefined) throw badRequest("This is not a sign-in challenge from this site.");
  if (parsed.homeDomain !== opts.homeDomain || parsed.network !== opts.network) {
    throw forbidden("This challenge was issued for another site or network.");
  }
  const signer = await opts.wallet.verify(challenge, signed);
  if (signer === null || signer !== parsed.address) {
    throw forbidden("The signature does not match the address that asked to sign in.");
  }
  // Consume last, so a bad signature never burns a live challenge for the real wallet.
  const record = await opts.repo.consumeChallenge(hashNonce(parsed.nonce), opts.clock.now());
  if (record === undefined || record.address !== parsed.address) {
    throw forbidden("This challenge has expired or was already used. Ask for a new one.");
  }
  return parsed.address;
}
