import { ActionForm } from "@/components/auth/action-form";
import { AuthCard } from "@/components/auth/auth-card";
import { Field } from "@/components/auth/field";
import { t } from "@/i18n";
import { requireUser } from "@/platform/auth";
import { createWorkspaceAction } from "../workspace-actions";

export default async function OnboardingPage() {
  await requireUser();
  return (
    <AuthCard title={t("workspace.createTitle")}>
      <p className="text-sm text-muted-foreground">{t("workspace.createBody")}</p>
      <ActionForm action={createWorkspaceAction} submitLabel={t("workspace.create")}>
        <Field label={t("workspace.name")} name="name" minLength={2} maxLength={60} required />
      </ActionForm>
    </AuthCard>
  );
}
