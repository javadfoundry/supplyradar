/** Fail fast at server boot on invalid environment (E0-S2). */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { getEnv } = await import("@/platform/env");
    getEnv();
  }
}
