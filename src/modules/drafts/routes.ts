import type { FastifyInstance } from "fastify";
import { contractParam, forbidden, notFound, parse, sendError } from "../../http.ts";
import { type AccessOptions, hasRole } from "../../plugins/access.ts";
import { requireUser } from "../../plugins/session.ts";
import { requireMember, requireOrgAccess } from "../orgs/service.ts";
import type { DraftsRepo } from "./repo.ts";
import { draftRequest } from "./schema.ts";
import { createDraft, draftDetails } from "./service.ts";

// Private order drafts. Task: A-06.

export interface DraftsRoutesOptions {
  repo: DraftsRepo;
  access: AccessOptions;
}

export async function draftsRoutes(app: FastifyInstance, opts: DraftsRoutesOptions): Promise<void> {
  app.post("/orgs/:id/drafts", async (request, reply) => {
    try {
      const user = requireUser(request);
      const contractId = contractParam(request);
      requireMember(await requireOrgAccess(user, contractId, opts.access));
      const bits = await opts.access.reader.memberRoles(contractId, user.address);
      if (!hasRole(bits, "requester")) throw forbidden("Only a Requester can draft an order.");
      const body = parse(draftRequest, request.body);
      return reply
        .code(201)
        .send(await createDraft(opts.repo, contractId, body, user.id, opts.access.now()));
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get("/orgs/:id/drafts/:hash", async (request, reply) => {
    try {
      const user = requireUser(request);
      const contractId = contractParam(request);
      requireMember(await requireOrgAccess(user, contractId, opts.access));
      const hash = (request.params as { hash: string }).hash;
      if (!/^[0-9a-f]{64}$/.test(hash)) throw notFound();
      const draft = await opts.repo.byHash(contractId, hash);
      const metadata = draft === undefined ? undefined : draftDetails(draft);
      if (draft === undefined || metadata === undefined) throw notFound();
      return reply.send({
        id: draft.id,
        metadataHash: draft.metadataHash,
        salt: draft.salt,
        metadata,
      });
    } catch (error) {
      return sendError(reply, error);
    }
  });
}
