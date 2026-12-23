import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionForm } from "@/components/auth/action-form";
import { AuthCard } from "@/components/auth/auth-card";
import { Field } from "@/components/auth/field";
import { t } from "@/i18n";
import { getSession, MIN_PASSWORD } from "@/platform/auth";
import { safeNext } from "../../safe-next";
import { registerAction } from "../actions";

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const next = safeNext((await searchParams).next);
  if (await getSession()) redirect(next ?? "/");
  return (
    <AuthCard title={t("auth.registerTitle")}>
      <ActionForm action={registerAction} submitLabel={t("auth.register")}>
        {next ? <input type="hidden" name="next" value={next} /> : null}
        <Field label={t("auth.name")} name="name" minLength={2} required />
        <Field label={t("auth.email")} name="email" type="email" dir="ltr" required />
        <Field
          label={t("auth.password")}
          name="password"
          type="password"
          dir="ltr"
          minLength={MIN_PASSWORD}
          hint={t("auth.passwordHint", { min: MIN_PASSWORD })}
          required
        />
      </ActionForm>
      <p className="text-sm text-muted-foreground">
        {t("auth.haveAccount")}{" "}
        <Link
          href={next ? `/login?next=${encodeURIComponent(next)}` : "/login"}
          className="text-primary underline"
        >
          {t("auth.login")}
        </Link>
      </p>
    </AuthCard>
  );
}
