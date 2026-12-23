import { exportFormat, IMPORT_KINDS, templateFile } from "@/modules/io";
import { attachment } from "../../download";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const kind = IMPORT_KINDS.find((k) => k === params.get("kind")) ?? "suppliers";
  return attachment(() => templateFile(kind, exportFormat.parse(params.get("format"))));
}
