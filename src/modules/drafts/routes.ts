import type { FastifyInstance } from "fastify";
import { notImplemented } from "../../not-implemented.ts";

// Private order details before and after submission. Task: A-06.

export async function draftsRoutes(app: FastifyInstance): Promise<void> {
  app.post("/orgs/:id/drafts", notImplemented("A-06"));
}
