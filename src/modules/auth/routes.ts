import type { FastifyInstance } from "fastify";
import { parse, sendError } from "../../http.ts";
import { COOKIE_NAME, readCookie, requireUser } from "../../plugins/session.ts";
import { type ChallengeOptions, createChallenge, redeemChallenge } from "./challenge.ts";
import { challengeRequest, tokenRequest } from "./schema.ts";
import { userForAddress } from "./service.ts";
import { clearedCookie, endSession, type SessionOptions, startSession } from "./session.ts";

// SEP-10 wallet sign-in. LOCKED. Task: A-03.

export interface AuthRoutesOptions {
  challenge: ChallengeOptions;
  session: SessionOptions;
}

export async function authRoutes(app: FastifyInstance, opts: AuthRoutesOptions): Promise<void> {
  app.post("/auth/challenge", async (request, reply) => {
    try {
      const { address } = parse(challengeRequest, request.body);
      const challenge = await createChallenge(opts.challenge, address);
      return reply.send({
        challenge: challenge.challenge,
        expiresAt: challenge.expiresAt.toISOString(),
      });
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/auth/token", async (request, reply) => {
    try {
      const { challenge, signed } = parse(tokenRequest, request.body);
      const address = await redeemChallenge(opts.challenge, challenge, signed);
      const user = await userForAddress(opts.session.repo, address);
      const session = await startSession(opts.session, user.id);
      return reply
        .header("set-cookie", session.cookie)
        .send({ address, expiresAt: session.expiresAt.toISOString() });
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/auth/logout", async (request, reply) => {
    await endSession(opts.session, readCookie(request.headers.cookie, COOKIE_NAME));
    return reply.header("set-cookie", clearedCookie(opts.session.secure)).code(204).send();
  });

  app.get("/auth/me", async (request, reply) => {
    try {
      const user = requireUser(request);
      const row = await opts.session.repo.findUserById(user.id);
      return reply.send({
        address: user.address,
        displayName: row?.displayName ?? null,
        email: row?.email ?? null,
      });
    } catch (error) {
      return sendError(reply, error);
    }
  });
}
