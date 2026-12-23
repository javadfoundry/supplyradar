import { discoveryQueue, registerHandler, type WorkerDeps } from "@/modules/jobs";
import { listMembers } from "@/platform/auth/members";
import type { Ctx } from "@/platform/context";
import { PermanentError } from "@/platform/errors";
import { CONNECTORS, type Connector } from "./connectors";
import { runCampaign } from "./run";

export async function registerDiscoveryHandler(
  deps: WorkerDeps,
  options: { pollingIntervalSeconds?: number; connectors?: readonly Connector[] } = {},
) {
  const { connectors = CONNECTORS, ...polling } = options;
  await registerHandler(
    deps,
    discoveryQueue,
    async ({ runId }, job) => {
      const { workspaceId, userId } = job;
      if (!workspaceId || !userId) throw new PermanentError("tenant job without a workspace");
      const members = await listMembers(deps.database.db, workspaceId);
      const role = members.find((m) => m.userId === userId)?.role;
      if (!role) throw new PermanentError("the user is no longer a member");
      const ctx: Ctx = { workspaceId, userId, role, requestId: job.jobId, source: "worker" };
      await runCampaign({ database: deps.database, connectors, signal: job.signal }, ctx, runId);
    },
    polling,
  );
}
