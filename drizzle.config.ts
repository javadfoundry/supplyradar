import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema/index.ts",
  out: "./src/db/migrations",
  // Migrations run as wf_owner only.
  dbCredentials: { url: process.env.DATABASE_OWNER_URL ?? "" },
});
