import type { FastifyReply, FastifyRequest } from "fastify";
import type { z } from "zod";

// Task: A-01. Small helpers every route uses: one error shape, amounts as text,
// validated input. Error messages are plain words and never carry private data.

export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.code = code;
  }
}

export const notFound = () => new HttpError(404, "not_found", "Not found.");
export const unauthorized = () => new HttpError(401, "sign_in_required", "Sign in to continue.");
export const forbidden = (message = "You cannot do that.") =>
  new HttpError(403, "forbidden", message);
export const badRequest = (message: string) => new HttpError(400, "bad_request", message);
export const unavailable = (message: string) => new HttpError(503, "unavailable", message);

/** Parses input with a Zod schema and turns a failure into a 400 with field paths only. */
export function parse<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const fields = result.error.issues.map((i) => i.path.join(".") || "(body)");
  throw new HttpError(
    400,
    "bad_request",
    `Check these fields: ${[...new Set(fields)].join(", ")}.`,
  );
}

/** Money and ids leave the API as strings (Constraints M6). */
export const text = (value: bigint | number): string => value.toString();

export function sendError(reply: FastifyReply, error: unknown): FastifyReply {
  if (error instanceof HttpError) {
    return reply.code(error.status).send({ error: error.code, message: error.message });
  }
  return reply.code(500).send({ error: "internal", message: "Something went wrong on our side." });
}

/** A valid Stellar account address. Checked by shape only; the chain is the judge. */
export const ACCOUNT = /^G[A-Z2-7]{55}$/;
export const CONTRACT = /^C[A-Z2-7]{55}$/;

export function contractParam(request: FastifyRequest): string {
  const id = (request.params as { id?: string }).id ?? "";
  if (!CONTRACT.test(id)) throw notFound();
  return id;
}

export function poParam(request: FastifyRequest): bigint {
  const raw = (request.params as { po?: string }).po ?? "";
  if (!/^[1-9][0-9]{0,19}$/.test(raw)) throw notFound();
  const value = BigInt(raw);
  if (value > (1n << 64n) - 1n) throw notFound();
  return value;
}
