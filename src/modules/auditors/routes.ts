import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { badRequest, contractParam, forbidden, notFound, parse, sendError } from "../../http.ts";
import { type AccessOptions, freshRoles, hasRole } from "../../plugins/access.ts";
import { requireUser } from "../../plugins/session.ts";
import { requireMember, requireOrgAccess } from "../orgs/service.ts";
import type { AuditorsRepo } from "./repo.ts";
import { grantRequest } from "./schema.ts";

// Task: A-17 (issue #23). Read-only auditor access: an Admin, checked fresh against the
// contract, grants an outside wallet the right to read one organization until a date.
// Auditors read through the same routes as members; every changing route requires a
// member, so an auditor can change nothing.

export interface AuditorsRoutesOptions {
  repo: AuditorsRepo;
  access: AccessOptions;
}

export async function auditorsRoutes(
  app: FastifyInstance,
  opts: AuditorsRoutesOptions,
): Promise<void> {
  async function requireAdmin(
    request: Parameters<typeof requireUser>[0],
  ): Promise<{ userId: string; contractId: string }> {
    const user = requireUser(request);
    const contractId = contractParam(request);
    requireMember(await requireOrgAccess(user, contractId, opts.access, true));
    // The contract, not the index, says whether the caller is an Admin right now.
    const bits = await freshRoles(opts.access, contractId, user.address);
    if (!hasRole(bits, "admin")) throw forbidden("Only an Admin can manage auditors.");
    return { userId: user.id, contractId };
  }

  app.get("/orgs/:id/auditors", async (request, reply) => {
    try {
      const { contractId } = await requireAdmin(request);
      const grants = await opts.repo.list(contractId);
      const users = new Map<string, string>();
      for (const g of grants) users.set(g.grantedBy, g.grantedBy);
      return reply.send({
        auditors: grants.map((g) => ({
          address: g.address,
          expiresAt: g.expiresAt.toISOString(),
          grantedBy: g.grantedBy,
        })),
      });
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.post("/orgs/:id/auditors", async (request, reply) => {
    try {
      const { userId, contractId } = await requireAdmin(request);
      const { address, days } = parse(grantRequest, request.body);
      if ((await opts.access.reader.memberRoles(contractId, address)) !== 0) {
        throw badRequest(
          "Members already see the organization. Auditor access is for outside wallets.",
        );
      }
      const user =
        (await opts.repo.userByAddress(address)) ??
        (await opts.repo.createUser({ id: randomUUID(), address, email: null, displayName: null }));
      const now = opts.access.now();
      const expiresAt = new Date(now.getTime() + days * 86_400_000);
      await opts.repo.upsert({
        contractId,
        userId: user.id,
        grantedBy: userId,
        expiresAt,
        createdAt: now,
      });
      return reply
        .code(201)
        .send({ address, expiresAt: expiresAt.toISOString(), grantedBy: userId });
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.delete("/orgs/:id/auditors/:address", async (request, reply) => {
    try {
      const { contractId } = await requireAdmin(request);
      const address = (request.params as { address: string }).address;
      const user = await opts.repo.userByAddress(address);
      if (user === undefined || !(await opts.repo.remove(contractId, user.id))) throw notFound();
      return reply.code(204).send();
    } catch (error) {
      return sendError(reply, error);
    }
  });
}
