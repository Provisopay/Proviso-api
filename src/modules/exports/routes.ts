import type { FastifyInstance } from "fastify";
import { notImplemented } from "../../not-implemented.ts";

// Payment exports. Task: A-16.

export async function exportsRoutes(app: FastifyInstance): Promise<void> {
  app.get("/orgs/:id/exports/payments.csv", notImplemented("A-16"));
}
