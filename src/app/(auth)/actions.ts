"use server";

import { redirect } from "next/navigation";
import { t } from "@/i18n";
import { signIn, signInInput, signOut, signUp, signUpInput } from "@/platform/auth";
import { type FormState, formError } from "../form-state";
import { safeNext } from "../safe-next";

export async function loginAction(_: FormState, data: FormData): Promise<FormState> {
  const parsed = signInInput.safeParse(Object.fromEntries(data));
  if (!parsed.success) return { error: t("auth.badCredentials") };
  try {
    await signIn(parsed.data);
  } catch (e) {
    return formError(e, { validation_failed: "auth.badCredentials" });
  }
  redirect(safeNext(data.get("next")) ?? "/");
}

export async function registerAction(_: FormState, data: FormData): Promise<FormState> {
  const parsed = signUpInput.safeParse(Object.fromEntries(data));
  if (!parsed.success) return { error: t("error.code.validation_failed") };
  try {
    await signUp(parsed.data);
  } catch (e) {
    return formError(e, { conflict: "auth.signUpFailed" });
  }
  redirect(safeNext(data.get("next")) ?? "/onboarding");
}

export async function logoutAction(): Promise<void> {
  await signOut();
  redirect("/login");
}
