import { ActionForm } from "@/components/auth/action-form";
import { formatDateTime, t } from "@/i18n";
import type { Role } from "@/platform/context";
import { InviteForm } from "./invite-form";

type State = { error?: string; link?: string };
type Action = (state: State, data: FormData) => Promise<State>;

export interface TeamProps {
  currentUserId: string;
  /** Roles the viewer may grant; members holding other privileged roles are read-only. */
  assignable: Role[];
  canTransfer: boolean;
  members: { memberId: string; userId: string; name: string; email: string; role: Role }[];
  invitations: { id: string; role: string | null; email: string | null; expiresAt: Date }[];
  actions: {
    invite: Action;
    revoke: Action;
    changeRole: Action;
    remove: Action;
    transfer: Action;
  };
}

function Confirm() {
  return (
    <label className="flex items-center gap-1 text-xs text-muted-foreground">
      <input type="checkbox" required />
      {t("team.confirm")}
    </label>
  );
}

export function TeamSection(props: TeamProps) {
  const { actions, assignable } = props;
  const mayTouch = (role: Role) =>
    assignable.includes("admin") || (role !== "owner" && role !== "admin");
  return (
    <section className="space-y-4">
      <h2 className="font-semibold">{t("team.title")}</h2>
      <ul className="divide-y rounded-lg border bg-card">
        {props.members.map((m) => (
          <li key={m.memberId} data-testid="member" className="space-y-2 p-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{m.name}</span>
              <span dir="ltr" className="text-muted-foreground">
                {m.email}
              </span>
              <span className="rounded bg-muted px-2 py-0.5 text-xs">{t(`role.${m.role}`)}</span>
              {m.userId === props.currentUserId ? (
                <span className="text-xs text-muted-foreground">({t("team.you")})</span>
              ) : null}
            </div>
            {m.userId !== props.currentUserId && mayTouch(m.role) ? (
              <div className="flex flex-wrap items-center gap-4">
                <ActionForm
                  key={m.role}
                  action={actions.changeRole}
                  submitLabel={t("team.changeRole")}
                  variant="outline"
                  inline
                >
                  <input type="hidden" name="memberId" value={m.memberId} />
                  <select
                    name="role"
                    aria-label={t("team.role")}
                    defaultValue={m.role}
                    className="h-8 rounded-md border bg-card px-2"
                  >
                    {assignable.map((r) => (
                      <option key={r} value={r}>
                        {t(`role.${r}`)}
                      </option>
                    ))}
                  </select>
                </ActionForm>
                <ActionForm
                  action={actions.remove}
                  submitLabel={t("team.remove")}
                  variant="destructive"
                  inline
                >
                  <input type="hidden" name="memberId" value={m.memberId} />
                  <Confirm />
                </ActionForm>
                {props.canTransfer ? (
                  <ActionForm
                    action={actions.transfer}
                    submitLabel={t("team.transfer")}
                    variant="outline"
                    inline
                  >
                    <input type="hidden" name="memberId" value={m.memberId} />
                    <Confirm />
                  </ActionForm>
                ) : null}
              </div>
            ) : null}
          </li>
        ))}
      </ul>

      <h3 className="text-sm font-semibold">{t("team.inviteTitle")}</h3>
      <InviteForm
        action={actions.invite}
        roles={assignable.map((r) => ({ value: r, label: t(`role.${r}`) }))}
      />

      <h3 className="text-sm font-semibold">{t("team.pending")}</h3>
      {props.invitations.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("team.noPending")}</p>
      ) : (
        <ul className="divide-y rounded-lg border bg-card">
          {props.invitations.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center gap-3 p-3 text-sm">
              <span>{t(`role.${i.role as Role}`)}</span>
              {i.email ? <span dir="ltr">{i.email}</span> : null}
              <span className="text-muted-foreground">
                {t("team.expires")}: {formatDateTime(i.expiresAt)}
              </span>
              <ActionForm
                action={actions.revoke}
                submitLabel={t("team.revoke")}
                variant="outline"
                inline
              >
                <input type="hidden" name="invitationId" value={i.id} />
              </ActionForm>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
