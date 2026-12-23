import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionForm } from "@/components/auth/action-form";
import { AuthCard } from "@/components/auth/auth-card";
import { Field } from "@/components/auth/field";
import { t } from "@/i18n";
import { getSession } from "@/platform/auth";
import { loginAction } from "../actions";

export default async function LoginPage() {
  if (await getSession()) redirect("/");
  return (
    <AuthCard title={t("auth.loginTitle")}>
      <ActionForm action={loginAction} submitLabel={t("auth.login")}>
        <Field label={t("auth.email")} name="email" type="email" dir="ltr" required />
        <Field label={t("auth.password")} name="password" type="password" dir="ltr" required />
      </ActionForm>
      <p className="text-sm text-muted-foreground">
        {t("auth.noAccount")}{" "}
        <Link href="/register" className="text-primary underline">
          {t("auth.register")}
        </Link>
      </p>
    </AuthCard>
  );
}
