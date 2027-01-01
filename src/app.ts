import Fastify, { type FastifyInstance } from "fastify";
import { authRoutes } from "./modules/auth/routes.ts";
import { documentsRoutes } from "./modules/documents/routes.ts";
import { draftsRoutes } from "./modules/drafts/routes.ts";
import { exportsRoutes } from "./modules/exports/routes.ts";
import { ordersRoutes } from "./modules/orders/routes.ts";
import { orgsRoutes } from "./modules/orgs/routes.ts";
import { tasksRoutes } from "./modules/tasks/routes.ts";

export function buildApp(): FastifyInstance {
  // Logging stays off until private fields are filtered (A-01).
  const app = Fastify({ logger: false });

  app.register(
    async (v1) => {
      v1.get("/health", async () => ({ status: "ok" }));
      v1.register(authRoutes);
      v1.register(orgsRoutes);
      v1.register(draftsRoutes);
      v1.register(ordersRoutes);
      v1.register(documentsRoutes);
      v1.register(tasksRoutes);
      v1.register(exportsRoutes);
    },
    { prefix: "/v1" },
  );

  return app;
}
