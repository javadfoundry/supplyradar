import { z } from "zod";
import { ROLES } from "@/platform/context";

const name = z.string().trim().min(2).max(60);

export const createWorkspaceInput = z.object({ name });
export const workspaceIdInput = z.object({ workspaceId: z.uuid() });
export const memberIdInput = z.object({ memberId: z.uuid() });
export const invitationIdInput = z.object({ invitationId: z.uuid() });
export const tokenInput = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });

export const inviteInput = z.object({
  role: z.enum(ROLES),
  email: z
    .string()
    .trim()
    .max(254)
    .transform((v) => (v === "" ? undefined : v.toLowerCase()))
    .pipe(z.email().optional())
    .optional(),
});
export const changeRoleInput = z.object({ memberId: z.uuid(), role: z.enum(ROLES) });
export const settingsInput = z.object({
  name,
  currencyDisplay: z.enum(["rial", "toman"]),
  retentionDays: z.coerce.number().int().min(30).max(3650),
});

export type CreateWorkspaceInput = z.infer<typeof createWorkspaceInput>;
export type InviteInput = z.input<typeof inviteInput>;
export type ChangeRoleInput = z.infer<typeof changeRoleInput>;
export type SettingsInput = z.input<typeof settingsInput>;
