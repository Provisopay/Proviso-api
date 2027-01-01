import type { FastifyInstance } from "fastify";
import { notImplemented } from "../../not-implemented.ts";

// SEP-10 wallet sign-in. LOCKED. Task: A-03.

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.post("/auth/challenge", notImplemented("A-03"));
  app.post("/auth/token", notImplemented("A-03"));
}
