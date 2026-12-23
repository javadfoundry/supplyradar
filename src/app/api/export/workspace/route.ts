import { exportWorkspace } from "@/modules/io";
import { getDatabase } from "@/platform/db";
import { attachment } from "../../download";

export const dynamic = "force-dynamic";

export function GET() {
  return attachment((ctx) => exportWorkspace(getDatabase(), ctx));
}
