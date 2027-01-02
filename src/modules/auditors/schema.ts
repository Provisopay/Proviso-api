import { z } from "zod";
import { ACCOUNT } from "../../http.ts";

// Zod shapes for auditor access. Task: A-17.

export const grantRequest = z.object({
  address: z.string().regex(ACCOUNT, "a Stellar account address"),
  /** Days the grant lasts, 1 to 366. */
  days: z.number().int().min(1).max(366).default(90),
});

export const grantResponse = z.object({
  address: z.string(),
  expiresAt: z.string().datetime(),
  grantedBy: z.string(),
});

export const grantsResponse = z.object({ auditors: z.array(grantResponse) });
