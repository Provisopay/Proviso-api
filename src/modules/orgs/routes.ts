import type { FastifyInstance } from "fastify";
import { contractParam, forbidden, parse, sendError } from "../../http.ts";
import { type AccessOptions, memberRoles } from "../../plugins/access.ts";
import { requireUser } from "../../plugins/session.ts";
import { budgetViews, canNameBudgets, orgView, storeBudgetName } from "./read.ts";
import { type RegisterOptions, registerOrg } from "./register.ts";
import type { OrgsRepo } from "./repo.ts";
import { budgetNameRequest, registerRequest } from "./schema.ts";
import { requireOrgAccess } from "./service.ts";

// Register and read organizations and budgets. Tasks: A-05, A-10.

export interface OrgsRoutesOptions {
  repo: OrgsRepo;
  access: AccessOptions;
  register: RegisterOptions;
}

export async function orgsRoutes(app: FastifyInstance, opts: OrgsRoutesOptions): Promise<void> {
  app.post("/orgs", async (request, reply) => {
    try {
      const user = requireUser(request);
      const body = parse(registerRequest, request.body);
      await registerOrg(opts.register, {
        contractId: body.contractId,
        name: body.name,
        caller: { userId: user.id, address: user.address },
      });
      return reply.code(201).send({ contractId: body.contractId });
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get("/orgs/:id", async (request, reply) => {
    try {
      const user = requireUser(request);
      const contractId = contractParam(request);
      const access = await requireOrgAccess(user, contractId, opts.access);
      const roles =
        access === "member"
          ? await memberRoles({ address: user.address }, contractId, opts.access)
          : [];
      return reply.send(await orgView(opts.repo, contractId, access, roles));
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get("/orgs/:id/budgets", async (request, reply) => {
    try {
      const user = requireUser(request);
      const contractId = contractParam(request);
      const access = await requireOrgAccess(user, contractId, opts.access);
      return reply.send(await budgetViews(opts.repo, contractId, access));
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/orgs/:id/budget-names", async (request, reply) => {
    try {
      const user = requireUser(request);
      const contractId = contractParam(request);
      await requireOrgAccess(user, contractId, opts.access);
      const bits = await opts.access.reader.memberRoles(contractId, user.address);
      if (!canNameBudgets(bits)) throw forbidden("Only Finance or an Admin can name budgets.");
      const { name } = parse(budgetNameRequest, request.body);
      return reply
        .code(201)
        .send(
          await storeBudgetName(
            opts.repo,
            contractId,
            name,
            { address: user.address, userId: user.id },
            opts.access.now(),
          ),
        );
    } catch (error) {
      return sendError(reply, error);
    }
  });
}
