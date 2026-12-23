import {
  discoveryQueue,
  type JobContext,
  registerHandler,
  siteQueue,
  type WorkerDeps,
} from "@/modules/jobs";
import { listMembers } from "@/platform/auth/members";
import type { Ctx } from "@/platform/context";
import { PermanentError } from "@/platform/errors";
import type { HttpClient } from "@/platform/http";
import { CONNECTORS, type Connector } from "./connectors";
import { runCampaign } from "./run";
import { type OperatorPolicy, runSiteFetch } from "./site";

/** A job acts with the requester's role as it is now, not as it was when queued. */
async function actor(deps: WorkerDeps, job: JobContext): Promise<Ctx> {
  const { workspaceId, userId } = job;
  if (!workspaceId || !userId) throw new PermanentError("tenant job without a workspace");
  const members = await listMembers(deps.database.db, workspaceId);
  const role = members.find((m) => m.userId === userId)?.role;
  if (!role) throw new PermanentError("the user is no longer a member");
  return { workspaceId, userId, role, requestId: job.jobId, source: "worker" };
}

export async function registerDiscoveryHandler(
  deps: WorkerDeps,
  options: {
    pollingIntervalSeconds?: number;
    connectors?: readonly Connector[];
    disabled?: readonly string[];
  } = {},
) {
  const { connectors = CONNECTORS, disabled = [], ...polling } = options;
  const usable = connectors.filter((c) => !disabled.includes(c.id));
  await registerHandler(
    deps,
    discoveryQueue,
    async ({ runId }, job) => {
      const ctx = await actor(deps, job);
      await runCampaign(
        { database: deps.database, connectors: usable, signal: job.signal },
        ctx,
        runId,
      );
    },
    polling,
  );
}

export async function registerSiteHandler(
  deps: WorkerDeps,
  options: { http: HttpClient; operator: OperatorPolicy; pollingIntervalSeconds?: number },
) {
  const { http, operator, ...polling } = options;
  await registerHandler(
    deps,
    siteQueue,
    async ({ fetchId }, job) => {
      const ctx = await actor(deps, job);
      await runSiteFetch(
        { database: deps.database, http, operator, signal: job.signal },
        ctx,
        fetchId,
      );
    },
    polling,
  );
}
