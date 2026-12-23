import { notFound } from "next/navigation";
import { z } from "zod";
import { getSupplier } from "@/modules/suppliers";
import type { Ctx } from "@/platform/context";
import { getDatabase } from "@/platform/db";
import { NotFound } from "@/platform/errors";

export async function loadSupplier(ctx: Ctx, id: string) {
  if (!z.uuid().safeParse(id).success) notFound();
  try {
    return await getSupplier(getDatabase(), ctx, id);
  } catch (e) {
    if (e instanceof NotFound) notFound();
    throw e;
  }
}
