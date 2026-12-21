"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { t } from "@/i18n";

/** Route-level error boundary. Never renders the error message (may contain internals). */
export default function ErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="mx-auto max-w-lg p-6 pt-24">
      <EmptyState
        title={t("error.title")}
        description={
          error.digest
            ? `${t("error.body")} (${t("error.reference")}: ${error.digest})`
            : t("error.body")
        }
        action={<Button onClick={reset}>{t("common.retry")}</Button>}
      />
    </div>
  );
}
