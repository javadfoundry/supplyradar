"use client";

import { type ReactNode, useActionState } from "react";
import { Button } from "@/components/ui/button";

type State = { error?: string };

/** A form bound to a server action, showing its error and pending state. */
export function ActionForm({
  action,
  submitLabel,
  children,
}: {
  action: (state: State, data: FormData) => Promise<State>;
  submitLabel: string;
  children: ReactNode;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form action={formAction} className="space-y-3">
      {children}
      {state.error ? (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      ) : null}
      <Button type="submit" disabled={pending} className="w-full">
        {submitLabel}
      </Button>
    </form>
  );
}
