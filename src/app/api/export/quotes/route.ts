import { z } from "zod";
import { exportFormat, exportQuotes } from "@/modules/io";
import { getDatabase } from "@/platform/db";
import { ValidationFailed } from "@/platform/errors";
import { attachment } from "../../download";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  return attachment(async (ctx) => {
    const project = z.uuid().safeParse(params.get("project"));
    if (!project.success) throw new ValidationFailed("project");
    const format = exportFormat.parse(params.get("format"));
    return exportQuotes(getDatabase(), ctx, project.data, format);
  });
}
