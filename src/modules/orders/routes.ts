import type { FastifyInstance } from "fastify";
import { notImplemented } from "../../not-implemented.ts";

// Read-only orders and timeline. Task: A-10.

export async function ordersRoutes(app: FastifyInstance): Promise<void> {
  app.get("/orgs/:id/orders", notImplemented("A-10"));
  app.get("/orgs/:id/orders/:po", notImplemented("A-10"));
  app.get("/orgs/:id/orders/:po/timeline", notImplemented("A-10"));
}
