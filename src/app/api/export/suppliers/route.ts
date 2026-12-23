import { exportFormat, exportSuppliers } from "@/modules/io";
import { getDatabase } from "@/platform/db";
import { attachment } from "../../download";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const { format, ...query } = Object.fromEntries(new URL(request.url).searchParams);
  return attachment((ctx) =>
    exportSuppliers(getDatabase(), ctx, query, exportFormat.parse(format)),
  );
}
