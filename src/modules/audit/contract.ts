import { z } from "zod";

/** Every audited workspace action. The completeness test must produce each one. */
export const AUDIT_ACTIONS = [
  "workspace.create",
  "workspace.settings_update",
  "member.invite",
  "member.invite_revoke",
  "member.join",
  "member.role_change",
  "member.remove",
  "member.ownership_transfer",
  "category.create",
  "category.update",
  "category.delete",
  "product.create",
  "product.update",
  "product.delete",
  "project.create",
  "project.update",
  "project.archive",
  "project.restore",
  "supplier.create",
  "supplier.update",
  "supplier.archive",
  "supplier.restore",
  "supplier.merge",
  "note.create",
  "interaction.create",
  "follow_up.create",
  "follow_up.update",
  "rating.save",
  "pipeline.add",
  "pipeline.move",
  "pipeline.remove",
  "quote.create",
  "quote.delete",
  "import.upload",
  "import.commit",
  "export.run",
  "workspace.export",
  "connector.update",
  "campaign.create",
  "campaign.update",
  "campaign.run",
  "campaign.cancel",
  "lead.capture",
  "lead.update",
  "lead.approve",
  "lead.reject",
  "lead.merge",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const PAGE_SIZE = 25;

export const auditFilter = z.object({
  action: z.enum(AUDIT_ACTIONS).optional().catch(undefined),
  actorId: z.uuid().optional().catch(undefined),
  from: z.iso.date().optional().catch(undefined),
  to: z.iso.date().optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
});
export type AuditFilter = z.infer<typeof auditFilter>;
