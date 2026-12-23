import { importQueue, registerHandler, type WorkerDeps } from "@/modules/jobs";
import { listMembers } from "@/platform/auth/members";
import type { Ctx } from "@/platform/context";
import { PermanentError } from "@/platform/errors";
import type { StoragePort } from "@/platform/storage";
import { commitImport, failImport, parseImport, validateImport } from "./process";

const PHASES = { parse: parseImport, validate: validateImport, commit: commitImport };

export async function registerImportHandler(
  deps: WorkerDeps & { storage: StoragePort },
  options: { pollingIntervalSeconds?: number } = {},
) {
  await registerHandler(
    deps,
    importQueue,
    async ({ batchId, phase }, job) => {
      const { workspaceId, userId } = job;
      if (!workspaceId || !userId) throw new PermanentError("tenant job without a workspace");
      // The role is read now: a member removed since the upload imports nothing.
      const members = await listMembers(deps.database.db, workspaceId);
      const role = members.find((m) => m.userId === userId)?.role;
      if (!role) throw new PermanentError("the user is no longer a member");
      const ctx: Ctx = { workspaceId, userId, role, requestId: job.jobId, source: "worker" };
      try {
        await PHASES[phase]({ ...deps, signal: job.signal }, ctx, batchId);
      } catch (e) {
        if (job.attempt > importQueue.retryLimit) {
          await failImport(deps.database, ctx, batchId, "failed");
        }
        throw e;
      }
    },
    options,
  );
}
