import { SettingsForm } from "@/components/settings/settings-form";
import { TeamSection } from "@/components/settings/team-section";
import { buttonVariants } from "@/components/ui/button";
import { t } from "@/i18n";
import { assignableRoles, getSettings, getTeam } from "@/modules/workspace";
import { requireViewer } from "@/platform/auth";
import { can } from "@/platform/authz";
import { getDatabase } from "@/platform/db";
import {
  changeRoleAction,
  inviteAction,
  removeMemberAction,
  revokeInvitationAction,
  transferOwnershipAction,
  updateSettingsAction,
} from "../../team-actions";

export default async function SettingsPage() {
  const { ctx } = await requireViewer();
  const database = getDatabase();
  const settings = await getSettings(database, ctx);
  const team = can(ctx, "member:invite") ? await getTeam(database, ctx) : null;
  return (
    <div className="space-y-8">
      <h1 className="text-xl font-bold">{t("settings.title")}</h1>
      <section className="space-y-3">
        <h2 className="font-semibold">{t("settings.general")}</h2>
        <SettingsForm
          action={updateSettingsAction}
          values={settings}
          canEdit={can(ctx, "workspace:manage")}
        />
      </section>
      {team ? (
        <TeamSection
          currentUserId={ctx.userId}
          assignable={assignableRoles(ctx.role)}
          canTransfer={can(ctx, "workspace:manage")}
          members={team.members}
          invitations={team.invitations}
          actions={{
            invite: inviteAction,
            revoke: revokeInvitationAction,
            changeRole: changeRoleAction,
            remove: removeMemberAction,
            transfer: transferOwnershipAction,
          }}
        />
      ) : null}
      {can(ctx, "workspace:export") ? (
        <section className="space-y-2">
          <h2 className="font-semibold">{t("io.workspaceExport")}</h2>
          <p className="text-sm text-muted-foreground">{t("io.workspaceExportHint")}</p>
          <a
            href="/api/export/workspace"
            className={buttonVariants({ variant: "outline" })}
            download
          >
            {t("io.workspaceExportButton")}
          </a>
        </section>
      ) : null}
    </div>
  );
}
