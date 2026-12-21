-- Foundation: extensions and baseline privileges. Hand-written (DATABASE.md §8). Runs as wf_owner.
-- pg_trgm and citext are "trusted" extensions: the database owner may create them.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS citext;
--> statement-breakpoint
-- Runtime roles may use the schema but never create objects in it; nothing is granted by default.
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO wf_app, wf_system;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES FOR ROLE wf_owner IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC, wf_app, wf_system;
