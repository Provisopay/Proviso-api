import type { FastifyInstance } from "fastify";
import { notImplemented } from "../../not-implemented.ts";

// Work waiting for the signed-in user. Task: A-11.

export async function tasksRoutes(app: FastifyInstance): Promise<void> {
  app.get("/me/tasks", notImplemented("A-11"));
}
