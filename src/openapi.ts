import { z } from "zod";
import { grantRequest, grantResponse, grantsResponse } from "./modules/auditors/schema.ts";
import {
  challengeRequest,
  challengeResponse,
  meResponse,
  tokenRequest,
} from "./modules/auth/schema.ts";
import { documentResponse, linkResponse, uploadQuery } from "./modules/documents/schema.ts";
import { draftRequest, draftResponse } from "./modules/drafts/schema.ts";
import {
  listQuery,
  orderDetail,
  ordersResponse,
  timelineResponse,
} from "./modules/orders/schema.ts";
import {
  budgetNameRequest,
  budgetNameResponse,
  budgetsResponse,
  orgResponse,
  registerRequest,
} from "./modules/orgs/schema.ts";
import { tasksResponse } from "./modules/tasks/schema.ts";

// Task: A-13 (issue #18). The API description, generated from the same Zod schemas the
// routes validate with, so it cannot drift from them. `pnpm openapi` writes
// openapi.json; `pnpm openapi:check` fails when the file is out of date.

const errorResponse = z.object({ error: z.string(), message: z.string() });

function schema(s: z.ZodType): unknown {
  const json = z.toJSONSchema(s, { target: "draft-2020-12", unrepresentable: "any" }) as Record<
    string,
    unknown
  >;
  delete json.$schema;
  return json;
}

function jsonBody(s: z.ZodType) {
  return { required: true, content: { "application/json": { schema: schema(s) } } };
}

function ok(s: z.ZodType, description = "OK") {
  return { description, content: { "application/json": { schema: schema(s) } } };
}

const errors = {
  "400": {
    description: "The input is wrong. `message` says which fields.",
    content: { "application/json": { schema: schema(errorResponse) } },
  },
  "401": { description: "Sign in first." },
  "403": { description: "Signed in, but not allowed." },
  "404": { description: "Not found, or not allowed to know whether it exists." },
  "503": { description: "A dependency did not answer. Try again." },
};

const orgId = {
  name: "id",
  in: "path",
  required: true,
  schema: { type: "string", pattern: "^C[A-Z2-7]{55}$" },
  description: "The organization's contract address.",
};
const poId = {
  name: "po",
  in: "path",
  required: true,
  schema: { type: "string", pattern: "^[1-9][0-9]{0,19}$" },
  description: "The order id as a decimal string.",
};

