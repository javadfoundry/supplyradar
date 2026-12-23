import { z } from "zod";
import { getImport, importReport } from "@/modules/io";
import { getDatabase } from "@/platform/db";
import { NotFound } from "@/platform/errors";
import { attachment } from "../../../download";

export const dynamic = "force-dynamic";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = z.uuid().safeParse((await params).id);
  return attachment(async (ctx) => {
    if (!id.success) throw new NotFound("Import not found");
    const { batch } = await getImport(getDatabase(), ctx, id.data);
    return importReport(getDatabase(), ctx, batch.id, batch.headers ?? []);
  });
}
