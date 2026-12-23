"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { t } from "@/i18n";

type State = { error?: string; message?: string; leadId?: string };

export function CaptureForm({
  action,
  campaigns,
}: {
  action: (state: State, data: FormData) => Promise<State>;
  campaigns: { id: string; name: string }[];
}) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form action={formAction} className="space-y-3">
      <textarea
        name="text"
        rows={6}
        aria-label={t("discovery.text")}
        placeholder={t("discovery.text")}
        className="w-full rounded-md border bg-card p-2 text-sm"
      />
      <div className="flex flex-wrap items-center gap-2">
        <Input
          name="url"
          type="url"
          dir="ltr"
          aria-label={t("discovery.url")}
          placeholder={t("discovery.url")}
          className="w-80"
        />
        <Select name="campaignId" aria-label={t("discovery.campaigns")} className="w-56">
          <option value="">{t("discovery.noCampaign")}</option>
          {campaigns.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
        <Button type="submit" disabled={pending}>
          {t("discovery.submit")}
        </Button>
      </div>
      {state.error ? (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      ) : null}
      {state.message ? (
        <p role="status" className="text-sm">
          {state.message}{" "}
          {state.leadId ? (
            <Link href={`/leads/${state.leadId}`} className="text-primary underline">
              {t("discovery.open")}
            </Link>
          ) : null}
        </p>
      ) : null}
    </form>
  );
}
