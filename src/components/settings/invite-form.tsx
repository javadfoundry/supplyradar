"use client";

import { useActionState } from "react";
import { Field } from "@/components/auth/field";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";

type State = { error?: string; link?: string };

export function InviteForm({
  action,
  roles,
}: {
  action: (state: State, data: FormData) => Promise<State>;
  roles: { value: string; label: string }[];
}) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form action={formAction} className="max-w-sm space-y-3">
      <label className="block space-y-1 text-sm">
        <span className="block">{t("team.role")}</span>
        <select
          name="role"
          defaultValue="researcher"
          className="h-9 w-full rounded-md border bg-card px-2"
        >
          {roles.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </select>
      </label>
      <Field label={t("team.inviteEmail")} name="email" type="email" dir="ltr" />
      {state.error ? (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      ) : null}
      <Button type="submit" disabled={pending}>
        {t("team.invite")}
      </Button>
      {state.link ? (
        <div className="space-y-1 rounded-md border bg-muted p-2 text-sm">
          <p>{t("team.inviteLink")}</p>
          <code data-testid="invite-link" dir="ltr" className="block break-all select-all">
            {state.link}
          </code>
        </div>
      ) : null}
    </form>
  );
}
