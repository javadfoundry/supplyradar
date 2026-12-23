import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionForm } from "@/components/auth/action-form";
import { AuthCard } from "@/components/auth/auth-card";
import { Field } from "@/components/auth/field";
import { t } from "@/i18n";
import { getSession } from "@/platform/auth";
import { safeNext } from "../../safe-next";
import { loginAction } from "../actions";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const next = safeNext((await searchParams).next);
  if (await getSession()) redirect(next ?? "/");
  return (
    <AuthCard title={t("auth.loginTitle")}>
      <ActionForm action={loginAction} submitLabel={t("auth.login")}>
        {next ? <input type="hidden" name="next" value={next} /> : null}
        <Field label={t("auth.email")} name="email" type="email" dir="ltr" required />
        <Field label={t("auth.password")} name="password" type="password" dir="ltr" required />
      </ActionForm>
      <p className="text-sm text-muted-foreground">
        {t("auth.noAccount")}{" "}
        <Link
          href={next ? `/register?next=${encodeURIComponent(next)}` : "/register"}
          className="text-primary underline"
        >
          {t("auth.register")}
        </Link>
      </p>
    </AuthCard>
  );
}
