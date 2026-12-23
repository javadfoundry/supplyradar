import { SettingsForm } from "@/components/settings/settings-form";
import { TeamSection } from "@/components/settings/team-section";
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
    </div>
  );
}
