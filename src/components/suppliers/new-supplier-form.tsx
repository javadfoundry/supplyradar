"use client";

import Link from "next/link";
import { startTransition, useActionState } from "react";
import { Field } from "@/components/auth/field";
import { CityPicker } from "@/components/projects/city-picker";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { t } from "@/i18n";

interface Match {
  id: string;
  name: string;
  reasons: ("contact" | "name")[];
}
type State = { error?: string; matches?: Match[] };

export function NewSupplierForm({
  action,
  types,
  members,
  cities,
}: {
  action: (state: State, data: FormData) => Promise<State>;
  types: { value: string; label: string }[];
  members: { userId: string; name: string }[];
  cities: { code: string; province: string; name: string }[];
}) {
  const [state, formAction, pending] = useActionState(action, {});
  // A shared contact cannot be overridden; a similar name can.
  const canOverride = state.matches?.every((m) => !m.reasons.includes("contact"));
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        const submitter = (event.nativeEvent as SubmitEvent).submitter;
        const data = new FormData(event.currentTarget, submitter);
        startTransition(() => formAction(data));
      }}
    >
      <Field label={t("suppliers.name")} name="name" required />
      <label className="block space-y-1 text-sm">
        <span className="block">{t("suppliers.type")}</span>
        <Select name="type">
          {types.map((x) => (
            <option key={x.value} value={x.value}>
              {x.label}
            </option>
          ))}
        </Select>
      </label>
      <Field label={t("suppliers.mobile")} name="mobile" type="tel" dir="ltr" />
      <Field label={t("suppliers.phone")} name="phone" type="tel" dir="ltr" />
      <Field label={t("suppliers.website")} name="website" dir="ltr" />
      <div className="space-y-1 text-sm">
        <span className="block">{t("projects.city")}</span>
        <div className="flex gap-2">
          <CityPicker cities={cities} emptyLabel={t("suppliers.noCity")} />
        </div>
      </div>
      <label className="block space-y-1 text-sm">
        <span className="block">{t("suppliers.assignee")}</span>
        <Select name="assigneeId">
          {members.map((m) => (
            <option key={m.userId} value={m.userId}>
              {m.name}
            </option>
          ))}
        </Select>
      </label>
      {state.error ? (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      ) : null}
      {state.matches ? (
        <div role="alert" className="space-y-2 rounded-md border border-destructive p-3 text-sm">
          <p>{t("suppliers.duplicates")}</p>
          <ul className="space-y-1">
            {state.matches.map((m) => (
              <li key={m.id}>
                <Link
                  href={`/suppliers/${m.id}`}
                  target="_blank"
                  className="text-primary underline"
                >
                  {m.name}
                </Link>{" "}
                <span className="text-muted-foreground">
                  (
                  {m.reasons
                    .map((r) =>
                      t(r === "contact" ? "suppliers.sameContact" : "suppliers.similarName"),
                    )
                    .join("، ")}
                  )
                </span>
              </li>
            ))}
          </ul>
          {canOverride ? (
            <Button type="submit" name="allowDuplicates" value="true" variant="outline">
              {t("suppliers.createAnyway")}
            </Button>
          ) : null}
        </div>
      ) : null}
      <Button type="submit" disabled={pending} className="w-full">
        {t("suppliers.create")}
      </Button>
    </form>
  );
}
