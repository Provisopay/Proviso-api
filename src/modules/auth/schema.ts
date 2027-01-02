import { z } from "zod";
import { ACCOUNT } from "../../http.ts";

// Zod request and response shapes for auth. Task: A-03.

export const challengeRequest = z.object({
  address: z.string().regex(ACCOUNT, "a Stellar account address"),
});

export const challengeResponse = z.object({
  challenge: z.string(),
  expiresAt: z.string().datetime(),
});

export const tokenRequest = z.object({
  challenge: z.string().min(1).max(2000),
  /** The wallet's signed form of the challenge. Opaque to the API; the verifier reads it. */
  signed: z.string().min(1).max(20_000),
});

export const meResponse = z.object({
  address: z.string(),
  displayName: z.string().nullable(),
  email: z.string().nullable(),
});
