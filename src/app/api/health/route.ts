// Liveness: the process is up and serving. No dependencies checked (see /api/ready).
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json({ status: "ok" });
}
