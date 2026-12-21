import pino, { type DestinationStream, type Logger, type LoggerOptions } from "pino";
import { getEnv } from "./env";

/** Redaction paths (SECURITY.md §7). `*.x` covers one nesting level. */
const SENSITIVE = [
  "authorization",
  "cookie",
  "set-cookie",
  "password",
  "token",
  "accessToken",
  "refreshToken",
  "apiKey",
  "secret",
  "credentials",
  "APP_ENCRYPTION_KEY",
  "DATABASE_URL",
];
export const REDACT_PATHS = SENSITIVE.flatMap((k) => [
  k,
  `*.${k}`,
  `req.headers.${k}`,
  `headers.${k}`,
]);

export function createLogger(options: LoggerOptions = {}, destination?: DestinationStream): Logger {
  return pino(
    {
      redact: { paths: REDACT_PATHS, censor: "[REDACTED]" },
      timestamp: pino.stdTimeFunctions.isoTime,
      formatters: { level: (label) => ({ level: label }) },
      ...options,
    },
    destination,
  );
}

let root: Logger | undefined;

/** Process-wide logger. Use `.child({ requestId })` / `.child({ jobId })` for correlation. */
export function getLogger(): Logger {
  root ??= createLogger({ level: getEnv().LOG_LEVEL });
  return root;
}
