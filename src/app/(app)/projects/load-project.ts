import { notFound } from "next/navigation";
import { z } from "zod";
import { getProject } from "@/modules/projects";
import type { Ctx } from "@/platform/context";
import { getDatabase } from "@/platform/db";
import { NotFound } from "@/platform/errors";

/** A malformed or foreign id is simply "not found". */
export async function loadProject(ctx: Ctx, id: string) {
  if (!z.uuid().safeParse(id).success) notFound();
  try {
    return await getProject(getDatabase(), ctx, id);
  } catch (e) {
    if (e instanceof NotFound) notFound();
    throw e;
  }
}