export function openapiDocument(): Record<string, unknown> {
  return {
    openapi: "3.1.0",
    info: {
      title: "Proviso API",
      version: "0.1.0",
      description:
        "Private data and indexed copies of on-chain data for Proviso organizations. No route moves money or accepts a private key; contract actions are signed in the user's wallet through proviso-sdk. Amounts and ids are decimal strings.",
    },
    servers: [{ url: "/v1" }],
    components: {
      securitySchemes: {
        session: {
          type: "apiKey",
          in: "cookie",
          name: "proviso_session",
          description: "Set by POST /auth/token. HTTP-only, same-site.",
        },
      },
    },
    security: [{ session: [] }],
    paths: {
      "/health": {
        get: {
          summary: "Liveness",
          security: [],
          responses: { "200": ok(z.object({ status: z.literal("ok") })) },
        },
      },
      "/auth/challenge": {
        post: {
          summary: "Start wallet sign-in",
          security: [],
          requestBody: jsonBody(challengeRequest),
          responses: { "200": ok(challengeResponse), "400": errors["400"] },
        },
      },
      "/auth/token": {
        post: {
          summary: "Finish wallet sign-in",
          security: [],
          requestBody: jsonBody(tokenRequest),
          responses: {
            "200": ok(
              z.object({ address: z.string(), expiresAt: z.string() }),
              "Sets the session cookie.",
            ),
            "400": errors["400"],
            "403": errors["403"],
          },
        },
      },
      "/auth/logout": {
        post: {
          summary: "End the session",
          responses: { "204": { description: "Cookie cleared." } },
        },
      },
      "/auth/me": {
        get: {
          summary: "The signed-in user",
          responses: { "200": ok(meResponse), "401": errors["401"] },
        },
      },
      "/orgs": {
        post: {
          summary: "Register an organization",
          description:
            "The contract must run a published release and the caller must be one of its Admins right now.",
          requestBody: jsonBody(registerRequest),
          responses: { "201": ok(z.object({ contractId: z.string() })), ...errors },
        },
      },
      "/orgs/{id}": {
        get: {
          summary: "An organization",
          parameters: [orgId],
          responses: { "200": ok(orgResponse), "401": errors["401"], "404": errors["404"] },
        },
      },
      "/orgs/{id}/budgets": {
        get: {
          summary: "Budgets with balances",
          parameters: [orgId],
          responses: { "200": ok(budgetsResponse), "401": errors["401"], "404": errors["404"] },
        },
      },
      "/orgs/{id}/budget-names": {
        post: {
          summary: "Store a private budget name",
          parameters: [orgId],
          requestBody: jsonBody(budgetNameRequest),
          responses: { "201": ok(budgetNameResponse), ...errors },
        },
      },
      "/orgs/{id}/drafts": {
        post: {
          summary: "Store private order details",
          parameters: [orgId],
          requestBody: jsonBody(draftRequest),
          responses: { "201": ok(draftResponse), ...errors },
        },
      },
      "/orgs/{id}/drafts/{hash}": {
        get: {
          summary: "Details behind a metadata hash",
          parameters: [
            orgId,
            {
              name: "hash",
              in: "path",
              required: true,
              schema: { type: "string", pattern: "^[0-9a-f]{64}$" },
            },
          ],
          responses: {
            "200": ok(draftResponse),
            "401": errors["401"],
            "403": errors["403"],
            "404": errors["404"],
          },
        },
      },
      "/orgs/{id}/orders": {
        get: {
          summary: "Orders",
          parameters: [
            orgId,
            { name: "status", in: "query", schema: schema(listQuery.shape.status) },
          ],
          responses: {
            "200": ok(ordersResponse),
            "400": errors["400"],
            "401": errors["401"],
            "404": errors["404"],
          },
        },
      },
      "/orgs/{id}/orders/{po}": {
        get: {
          summary: "One order",
          parameters: [orgId, poId],
          responses: { "200": ok(orderDetail), "401": errors["401"], "404": errors["404"] },
        },
      },
      "/orgs/{id}/orders/{po}/timeline": {
        get: {
          summary: "The order's history",
          parameters: [orgId, poId],
          responses: { "200": ok(timelineResponse), "401": errors["401"], "404": errors["404"] },
        },
      },
      "/orgs/{id}/documents": {
        post: {
          summary: "Upload a private document",
          description: "The body is the file. PDF, PNG and JPEG only, decided by content.",
          parameters: [
            orgId,
            { name: "kind", in: "query", schema: schema(uploadQuery.shape.kind) },
          ],
          requestBody: {
            required: true,
            content: {
              "application/octet-stream": { schema: { type: "string", format: "binary" } },
            },
          },
          responses: { "201": ok(documentResponse), ...errors },
        },
      },
      "/orgs/{id}/documents/{doc}/url": {
        get: {
          summary: "A short-lived download link",
          parameters: [
            orgId,
            { name: "doc", in: "path", required: true, schema: { type: "string", format: "uuid" } },
          ],
          responses: { "200": ok(linkResponse), "401": errors["401"], "404": errors["404"] },
        },
      },
      "/orgs/{id}/auditors": {
        get: {
          summary: "Auditor grants",
          parameters: [orgId],
          responses: {
            "200": ok(grantsResponse),
            "401": errors["401"],
            "403": errors["403"],
            "404": errors["404"],
          },
        },
        post: {
          summary: "Grant read-only access",
          parameters: [orgId],
          requestBody: jsonBody(grantRequest),
          responses: { "201": ok(grantResponse), ...errors },
        },
      },
      "/orgs/{id}/auditors/{address}": {
        delete: {
          summary: "Revoke auditor access",
          parameters: [
            orgId,
            { name: "address", in: "path", required: true, schema: { type: "string" } },
          ],
          responses: {
            "204": { description: "Revoked." },
            "401": errors["401"],
            "403": errors["403"],
            "404": errors["404"],
          },
        },
      },
      "/orgs/{id}/exports/payments.csv": {
        get: {
          summary: "Payments as CSV",
          parameters: [orgId],
          responses: {
            "200": { description: "CSV", content: { "text/csv": { schema: { type: "string" } } } },
            "401": errors["401"],
            "403": errors["403"],
            "404": errors["404"],
          },
        },
      },
      "/orgs/{id}/exports/budgets.csv": {
        get: {
          summary: "Budgets as CSV",
          parameters: [orgId],
          responses: {
            "200": { description: "CSV", content: { "text/csv": { schema: { type: "string" } } } },
            "401": errors["401"],
            "403": errors["403"],
            "404": errors["404"],
          },
        },
      },
      "/me/tasks": {
        get: {
          summary: "What the signed-in user can act on",
          responses: { "200": ok(tasksResponse), "401": errors["401"] },
        },
      },
    },
  };
}

export function openapiText(): string {
  return `${JSON.stringify(openapiDocument(), null, 2)}\n`;
}
