"use client";

import { type ReactNode, useActionState } from "react";
import { Button } from "@/components/ui/button";

type State = { error?: string };

/** A form bound to a server action, showing its error and pending state. */
export function ActionForm({
  action,
  submitLabel,
  children,
  inline = false,
  variant = "default",
}: {
  action: (state: State, data: FormData) => Promise<State>;
  submitLabel: string;
  children?: ReactNode;
  /** Lay fields and button out in one row. */
  inline?: boolean;
  variant?: "default" | "outline" | "destructive";
}) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form
      action={formAction}
      className={inline ? "flex flex-wrap items-center gap-2" : "space-y-3"}
    >
      {children}
      {state.error ? (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      ) : null}
      <Button
        type="submit"
        disabled={pending}
        variant={variant}
        size={inline ? "sm" : "default"}
        className={inline ? undefined : "w-full"}
      >
        {submitLabel}
      </Button>
    </form>
  );
}
