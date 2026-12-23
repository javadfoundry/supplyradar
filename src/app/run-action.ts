import { revalidatePath } from "next/cache";
import { type MessageKey, t } from "@/i18n";
import { requireViewer } from "@/platform/auth";
import type { Ctx } from "@/platform/context";
import { type Database, getDatabase } from "@/platform/db";
import { type FormState, formError } from "./form-state";

/** Parse, take `ctx` from the session, call the service (which authorizes), refresh. */
export async function runAction<T>(
  input: { success: true; data: T } | { success: false },
  use: (database: Database, ctx: Ctx, data: T) => Promise<unknown>,
  { revalidate, conflict }: { revalidate: string; conflict?: MessageKey },
): Promise<FormState> {
  const { ctx } = await requireViewer();
  if (!input.success) return { error: t("error.code.validation_failed") };
  try {
    await use(getDatabase(), ctx, input.data);
  } catch (e) {
    return formError(e, { conflict: conflict ?? "error.code.conflict" });
  }
  revalidatePath(revalidate, "layout");
  return {};
}
