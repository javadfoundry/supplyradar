"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ZodError } from "zod";
import { type MessageKey, t } from "@/i18n";
import {
  addKeyword,
  approvalInput,
  approveKeywords,
  campaignIdInput,
  campaignInput,
  cancelRun,
  capture,
  captureInput,
  generateKeywords,
  keywordInput,
  operatorPolicy,
  requestSiteFetch,
  runIdInput,
  saveCampaign,
  saveSiteSettings,
  siteRequestInput,
  startRun,
} from "@/modules/discovery";
import { getBoss } from "@/modules/jobs";
import {
  approveInput,
  approveLead,
  deferLead,
  dismissDuplicate,
  duplicateInput,
  leadIdInput,
  leadUpdateInput,
  mergeLead,
  rejectInput,
  rejectLeads,
  updateLead,
} from "@/modules/leads";
import { requireViewer } from "@/platform/auth";
import { getDatabase } from "@/platform/db";
import { getEnv } from "@/platform/env";
import { Conflict, DomainError } from "@/platform/errors";
import { type FormState, formError } from "./form-state";
import { runAction } from "./run-action";

const options = { revalidate: "/discovery" };
const leadOptions = { revalidate: "/leads" };
const fields = (data: FormData) => Object.fromEntries(data);

export type CaptureState = FormState & { message?: string; leadId?: string };

export async function captureAction(_: CaptureState, data: FormData): Promise<CaptureState> {
  const { ctx } = await requireViewer();
  const input = captureInput.safeParse(fields(data));
  if (!input.success) return { error: t("error.code.validation_failed") };
  try {
    const result = await capture(getDatabase(), ctx, fields(data));
    revalidatePath("/leads", "layout");
    return {
      message: t(`discovery.outcome.${result.outcome}` as MessageKey),
      ...(result.leadId ? { leadId: result.leadId } : {}),
    };
  } catch (e) {
    return formError(e);
  }
}

export async function saveCampaignAction(_: FormState, data: FormData): Promise<FormState> {
  const { ctx } = await requireViewer();
  const raw = {
    ...fields(data),
    supplierTypes: data.getAll("supplierTypes"),
    cityCodes: data.getAll("cityCode").filter(Boolean),
  };
  const input = campaignInput.safeParse(raw);
  if (!input.success) return { error: t("error.code.validation_failed") };
  let id: string;
  try {
    ({ id } = await saveCampaign(getDatabase(), ctx, raw as never));
  } catch (e) {
    return formError(e);
  }
  redirect(`/discovery/${id}`);
}

export async function generateKeywordsAction(_: FormState, data: FormData): Promise<FormState> {
  return runAction(
    campaignIdInput.safeParse(fields(data)),
    (database, ctx, i) => generateKeywords(database, ctx, i.campaignId),
    options,
  );
}

export async function addKeywordAction(_: FormState, data: FormData): Promise<FormState> {
  return runAction(
    keywordInput.safeParse(fields(data)),
    (database, ctx, i) => addKeyword(database, ctx, i.campaignId, i.term),
    options,
  );
}

export async function approveKeywordsAction(_: FormState, data: FormData): Promise<FormState> {
  return runAction(
    approvalInput.safeParse({ campaignId: data.get("campaignId"), ids: data.getAll("ids") }),
    (database, ctx, i) => approveKeywords(database, ctx, i.campaignId, i.ids),
    options,
  );
}

export async function startRunAction(_: FormState, data: FormData): Promise<FormState> {
  return runAction(
    campaignIdInput.safeParse(fields(data)),
    async (database, ctx, i) =>
      startRun(database, await getBoss(getEnv().DATABASE_URL), ctx, i.campaignId),
    options,
  );
}

export async function cancelRunAction(_: FormState, data: FormData): Promise<FormState> {
  return runAction(
    runIdInput.safeParse(fields(data)),
    (database, ctx, i) => cancelRun(database, ctx, i.runId),
    options,
  );
}

export async function approveLeadAction(_: FormState, data: FormData): Promise<FormState> {
  const { ctx } = await requireViewer();
  const input = approveInput.safeParse(fields(data));
  if (!input.success) return { error: t("error.code.validation_failed") };
  try {
    await approveLead(getDatabase(), ctx, fields(data) as never);
  } catch (e) {
    if (e instanceof Conflict && e.details?.supplierName) {
      const key = e.details.similar ? "leads.similarSupplier" : "leads.duplicateSupplier";
      return { error: t(key, { name: String(e.details.supplierName) }) };
    }
    return formError(e);
  }
  revalidatePath("/leads", "layout");
  return {};
}

export async function rejectLeadsAction(_: FormState, data: FormData): Promise<FormState> {
  const raw = { ...fields(data), leadIds: data.getAll("leadIds").map(String) };
  return runAction(
    rejectInput.safeParse(raw),
    (database, ctx, i) => rejectLeads(database, ctx, i),
    leadOptions,
  );
}

export async function deferLeadAction(_: FormState, data: FormData): Promise<FormState> {
  return runAction(
    leadIdInput.safeParse(fields(data)),
    (database, ctx, i) => deferLead(database, ctx, i.leadId),
    leadOptions,
  );
}

export async function updateLeadAction(_: FormState, data: FormData): Promise<FormState> {
  return runAction(
    leadUpdateInput.safeParse(fields(data)),
    (database, ctx) => updateLead(database, ctx, fields(data) as never),
    leadOptions,
  );
}

export async function mergeLeadAction(_: FormState, data: FormData): Promise<FormState> {
  return runAction(
    duplicateInput.safeParse(fields(data)),
    (database, ctx, i) => mergeLead(database, ctx, i),
    leadOptions,
  );
}

export async function dismissDuplicateAction(_: FormState, data: FormData): Promise<FormState> {
  return runAction(
    duplicateInput.safeParse(fields(data)),
    (database, ctx, i) => dismissDuplicate(database, ctx, i),
    leadOptions,
  );
}

export async function requestSiteAction(_: FormState, data: FormData): Promise<FormState> {
  const { ctx } = await requireViewer();
  const input = siteRequestInput.safeParse(fields(data));
  if (!input.success) return { error: t("error.code.validation_failed") };
  try {
    const env = getEnv();
    await requestSiteFetch(
      getDatabase(),
      await getBoss(env.DATABASE_URL),
      ctx,
      input.data,
      operatorPolicy(env),
    );
  } catch (e) {
    if (e instanceof DomainError && e.details?.site) {
      return { error: t(`site.reason.${String(e.details.site)}` as MessageKey) };
    }
    return formError(e);
  }
  revalidatePath("/discovery");
  return {};
}

export async function saveSiteSettingsAction(_: FormState, data: FormData): Promise<FormState> {
  const { ctx } = await requireViewer();
  try {
    await saveSiteSettings(getDatabase(), ctx, {
      enabled: data.get("enabled") === "on",
      deny: String(data.get("deny") ?? ""),
    });
  } catch (e) {
    if (e instanceof ZodError) return { error: t("error.code.validation_failed") };
    return formError(e);
  }
  revalidatePath("/discovery");
  return {};
}
