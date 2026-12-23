// Shared by the download routes: session, authorization errors, attachment headers.
import type { Download } from "@/modules/io";
import { requireViewer } from "@/platform/auth";
import type { Ctx } from "@/platform/context";
import { DomainError } from "@/platform/errors";
import { getLogger } from "@/platform/logger";

const STATUS: Partial<Record<string, number>> = {
  forbidden: 403,
  not_found: 404,
  validation_failed: 400,
  conflict: 409,
};

export async function attachment(build: (ctx: Ctx) => Promise<Download>): Promise<Response> {
  const { ctx } = await requireViewer();
  try {
    const file = await build(ctx);
    return new Response(file.stream, {
      headers: {
        "content-type": file.type,
        "content-disposition": `attachment; filename="${file.name}"`,
        "x-content-type-options": "nosniff",
        "cache-control": "no-store",
      },
    });
  } catch (e) {
    if (e instanceof DomainError) return new Response(null, { status: STATUS[e.code] ?? 400 });
    getLogger().error({ err: e }, "download failed");
    return new Response(null, { status: 500 });
  }
}
