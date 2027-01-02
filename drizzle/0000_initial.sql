CREATE TYPE "public"."delivery_status" AS ENUM('Submitted', 'Contestable', 'Escalated', 'Final');--> statement-breakpoint
CREATE TYPE "public"."po_status" AS ENUM('Pending', 'Approved', 'Active', 'Closed', 'Rejected', 'Cancelled');--> statement-breakpoint
CREATE TABLE "approvals" (
	"contract_id" text NOT NULL,
	"po_id" numeric(20, 0) NOT NULL,
	"approver" text NOT NULL,
	"tx_hash" text NOT NULL,
	"approved_at" timestamp with time zone NOT NULL,
	CONSTRAINT "approvals_contract_id_po_id_approver_pk" PRIMARY KEY("contract_id","po_id","approver")
);
--> statement-breakpoint
CREATE TABLE "budgets" (
	"contract_id" text NOT NULL,
	"budget_id" integer NOT NULL,
	"name_hash" text NOT NULL,
	"allocated" numeric(39, 0) NOT NULL,
	"available" numeric(39, 0) NOT NULL,
	"reserved" numeric(39, 0) NOT NULL,
	"spent" numeric(39, 0) NOT NULL,
	"active" boolean NOT NULL,
	CONSTRAINT "budgets_contract_id_budget_id_pk" PRIMARY KEY("contract_id","budget_id"),
	CONSTRAINT "budgets_balanced" CHECK ("budgets"."allocated" = "budgets"."available" + "budgets"."reserved" + "budgets"."spent")
);
--> statement-breakpoint
CREATE TABLE "chain_events" (
	"event_id" text PRIMARY KEY NOT NULL,
	"contract_id" text NOT NULL,
	"ledger" integer NOT NULL,
	"tx_hash" text NOT NULL,
	"name" text NOT NULL,
	"payload" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "deliveries" (
	"contract_id" text NOT NULL,
	"po_id" numeric(20, 0) NOT NULL,
	"number" integer NOT NULL,
	"status" "delivery_status" NOT NULL,
	"evidence_hash" text NOT NULL,
	"review_hash" text,
	"inspection_ends_at" timestamp with time zone NOT NULL,
	"contest_ends_at" timestamp with time zone,
	CONSTRAINT "deliveries_contract_id_po_id_number_pk" PRIMARY KEY("contract_id","po_id","number")
);
--> statement-breakpoint
CREATE TABLE "delivery_lines" (
	"contract_id" text NOT NULL,
	"po_id" numeric(20, 0) NOT NULL,
	"number" integer NOT NULL,
	"line_no" integer NOT NULL,
	"claimed" numeric(20, 0) NOT NULL,
	"accepted" numeric(20, 0) NOT NULL,
	CONSTRAINT "delivery_lines_contract_id_po_id_number_line_no_pk" PRIMARY KEY("contract_id","po_id","number","line_no"),
	CONSTRAINT "delivery_lines_accepted" CHECK ("delivery_lines"."accepted" <= "delivery_lines"."claimed")
);
--> statement-breakpoint
CREATE TABLE "indexer_cursor" (
	"stream" text PRIMARY KEY NOT NULL,
	"cursor" text NOT NULL,
	"ledger" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "org_members" (
	"contract_id" text NOT NULL,
	"address" text NOT NULL,
	"roles" integer NOT NULL,
	CONSTRAINT "org_members_contract_id_address_pk" PRIMARY KEY("contract_id","address")
);
--> statement-breakpoint
CREATE TABLE "orgs" (
	"contract_id" text PRIMARY KEY NOT NULL,
	"token" text NOT NULL,
	"code_hash" text NOT NULL,
	"created_ledger" integer NOT NULL,
	"stale" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payments" (
	"tx_hash" text NOT NULL,
	"event_index" integer NOT NULL,
	"contract_id" text NOT NULL,
	"po_id" numeric(20, 0) NOT NULL,
	"delivery_number" integer NOT NULL,
	"to" text NOT NULL,
	"amount" numeric(39, 0) NOT NULL,
	"paid_at" timestamp with time zone NOT NULL,
	CONSTRAINT "payments_tx_hash_event_index_pk" PRIMARY KEY("tx_hash","event_index")
);
--> statement-breakpoint
CREATE TABLE "po_lines" (
	"contract_id" text NOT NULL,
	"po_id" numeric(20, 0) NOT NULL,
	"line_no" integer NOT NULL,
	"quantity" numeric(20, 0) NOT NULL,
	"unit_price" numeric(39, 0) NOT NULL,
	"accepted" numeric(20, 0) NOT NULL,
	CONSTRAINT "po_lines_contract_id_po_id_line_no_pk" PRIMARY KEY("contract_id","po_id","line_no"),
	CONSTRAINT "po_lines_accepted" CHECK ("po_lines"."accepted" <= "po_lines"."quantity")
);
--> statement-breakpoint
CREATE TABLE "purchase_orders" (
	"contract_id" text NOT NULL,
	"po_id" numeric(20, 0) NOT NULL,
	"budget_id" integer NOT NULL,
	"requester" text NOT NULL,
	"receiver" text NOT NULL,
	"seller" text NOT NULL,
	"payout" text NOT NULL,
	"arbiter" text NOT NULL,
	"pending_arbiter" text,
	"total" numeric(39, 0) NOT NULL,
	"paid" numeric(39, 0) NOT NULL,
	"refunded" numeric(39, 0) NOT NULL,
	"approvals_needed" integer NOT NULL,
	"approval_expires_at" timestamp with time zone NOT NULL,
	"delivery_deadline" timestamp with time zone NOT NULL,
	"metadata_hash" text NOT NULL,
	"status" "po_status" NOT NULL,
	CONSTRAINT "purchase_orders_contract_id_po_id_pk" PRIMARY KEY("contract_id","po_id"),
	CONSTRAINT "purchase_orders_paid" CHECK ("purchase_orders"."refunded" <= "purchase_orders"."paid" and "purchase_orders"."paid" <= "purchase_orders"."total")
);
--> statement-breakpoint
CREATE TABLE "refunds" (
	"tx_hash" text NOT NULL,
	"event_index" integer NOT NULL,
	"contract_id" text NOT NULL,
	"po_id" numeric(20, 0) NOT NULL,
	"amount" numeric(39, 0) NOT NULL,
	"refunded_at" timestamp with time zone NOT NULL,
	CONSTRAINT "refunds_tx_hash_event_index_pk" PRIMARY KEY("tx_hash","event_index")
);
--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor" text NOT NULL,
	"action" text NOT NULL,
	"target" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "auth_challenges" (
	"nonce_hash" text PRIMARY KEY NOT NULL,
	"address" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "budget_names" (
	"contract_id" text NOT NULL,
	"name_hash" text NOT NULL,
	"name" text NOT NULL,
	"salt" text NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "budget_names_contract_id_name_hash_pk" PRIMARY KEY("contract_id","name_hash")
);
--> statement-breakpoint
CREATE TABLE "documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"contract_id" text NOT NULL,
	"po_id" numeric(20, 0),
	"kind" text NOT NULL,
	"storage_key" text NOT NULL,
	"sha256" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"uploaded_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "documents_storage_key_unique" UNIQUE("storage_key")
);
--> statement-breakpoint
CREATE TABLE "org_profiles" (
	"contract_id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"registered_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "po_drafts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"contract_id" text NOT NULL,
	"metadata_hash" text NOT NULL,
	"metadata" jsonb NOT NULL,
	"salt" text NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "po_drafts_hash_unique" UNIQUE("contract_id","metadata_hash")
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"address" text NOT NULL,
	"email" text,
	"display_name" text,
	CONSTRAINT "users_address_unique" UNIQUE("address")
);
--> statement-breakpoint
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_contract_id_po_id_purchase_orders_contract_id_po_id_fk" FOREIGN KEY ("contract_id","po_id") REFERENCES "public"."purchase_orders"("contract_id","po_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budgets" ADD CONSTRAINT "budgets_contract_id_orgs_contract_id_fk" FOREIGN KEY ("contract_id") REFERENCES "public"."orgs"("contract_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_contract_id_po_id_purchase_orders_contract_id_po_id_fk" FOREIGN KEY ("contract_id","po_id") REFERENCES "public"."purchase_orders"("contract_id","po_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_lines" ADD CONSTRAINT "delivery_lines_contract_id_po_id_number_deliveries_contract_id_po_id_number_fk" FOREIGN KEY ("contract_id","po_id","number") REFERENCES "public"."deliveries"("contract_id","po_id","number") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "org_members" ADD CONSTRAINT "org_members_contract_id_orgs_contract_id_fk" FOREIGN KEY ("contract_id") REFERENCES "public"."orgs"("contract_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orgs" ADD CONSTRAINT "orgs_contract_id_org_profiles_contract_id_fk" FOREIGN KEY ("contract_id") REFERENCES "public"."org_profiles"("contract_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_contract_id_po_id_delivery_number_deliveries_contract_id_po_id_number_fk" FOREIGN KEY ("contract_id","po_id","delivery_number") REFERENCES "public"."deliveries"("contract_id","po_id","number") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "po_lines" ADD CONSTRAINT "po_lines_contract_id_po_id_purchase_orders_contract_id_po_id_fk" FOREIGN KEY ("contract_id","po_id") REFERENCES "public"."purchase_orders"("contract_id","po_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_contract_id_budget_id_budgets_contract_id_budget_id_fk" FOREIGN KEY ("contract_id","budget_id") REFERENCES "public"."budgets"("contract_id","budget_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_contract_id_po_id_purchase_orders_contract_id_po_id_fk" FOREIGN KEY ("contract_id","po_id") REFERENCES "public"."purchase_orders"("contract_id","po_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_names" ADD CONSTRAINT "budget_names_contract_id_org_profiles_contract_id_fk" FOREIGN KEY ("contract_id") REFERENCES "public"."org_profiles"("contract_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_names" ADD CONSTRAINT "budget_names_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_contract_id_org_profiles_contract_id_fk" FOREIGN KEY ("contract_id") REFERENCES "public"."org_profiles"("contract_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "org_profiles" ADD CONSTRAINT "org_profiles_registered_by_users_id_fk" FOREIGN KEY ("registered_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "po_drafts" ADD CONSTRAINT "po_drafts_contract_id_org_profiles_contract_id_fk" FOREIGN KEY ("contract_id") REFERENCES "public"."org_profiles"("contract_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "po_drafts" ADD CONSTRAINT "po_drafts_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chain_events_contract_idx" ON "chain_events" USING btree ("contract_id","ledger");--> statement-breakpoint
CREATE INDEX "org_members_address_idx" ON "org_members" USING btree ("address");--> statement-breakpoint
CREATE INDEX "purchase_orders_seller_idx" ON "purchase_orders" USING btree ("seller");--> statement-breakpoint
CREATE INDEX "purchase_orders_arbiter_idx" ON "purchase_orders" USING btree ("arbiter");--> statement-breakpoint
CREATE INDEX "purchase_orders_status_idx" ON "purchase_orders" USING btree ("contract_id","status");--> statement-breakpoint
CREATE INDEX "documents_order_idx" ON "documents" USING btree ("contract_id","po_id");--> statement-breakpoint
CREATE INDEX "sessions_user_idx" ON "sessions" USING btree ("user_id");