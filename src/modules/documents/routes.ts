import type { FastifyInstance } from "fastify";
import { contractParam, notFound, parse, sendError } from "../../http.ts";
import type { AccessOptions } from "../../plugins/access.ts";
import { requireUser } from "../../plugins/session.ts";
import type { FileStore, Scanner } from "../../ports/index.ts";
import { requireMember, requireOrgAccess } from "../orgs/service.ts";
import { documentLink } from "./links.ts";
import type { DocumentsRepo } from "./repo.ts";
import { uploadQuery } from "./schema.ts";
import { uploadDocument } from "./upload.ts";

// Upload documents and issue short-lived links. Task: A-07.

export interface DocumentsRoutesOptions {
  repo: DocumentsRepo;
  files: FileStore;
  scanner: Scanner;
  access: AccessOptions;
  maxBytes: number;
}

export async function documentsRoutes(
  app: FastifyInstance,
  opts: DocumentsRoutesOptions,
): Promise<void> {
  // The body is the file itself, whatever content type the client claims.
  app.addContentTypeParser("*", { parseAs: "buffer" }, (_req, body, done) => done(null, body));
  app.addContentTypeParser("application/octet-stream", { parseAs: "buffer" }, (_req, body, done) =>
    done(null, body),
  );

  app.post("/orgs/:id/documents", async (request, reply) => {
    try {
      const user = requireUser(request);
      const contractId = contractParam(request);
      requireMember(await requireOrgAccess(user, contractId, opts.access));
      const { kind } = parse(uploadQuery, request.query);
      const body = request.body;
      const bytes = Buffer.isBuffer(body) ? new Uint8Array(body) : new Uint8Array();
      const uploaded = await uploadDocument(
        {
          repo: opts.repo,
          files: opts.files,
          scanner: opts.scanner,
          maxBytes: opts.maxBytes,
          now: opts.access.now,
        },
        { contractId, kind, bytes, uploadedBy: user.id },
      );
      return reply.code(201).send(uploaded);
    } catch (error) {
      return sendError(reply, error);
    }
  });

  app.get("/orgs/:id/documents/:doc/url", async (request, reply) => {
    try {
      const user = requireUser(request);
      const contractId = contractParam(request);
      const id = (request.params as { doc: string }).doc;
      if (!/^[0-9a-f-]{36}$/.test(id)) throw notFound();
      const link = await documentLink(
        { repo: opts.repo, files: opts.files, access: opts.access },
        user,
        contractId,
        id,
      );
      return reply.send({
        url: link.url,
        expiresAt: link.expiresAt.toISOString(),
        sha256: link.sha256,
      });
    } catch (error) {
      return sendError(reply, error);
    }
  });
}
