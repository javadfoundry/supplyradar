// Owner-only (run by `migrate`): installs pg-boss, creates queues and grants the runtime role.
import { Pool } from "pg";
import { PgBoss } from "pg-boss";
import { deadLetterName, QUEUE_SCHEMA, type QueueDefinition } from "./contract";

export async function createQueues(
  boss: PgBoss,
  queues: readonly QueueDefinition<never>[],
): Promise<void> {
  for (const q of queues) {
    const options = {
      retryLimit: q.retryLimit,
      retryDelay: q.retryDelay,
      retryBackoff: q.retryBackoff,
      expireInSeconds: q.expireInSeconds,
    };
    const deadLetter = deadLetterName(q.name);
    await boss.createQueue(deadLetter);
    // "exclusive": at most one queued or active job per singleton key.
    await boss.createQueue(q.name, { ...options, deadLetter, policy: "exclusive" });
    await boss.updateQueue(q.name, { ...options, deadLetter });
  }
}

export async function setupQueueSchema(
  ownerUrl: string,
  queues: readonly QueueDefinition<never>[],
): Promise<void> {
  const boss = new PgBoss({
    connectionString: ownerUrl,
    schema: QUEUE_SCHEMA,
    supervise: false,
    schedule: false,
    max: 2,
  });
  boss.on("error", (err) => console.error(err));
  await boss.start();
  try {
    await createQueues(boss, queues);
  } finally {
    await boss.stop({ graceful: false });
  }
  const pool = new Pool({ connectionString: ownerUrl, max: 1 });
  try {
    await pool.query(`
      GRANT USAGE ON SCHEMA ${QUEUE_SCHEMA} TO wf_app;
      GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ${QUEUE_SCHEMA} TO wf_app;
      GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA ${QUEUE_SCHEMA} TO wf_app;
      GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA ${QUEUE_SCHEMA} TO wf_app;
    `);
  } finally {
    await pool.end();
  }
}
