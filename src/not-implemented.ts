import type { FastifyReply, FastifyRequest } from "fastify";

/** Scaffold handler. Replies 501 so an unfinished route never looks like it works. */
export function notImplemented(task: string) {
  return async (_request: FastifyRequest, reply: FastifyReply) =>
    reply.code(501).send({ error: "not_implemented", task });
}
