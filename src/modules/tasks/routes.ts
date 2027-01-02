import type { FastifyInstance } from "fastify";
import { sendError } from "../../http.ts";
import { requireUser } from "../../plugins/session.ts";
import { type TasksOptions, tasksFor } from "./service.ts";

// Tasks for the signed-in user. Task: A-11.

export async function tasksRoutes(app: FastifyInstance, opts: TasksOptions): Promise<void> {
  app.get("/me/tasks", async (request, reply) => {
    try {
      const user = requireUser(request);
      return reply.send({
        tasks: await tasksFor(opts, { address: user.address, userId: user.id }),
      });
    } catch (error) {
      return sendError(reply, error);
    }
  });
}
