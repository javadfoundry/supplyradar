CREATE TABLE "job_runs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"queue" text NOT NULL,
	"pg_boss_job_id" uuid NOT NULL,
	"entity_type" text,
	"entity_id" uuid,
	"status" text DEFAULT 'queued' NOT NULL,
	"attempt" integer DEFAULT 0 NOT NULL,
	"queued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"error" text,
	"progress" jsonb,
	CONSTRAINT "job_runs_ws_boss_job_uq" UNIQUE("workspace_id","pg_boss_job_id"),
	CONSTRAINT "job_runs_status_ck" CHECK ("job_runs"."status" in ('queued','running','retrying','succeeded','failed','cancelled'))
);
--> statement-breakpoint
CREATE TABLE "worker_heartbeats" (
	"worker_id" text PRIMARY KEY NOT NULL,
	"hostname" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_job_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "job_runs" ADD CONSTRAINT "job_runs_workspace_id_organization_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "job_runs_ws_queued_idx" ON "job_runs" USING btree ("workspace_id","queued_at");
--> statement-breakpoint
-- Hand-written: grants and forced RLS.
GRANT SELECT, INSERT, UPDATE, DELETE ON "public"."worker_heartbeats" TO wf_app;
--> statement-breakpoint
ALTER TABLE "public"."job_runs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "public"."job_runs" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "public"."job_runs" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "public"."job_runs" TO wf_app;
