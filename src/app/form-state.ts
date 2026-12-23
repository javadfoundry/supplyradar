import { type MessageKey, t } from "@/i18n";
import { DomainError } from "@/platform/errors";
import { getLogger } from "@/platform/logger";

export interface FormState {
  error?: string;
}

/** Maps a failure to a Persian message. Unexpected errors are logged and shown as generic. */
export function formError(e: unknown, overrides: Partial<Record<string, MessageKey>> = {}) {
  if (e instanceof DomainError) {
    return { error: t(overrides[e.code] ?? `error.code.${e.code}`) };
  }
  getLogger().error({ err: e }, "server action failed");
  return { error: t("error.body") };
}
