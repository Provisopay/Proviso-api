import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";

// Task: A-01 (issue #20). Logs that keep only approved fields. Everything else, and
// especially cookies, tokens, emails, descriptions, document links and query text, is
// dropped before it reaches the log (Constraints A6).

export interface LogLine {
  level: "info" | "warn" | "error";
  requestId: string;
  method: string;
  /** Path only: the query string is never logged. */
  path: string;
  status?: number;
  durationMs?: number;
  /** Stable error code, never the message. */
  error?: string;
}

export interface LogSink {
  write(line: LogLine): void;
}

export const consoleSink: LogSink = {
  write: (line) => console.log(JSON.stringify(line)),
};

const ALLOWED_KEYS = new Set([
  "level",
  "requestId",
  "method",
  "path",
  "status",
  "durationMs",
  "error",
]);

const PRIVATE_KEY =
  /cookie|token|secret|password|authorization|email|description|notes|title|url|link|metadata|name|salt|body|query|headers/i;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const LONG_SECRET = /[A-Za-z0-9_-]{32,}/g;

/**
 * Keeps only the allowed keys of a log record and scrubs text that looks private.
 * Nested objects are flattened to their allowed keys or dropped.
 */
export function filterLog(record: Record<string, unknown>): LogLine {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (!ALLOWED_KEYS.has(key)) continue;
    if (PRIVATE_KEY.test(key)) continue;
    out[key] = scrub(value);
  }
  return out as unknown as LogLine;
}

/** Removes emails and long random strings from text. Objects become a marker. */
export function scrub(value: unknown): unknown {
  if (typeof value === "string") {
    return value.replace(EMAIL, "[email]").replace(LONG_SECRET, "[redacted]");
  }
  if (typeof value === "number" || typeof value === "boolean" || value === null) return value;
  return "[object]";
}

/** The path part of a URL, never the query. */
export function pathOnly(url: string): string {
  const q = url.indexOf("?");
  return q === -1 ? url : url.slice(0, q);
}

export interface LoggingOptions {
  sink: LogSink;
  now?: () => number;
}

declare module "fastify" {
  interface FastifyRequest {
    requestId: string;
    startedAt: number;
  }
}

export function registerLogging(app: FastifyInstance, opts: LoggingOptions): void {
  const now = opts.now ?? (() => Date.now());
  app.decorateRequest("requestId", "");
  app.decorateRequest("startedAt", 0);
  app.addHook("onRequest", async (request, reply) => {
    request.requestId = randomUUID();
    request.startedAt = now();
    reply.header("x-request-id", request.requestId);
  });
  app.addHook("onResponse", async (request, reply) => {
    opts.sink.write(
      filterLog({
        level: reply.statusCode >= 500 ? "error" : "info",
        requestId: request.requestId,
        method: request.method,
        path: pathOnly(request.url),
        status: reply.statusCode,
        durationMs: now() - request.startedAt,
      }),
    );
  });
  app.addHook("onError", async (request, _reply, error) => {
    const code = "code" in error && typeof error.code === "string" ? error.code : error.name;
    opts.sink.write(
      filterLog({
        level: "error",
        requestId: request.requestId,
        method: request.method,
        path: pathOnly(request.url),
        // The message may quote private input, so only the code is kept.
        error: scrub(code),
      }),
    );
  });
}
