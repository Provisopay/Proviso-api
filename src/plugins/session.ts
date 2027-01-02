import { createHash } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Session, User } from "../db/memory.ts";
import { HttpError, unauthorized } from "../http.ts";
import type { Clock } from "../ports/index.ts";

// Task: A-03 (issue #3). Who is signed in, from the session cookie, on every request.
// The cookie holds a random token; the database holds only its hash. A session never
// authorizes a contract action: those need the wallet's own signature.

export const COOKIE_NAME = "proviso_session";

export interface SessionUser {
  id: string;
  address: string;
}

export interface SessionReader {
  findSession(tokenHash: string): Promise<(Session & { user: User }) | undefined>;
}

declare module "fastify" {
  interface FastifyRequest {
    user: SessionUser | null;
  }
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function readCookie(header: string | undefined, name: string): string | undefined {
  if (header === undefined) return undefined;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return undefined;
}

/** Methods that change data. Every one of them must come from the web app's origin. */
const CHANGING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export interface SessionPluginOptions {
  sessions: SessionReader;
  clock: Clock;
  webOrigin: string;
}

export function registerSession(app: FastifyInstance, opts: SessionPluginOptions): void {
  app.decorateRequest("user", null);

  app.addHook("onRequest", async (request, reply) => {
    if (CHANGING.has(request.method)) {
      const origin = request.headers.origin;
      if (origin === undefined || origin !== opts.webOrigin) {
        // A missing Origin is treated like a wrong one: browsers send it on every
        // cross-site change, and the web app always sends it.
        return reply
          .code(403)
          .send({ error: "bad_origin", message: "This request did not come from the app." });
      }
    }
    const token = readCookie(request.headers.cookie, COOKIE_NAME);
    if (token === undefined || !/^[A-Za-z0-9_-]{20,}$/.test(token)) return;
    const session = await opts.sessions.findSession(hashToken(token));
    if (session === undefined) return;
    if (session.expiresAt.getTime() <= opts.clock.now().getTime()) return;
    request.user = { id: session.user.id, address: session.user.address };
  });
}

/** The signed-in user, or a 401. */
export function requireUser(request: FastifyRequest): SessionUser {
  if (request.user === null) throw unauthorized();
  return request.user;
}

export { HttpError };
