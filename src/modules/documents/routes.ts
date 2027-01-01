import type { FastifyInstance } from "fastify";
import { notImplemented } from "../../not-implemented.ts";

// Private files and short-lived links. Task: A-07.

export async function documentsRoutes(app: FastifyInstance): Promise<void> {
  app.post("/orgs/:id/documents", notImplemented("A-07"));
  app.get("/orgs/:id/documents/:doc/url", notImplemented("A-07"));
}
