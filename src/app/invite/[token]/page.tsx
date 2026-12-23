import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/auth/action-form";
import { AuthCard } from "@/components/auth/auth-card";
import { t } from "@/i18n";
import { previewInvitation, tokenInput } from "@/modules/workspace";
import { getSession } from "@/platform/auth";
import { getDatabase } from "@/platform/db";
import { acceptInvitationAction } from "../../team-actions";

// The URL holds the secret: never send it on as a referrer, never index it.
export const metadata: Metadata = { referrer: "no-referrer", robots: { index: false } };

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const session = await getSession();
  const parsed = tokenInput.safeParse(await params);
  const invitation = parsed.success
    ? await previewInvitation(getDatabase(), parsed.data.token)
    : null;

  if (!parsed.success || !invitation) {
    return (
      <AuthCard title={t("invite.title")}>
        <p className="text-sm">{t("invite.invalid")}</p>
        <Link href="/" className="text-sm text-primary underline">
          {t("common.backHome")}
        </Link>
      </AuthCard>
    );
  }
  const { token } = parsed.data;
  const next = encodeURIComponent(`/invite/${token}`);
  return (
    <AuthCard title={t("invite.title")}>
      <p className="text-sm">
        {t("invite.body", {
          workspace: invitation.workspaceName,
          role: t(`role.${invitation.role}`),
        })}
      </p>
      {session ? (
        <ActionForm action={acceptInvitationAction} submitLabel={t("invite.accept")}>
          <input type="hidden" name="token" value={token} />
        </ActionForm>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">{t("invite.needAccount")}</p>
          <div className="flex gap-4 text-sm text-primary underline">
            <Link href={`/login?next=${next}`}>{t("auth.login")}</Link>
            <Link href={`/register?next=${next}`}>{t("auth.register")}</Link>
          </div>
        </>
      )}
    </AuthCard>
  );
}
