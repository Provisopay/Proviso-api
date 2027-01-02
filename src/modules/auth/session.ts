import { randomBytes } from "node:crypto";
import { COOKIE_NAME, hashToken } from "../../plugins/session.ts";
import type { Clock } from "../../ports/index.ts";
import type { AuthRepo } from "./repo.ts";

// LOCKED. Task: A-03 (issue #3). Sessions: a random token in an HTTP-only, secure,
// same-site cookie; only its hash in the database. Reading the session on each request
// and the origin check live in src/plugins/session.ts.

export interface SessionOptions {
  repo: AuthRepo;
  clock: Clock;
  ttlSecs: number;
  /** Off only for plain-HTTP local development. */
  secure: boolean;
}

export interface NewSession {
  token: string;
  expiresAt: Date;
  cookie: string;
}

export function sessionCookie(token: string, maxAgeSecs: number, secure: boolean): string {
  const parts = [
    `${COOKIE_NAME}=${token}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    `Max-Age=${Math.max(0, Math.floor(maxAgeSecs))}`,
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

/** A cookie that removes the session from the browser. */
export function clearedCookie(secure: boolean): string {
  return sessionCookie("", 0, secure);
}

export async function startSession(opts: SessionOptions, userId: string): Promise<NewSession> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(opts.clock.now().getTime() + opts.ttlSecs * 1000);
  await opts.repo.insertSession({ tokenHash: hashToken(token), userId, expiresAt });
  return { token, expiresAt, cookie: sessionCookie(token, opts.ttlSecs, opts.secure) };
}

export async function endSession(opts: SessionOptions, token: string | undefined): Promise<void> {
  if (token !== undefined) await opts.repo.deleteSession(hashToken(token));
}

/** Ends every session of one user, for a lost wallet or a changed account. */
export async function endAllSessions(opts: SessionOptions, userId: string): Promise<void> {
  await opts.repo.deleteSessionsForUser(userId);
}
