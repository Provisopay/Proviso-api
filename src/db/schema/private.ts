/**
 * Private data that exists nowhere else. Losing it cannot be fixed from the chain.
 * LOCKED. Design: ARCHITECTURE.md section 7.2. Task: A-02.
 */
import {
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { time, u64 } from "./columns.ts";

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  address: text("address").notNull().unique(),
  email: text("email"),
  displayName: text("display_name"),
});

export const sessions = pgTable(
  "sessions",
  {
    /** Hash of the session token. Never the token itself. */
    tokenHash: text("token_hash").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    expiresAt: time("expires_at").notNull(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

/** Makes each sign-in challenge usable once. */
export const authChallenges = pgTable("auth_challenges", {
  nonceHash: text("nonce_hash").primaryKey(),
  address: text("address").notNull(),
  expiresAt: time("expires_at").notNull(),
  usedAt: time("used_at"),
});

/** Registered organizations. The name has no on-chain proof, so never show it as verified. */
export const orgProfiles = pgTable("org_profiles", {
  contractId: text("contract_id").primaryKey(),
  name: text("name").notNull(),
  registeredBy: uuid("registered_by")
    .notNull()
    .references(() => users.id),
  createdAt: time("created_at").notNull().defaultNow(),
});

/** Budget names, matched to a budget by hash. The chain holds only the hash. */
export const budgetNames = pgTable(
  "budget_names",
  {
    contractId: text("contract_id")
      .notNull()
      .references(() => orgProfiles.contractId),
    nameHash: text("name_hash").notNull(),
    name: text("name").notNull(),
    salt: text("salt").notNull(),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: time("created_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.contractId, t.nameHash] })],
);

export const poDrafts = pgTable(
  "po_drafts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    contractId: text("contract_id")
      .notNull()
      .references(() => orgProfiles.contractId),
    metadataHash: text("metadata_hash").notNull(),
    metadata: jsonb("metadata").notNull(),
    salt: text("salt").notNull(),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: time("created_at").notNull().defaultNow(),
  },
  (t) => [unique("po_drafts_hash_unique").on(t.contractId, t.metadataHash)],
);

export const documents = pgTable(
  "documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    contractId: text("contract_id")
      .notNull()
      .references(() => orgProfiles.contractId),
    /** Empty until the order exists on-chain. */
    poId: u64("po_id"),
    kind: text("kind").notNull(),
    storageKey: text("storage_key").notNull().unique(),
    sha256: text("sha256").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    uploadedBy: uuid("uploaded_by")
      .notNull()
      .references(() => users.id),
    createdAt: time("created_at").notNull().defaultNow(),
  },
  (t) => [index("documents_order_idx").on(t.contractId, t.poId)],
);

/** Read-only access to one organization for someone outside it (A-17). */
export const auditorGrants = pgTable(
  "auditor_grants",
  {
    contractId: text("contract_id")
      .notNull()
      .references(() => orgProfiles.contractId),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    grantedBy: uuid("granted_by")
      .notNull()
      .references(() => users.id),
    expiresAt: time("expires_at").notNull(),
    createdAt: time("created_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.contractId, t.userId] })],
);

export const auditLog = pgTable("audit_log", {
  id: uuid("id").primaryKey().defaultRandom(),
  actor: text("actor").notNull(),
  action: text("action").notNull(),
  target: text("target").notNull(),
  at: time("at").notNull().defaultNow(),
});
