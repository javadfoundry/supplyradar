import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { t } from "@/i18n";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-lg p-6 pt-24">
      <EmptyState
        title={t("notFound.title")}
        description={t("notFound.body")}
        action={
          <Link href="/" className={buttonVariants({ variant: "outline" })}>
            {t("common.backHome")}
          </Link>
        }
      />
    </div>
  );
}
