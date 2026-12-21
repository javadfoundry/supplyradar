"use client";

import { t } from "@/i18n";

/** Last-resort boundary: replaces the root layout, so it renders its own <html>. */
export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="fa" dir="rtl">
      <body
        style={{ fontFamily: "system-ui, sans-serif", padding: "4rem 1rem", textAlign: "center" }}
      >
        <h1>{t("error.title")}</h1>
        <p>{t("error.body")}</p>
        <button type="button" onClick={reset}>
          {t("common.retry")}
        </button>
      </body>
    </html>
  );
}
