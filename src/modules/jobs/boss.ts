import { PgBoss } from "pg-boss";
import { QUEUE_SCHEMA } from "./contract";

/**
 * Runtime pg-boss instance (role wf_app: no DDL). Only the worker supervises and schedules.
 * The extra intervals exist so tests can detect lost jobs quickly.
 */
export function createBoss(
  connectionString: string,
  options: {
    worker?: boolean;
    superviseIntervalSeconds?: number;
    monitorIntervalSeconds?: number;
  } = {},
): PgBoss {
  const { worker = false, ...intervals } = options;
  return new PgBoss({
    connectionString,
    schema: QUEUE_SCHEMA,
    migrate: false,
    createSchema: false,
    supervise: worker,
    schedule: worker,
    max: worker ? 8 : 2,
    ...intervals,
  });
}

let sender: Promise<PgBoss> | undefined;

/** The web process's shared instance: it only sends jobs. */
export function getBoss(connectionString: string): Promise<PgBoss> {
  sender ??= (async () => {
    const boss = createBoss(connectionString);
    boss.on("error", () => {});
    await boss.start();
    return boss;
  })().catch((e) => {
    sender = undefined;
    throw e;
  });
  return sender;
}
