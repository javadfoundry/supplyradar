import { doublePrecision, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/** Global token buckets (no tenant data, no RLS; DATABASE.md). Keys are hashed where they hold PII. */
export const rateLimitBuckets = pgTable("rate_limit_buckets", {
  key: text("key").primaryKey(),
  tokens: doublePrecision("tokens").notNull(),
  refilledAt: timestamp("refilled_at", { withTimezone: true }).notNull().defaultNow(),
});
