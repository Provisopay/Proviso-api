import type { FastifyInstance } from "fastify";
import { contractParam, sendError } from "../../http.ts";
import type { AccessOptions } from "../../plugins/access.ts";
import { requireUser } from "../../plugins/session.ts";
import type { OrdersRepo } from "../orders/repo.ts";
import type { OrgsRepo } from "../orgs/repo.ts";
import { requireMember, requireOrgAccess } from "../orgs/service.ts";
import { budgetsCsv, paymentsCsv } from "./service.ts";

// CSV exports. Task: A-16. Members and auditors only: order parties see single orders.

export interface ExportsRoutesOptions {
  orders: OrdersRepo;
  orgs: OrgsRepo;
  access: AccessOptions;
}

export async function exportsRoutes(
  app: FastifyInstance,
  opts: ExportsRoutesOptions,
): Promise<void> {
  app.get("/orgs/:id/exports/payments.csv", async (request, reply) => {
    try {
      const user = requireUser(request);
      const contractId = contractParam(request);
      const access = await requireOrgAccess(user, contractId, opts.access);
      if (access === "order_party") requireMember(access);
      return reply
        .header("content-type", "text/csv; charset=utf-8")
        .header("content-disposition", 'attachment; filename="payments.csv"')
        .send(await paymentsCsv(opts.orders, contractId));
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get("/orgs/:id/exports/budgets.csv", async (request, reply) => {
    try {
      const user = requireUser(request);
      const contractId = contractParam(request);
      const access = await requireOrgAccess(user, contractId, opts.access);
      if (access === "order_party") requireMember(access);
      return reply
        .header("content-type", "text/csv; charset=utf-8")
        .header("content-disposition", 'attachment; filename="budgets.csv"')
        .send(await budgetsCsv(opts.orgs, contractId, access));
    } catch (error) {
      return sendError(reply, error);
    }
  });
}
