import { describe, expect, it } from "vitest";
import { enableTenantRls } from "./rls";

describe("enableTenantRls", () => {
  it("emits enable, force, policy and grants", () => {
    const sql = enableTenantRls("suppliers");
    expect(sql).toContain('ALTER TABLE "public"."suppliers" ENABLE ROW LEVEL SECURITY;');
    expect(sql).toContain('ALTER TABLE "public"."suppliers" FORCE ROW LEVEL SECURITY;');
    expect(sql).toContain("CREATE POLICY tenant_isolation");
    expect(sql).toContain("WITH CHECK");
    expect(sql).toContain(
      'GRANT SELECT, INSERT, UPDATE, DELETE ON "public"."suppliers" TO wf_app;',
    );
  });
  it("supports append-only grants", () => {
    expect(enableTenantRls("audit_events", { grants: ["SELECT", "INSERT"] })).toContain(
      'GRANT SELECT, INSERT ON "public"."audit_events" TO wf_app;',
    );
  });
  it("rejects unsafe identifiers", () => {
    expect(() => enableTenantRls('x"; drop table y; --')).toThrow(/Invalid SQL identifier/);
  });
});
