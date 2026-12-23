/** Only invitation links may be returned to after sign-in (no open redirect). */
export function safeNext(value: unknown): string | undefined {
  return typeof value === "string" && /^\/invite\/[A-Za-z0-9_-]{43}$/.test(value)
    ? value
    : undefined;
}
