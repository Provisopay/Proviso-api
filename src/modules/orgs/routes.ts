import type { FastifyInstance } from "fastify";
import { notImplemented } from "../../not-implemented.ts";

// Register and read organizations and budgets. Task: A-05.

export async function orgsRoutes(app: FastifyInstance): Promise<void> {
  app.post("/orgs", notImplemented("A-05"));
  app.get("/orgs/:id", notImplemented("A-05"));
  app.get("/orgs/:id/budgets", notImplemented("A-05"));
}
