import type { FastifyInstance } from "fastify";
import { contractParam, parse, poParam, sendError } from "../../http.ts";
import type { AccessOptions } from "../../plugins/access.ts";
import { requireUser } from "../../plugins/session.ts";
import { requireOrderAccess, requireOrgAccess } from "../orgs/service.ts";
import { listOrders, type OrderReadOptions, orderDetailView } from "./read.ts";
import { listQuery } from "./schema.ts";
import { orderTimeline } from "./timeline.ts";

// Orders and their timeline. Task: A-10.

export interface OrdersRoutesOptions extends OrderReadOptions {
  access: AccessOptions;
  network: "testnet" | "local";
}

export async function ordersRoutes(app: FastifyInstance, opts: OrdersRoutesOptions): Promise<void> {
  app.get("/orgs/:id/orders", async (request, reply) => {
    try {
      const user = requireUser(request);
      const contractId = contractParam(request);
      const access = await requireOrgAccess(user, contractId, opts.access);
      const { status } = parse(listQuery, request.query);
      return reply.send({
        orders: await listOrders(opts, contractId, access, user.address, status),
      });
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get("/orgs/:id/orders/:po", async (request, reply) => {
    try {
      const user = requireUser(request);
      const contractId = contractParam(request);
      const poId = poParam(request);
      const access = await requireOrderAccess(user, contractId, poId, opts.access);
      return reply.send(await orderDetailView(opts, contractId, poId, access));
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get("/orgs/:id/orders/:po/timeline", async (request, reply) => {
    try {
      const user = requireUser(request);
      const contractId = contractParam(request);
      const poId = poParam(request);
      await requireOrderAccess(user, contractId, poId, opts.access);
      return reply.send({
        timeline: await orderTimeline(opts.repo, contractId, poId, opts.network),
      });
    } catch (error) {
      return sendError(reply, error);
    }
  });
}
