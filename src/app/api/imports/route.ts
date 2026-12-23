// Upload. A route handler, because server actions cap the request body at 1 MB.
import { IMPORT_KINDS, MAX_FILE_BYTES, uploadImport } from "@/modules/io";
import { getBoss } from "@/modules/jobs";
import { requireViewer } from "@/platform/auth";
import { getDatabase } from "@/platform/db";
import { getEnv } from "@/platform/env";
import { DomainError } from "@/platform/errors";
import { getLogger } from "@/platform/logger";
import { getStorage } from "@/platform/storage";

export const dynamic = "force-dynamic";

const back = (location: string) => new Response(null, { status: 303, headers: { location } });
const CODES = ["size", "type", "zip", "bomb", "empty"];

/** Server actions check this themselves; a route handler must. */
function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  return Boolean(origin) && URL.parse(origin ?? "")?.host === request.headers.get("host");
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return new Response(null, { status: 403 });
  const { ctx } = await requireViewer();
  // The form overhead is small; anything far beyond the limit is refused before being read.
  if (Number(request.headers.get("content-length") ?? 0) > MAX_FILE_BYTES + 100_000) {
    return back("/imports?error=size");
  }
  const form = await request.formData();
  const file = form.get("file");
  const kind = IMPORT_KINDS.find((k) => k === form.get("kind"));
  if (!(file instanceof File) || !kind) return back("/imports?error=type");
  try {
    const env = getEnv();
    const { batchId } = await uploadImport(
      getDatabase(),
      await getBoss(env.DATABASE_URL),
      getStorage(),
      ctx,
      { kind, name: file.name, data: Buffer.from(await file.arrayBuffer()) },
    );
    return back(`/imports/${batchId}`);
  } catch (e) {
    if (e instanceof DomainError) {
      return back(`/imports?error=${CODES.includes(e.message) ? e.message : "denied"}`);
    }
    getLogger().error({ err: e }, "upload failed");
    return back("/imports?error=failed");
  }
}
