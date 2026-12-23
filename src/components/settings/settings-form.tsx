"use client";

import { useActionState } from "react";
import { Field } from "@/components/auth/field";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";

type State = { error?: string; saved?: boolean };

export function SettingsForm({
  action,
  values,
  canEdit,
}: {
  action: (state: State, data: FormData) => Promise<State>;
  values: { name: string; currencyDisplay: string; retentionDays: number };
  canEdit: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form action={formAction} className="max-w-sm space-y-3">
      {/* React resets the form after an action: key on the values so it shows the saved ones. */}
      <fieldset disabled={!canEdit} key={JSON.stringify(values)} className="space-y-3">
        <Field label={t("workspace.name")} name="name" defaultValue={values.name} required />
        <label className="block space-y-1 text-sm">
          <span className="block">{t("settings.currency")}</span>
          <select
            name="currencyDisplay"
            defaultValue={values.currencyDisplay}
            className="h-9 w-full rounded-md border bg-card px-2"
          >
            <option value="toman">{t("money.toman")}</option>
            <option value="rial">{t("money.rial")}</option>
          </select>
        </label>
        <Field
          label={t("settings.retention")}
          name="retentionDays"
          type="number"
          min={30}
          max={3650}
          defaultValue={values.retentionDays}
          hint={t("settings.retentionHint")}
          required
        />
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <input type="checkbox" disabled />
          <span>{t("settings.ai")}</span>
          <span className="rounded bg-muted px-1.5 py-0.5 text-[10px]">
            {t("status.notImplemented")}
          </span>
        </label>
      </fieldset>
      {state.error ? (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      ) : null}
      {state.saved ? (
        <p role="status" className="text-sm text-primary">
          {t("settings.saved")}
        </p>
      ) : null}
      {canEdit ? (
        <Button type="submit" disabled={pending}>
          {t("settings.save")}
        </Button>
      ) : (
        <p className="text-sm text-muted-foreground">{t("settings.ownerOnly")}</p>
      )}
    </form>
  );
}
