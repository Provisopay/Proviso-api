import { z } from "zod";

// Task: A-01. Every value the API reads from the environment, checked once at start.
// Secrets never appear here; the file store and mail adapters read their own keys.

const hex64 = z.string().regex(/^[0-9a-f]{64}$/, "64 lowercase hex characters");

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  /** Required outside tests. Tests use the in-memory data layer. */
  DATABASE_URL: z.string().url().optional(),
  /** The web app's origin. Every request that changes data must come from it. */
  WEB_ORIGIN: z.string().url().default("http://localhost:3000"),
  /** Seconds a session lasts. Default one day. */
  SESSION_TTL_SECS: z.coerce.number().int().positive().default(86_400),
  /** Published org contract code hashes, comma separated. Only these may be registered. */
  KNOWN_CODE_HASHES: z
    .string()
    .default("")
    .transform((v) =>
      v
        .split(",")
        .map((h) => h.trim().toLowerCase())
        .filter((h) => h !== ""),
    )
    .pipe(z.array(hex64)),
  /** Largest upload in bytes. Default 10 MiB. */
  MAX_UPLOAD_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .default(10 * 1024 * 1024),
  /** Site name the sign-in challenge is bound to, such as app.proviso.example. */
  HOME_DOMAIN: z.string().min(1).default("localhost"),
  STELLAR_NETWORK: z.enum(["testnet", "local"]).default("testnet"),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const config = schema.parse(env);
  if (config.NODE_ENV !== "test" && config.DATABASE_URL === undefined) {
    throw new Error("DATABASE_URL is required outside tests.");
  }
  return config;
}
