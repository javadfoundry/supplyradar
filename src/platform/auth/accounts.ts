// Rate-limited sign-in / sign-up (SECURITY.md §2): per IP and per account, generic errors.
import { APIError } from "better-auth/api";
import type { Db } from "../db";
import { Conflict, RateLimited, ValidationFailed } from "../errors";
import { bucketKey, type Limit, takeToken } from "../ratelimit";
import type { Auth } from "./config";
import type { SignInInput, SignUpInput } from "./contract";
import { recordAuthEvent } from "./events";

export const LIMITS = {
  signInAccount: { capacity: 5, refillSeconds: 60 },
  signInIp: { capacity: 20, refillSeconds: 15 },
  signUpIp: { capacity: 5, refillSeconds: 120 },
  inviteIp: { capacity: 20, refillSeconds: 30 },
  inviteAccount: { capacity: 5, refillSeconds: 60 },
} satisfies Record<string, Limit>;

export interface AuthDeps {
  auth: Auth;
  db: Db;
}
export interface RequestMeta {
  headers: Headers;
  /** Best-effort: without a trusted proxy the header can be spoofed; the account bucket still holds. */
  ip: string;
}

export async function guard(db: Db, scope: string, id: string, limit: Limit): Promise<void> {
  if (!(await takeToken(db, bucketKey(scope, id), limit))) throw new RateLimited();
}

export async function signIn(deps: AuthDeps, input: SignInInput, meta: RequestMeta) {
  await guard(deps.db, "signin-ip", meta.ip, LIMITS.signInIp);
  await guard(deps.db, "signin-account", input.email, LIMITS.signInAccount);
  const who = { ip: meta.ip, userAgent: meta.headers.get("user-agent") };
  let result: Awaited<ReturnType<typeof deps.auth.api.signInEmail>>;
  try {
    result = await deps.auth.api.signInEmail({ body: input, headers: meta.headers });
  } catch (e) {
    // One message for unknown email and wrong password.
    if (e instanceof APIError) {
      await recordAuthEvent(deps.db, { ...who, kind: "sign_in_failed", email: input.email });
      throw new ValidationFailed("Invalid credentials");
    }
    throw e;
  }
  await recordAuthEvent(deps.db, { ...who, kind: "sign_in", userId: result.user.id });
  return result;
}

export async function signUp(deps: AuthDeps, input: SignUpInput, meta: RequestMeta) {
  await guard(deps.db, "signup-ip", meta.ip, LIMITS.signUpIp);
  let result: Awaited<ReturnType<typeof deps.auth.api.signUpEmail>>;
  try {
    result = await deps.auth.api.signUpEmail({ body: input, headers: meta.headers });
  } catch (e) {
    if (e instanceof APIError) throw new Conflict("Sign-up failed");
    throw e;
  }
  await recordAuthEvent(deps.db, {
    kind: "sign_up",
    userId: result.user.id,
    ip: meta.ip,
    userAgent: meta.headers.get("user-agent"),
  });
  return result;
}
