// Turns any sign-in failure (Firebase Auth SDK error, Cloud Function error, network failure) into ONE short, friendly sentence,
// and decides which failures are worth retrying. This file has no imports so it can be tested in plain Node.
// Nothing from the original error (code, message, stack) is ever shown to the person; only a short support reference
// that the server itself generated (6 hex characters) may be appended to "server" errors.
export const LOGIN_MESSAGES = {
  credentials:
    "Incorrect Login ID or Password. Please check your credentials and try again.",
  not_found: "No account found. Please check your Login ID and try again.",
  // Shown ONLY when there is real evidence that the browser could not reach the internet or the server (offline, fetch failed, no reply at all).
  network: "No Sufficient Internet, Try Again....",
  inactive: "This account is inactive. Please contact the administrator.",
  wrong_portal:
    "This account is not registered for this login portal. Please choose the correct portal and try again.",
  too_many: "Too many attempts. Please wait a few minutes and try again.",
  timeout: "The server took too long to answer. Please try again.",
  busy: "The sign-in service is busy right now. Please try again in a moment.",
  server:
    "Something went wrong on our side while signing you in. Please try again.",
  service:
    "Sign-in is temporarily unavailable. Please try again in a few minutes. If it continues, tell the administrator.",
  token: "Your sign-in could not be completed. Please try again.",
  session: "This login session is no longer valid. Please sign in again.",
  account_changed: "Your account was just updated. Please sign in again.",
  verification:
    "This browser could not be verified. Please refresh the page and try again.",
  script_load:
    "The sign-in files could not be loaded. Please refresh the page and try again.",
  loading: "Sign-in is still loading. Please wait a moment and try again.",
  unknown: "Sign-in failed. Please try again.",
};

/** Error type thrown by login(). `kind` is one of the keys above (or "validation" for a typing mistake caught before sign-in). */
export class LoginError extends Error {
  constructor(kind, message, extra = {}) {
    super(message || LOGIN_MESSAGES[kind] || LOGIN_MESSAGES.unknown);
    this.name = "LoginError";
    this.kind = kind;
    this.retryable = !!extra.retryable;
    if (extra.ref) this.ref = extra.ref;
  }
}

// Firebase Auth SDK codes
const AUTH_CREDENTIALS = [
  "auth/invalid-credential",
  "auth/wrong-password",
  "auth/invalid-email",
  "auth/missing-password",
  "auth/invalid-login-credentials",
  "auth/user-not-found",
];
const AUTH_INACTIVE = ["auth/user-disabled"];
const AUTH_TOO_MANY = ["auth/too-many-requests"];
const AUTH_NETWORK = ["auth/network-request-failed"];
const AUTH_TIMEOUT = ["auth/timeout"];
const AUTH_TOKEN = [
  "auth/invalid-custom-token",
  "auth/custom-token-mismatch",
  "auth/invalid-user-token",
  "auth/user-token-expired",
  "auth/id-token-expired",
  "auth/id-token-revoked",
];
const AUTH_SERVICE = [
  "auth/internal-error",
  "auth/operation-not-allowed",
  "auth/web-storage-unsupported",
];
const AUTH_VERIFY = [
  "auth/app-not-authorized",
  "auth/invalid-api-key",
  "auth/unauthorized-domain",
  "auth/app-check-token-error",
];
const REF = /^[0-9a-f]{6}$/;

/**
 * Classify a failure into one of the LOGIN_MESSAGES keys.
 *  - Wrong password / unknown credentials -> credentials (only for real Auth credential codes)
 *  - Paused account (server reason or Auth "user disabled") -> inactive
 *  - Only a real connectivity signal -> network: auth/network-request-failed, or a function call that never got ANY answer (err.noResponse),
 *    or a bare fetch TypeError. Anything else the server answered is a server-side problem and is described as such.
 * An unknown error is NEVER treated as a wrong password and never as an Internet problem.
 */
export function classifyLoginError(e) {
  const code = String((e && e.code) || "");
  const details =
    e && e.details && typeof e.details === "object" ? e.details : {};
  const reason = String(details.reason || "");
  if (reason === "inactive") return "inactive";
  if (reason === "wrong_portal") return "wrong_portal";
  if (reason === "no_profile") return "not_found";
  if (reason === "token_signing") return "service";
  if (reason === "account_changed") return "account_changed";
  if (reason === "busy" || reason === "attempt_reused") return "busy";
  if (reason === "session") return "session";
  if (AUTH_TOO_MANY.includes(code)) return "too_many";
  if (AUTH_INACTIVE.includes(code)) return "inactive";
  if (AUTH_CREDENTIALS.includes(code)) return "credentials";
  if (AUTH_NETWORK.includes(code)) return "network";
  if (AUTH_TIMEOUT.includes(code)) return "timeout";
  if (AUTH_TOKEN.includes(code)) return "token";
  if (AUTH_SERVICE.includes(code)) return "service";
  if (AUTH_VERIFY.includes(code)) return "verification";
  if (code.startsWith("functions/")) {
    const c = code.slice("functions/".length);
    if (c === "internal") return e.noResponse ? "network" : "server";
    if (c === "unavailable" || c === "aborted") return "busy";
    if (c === "deadline-exceeded") return "timeout";
    if (c === "resource-exhausted") return "too_many";
    if (c === "unauthenticated") return "token";
    if (c === "permission-denied" || c === "failed-precondition")
      return "verification";
    if (c === "not-found" || c === "unimplemented") return "service";
    return "unknown";
  }
  if (e && e.noResponse) return "network";
  if (
    e &&
    e.name === "TypeError" &&
    /failed to fetch|networkerror|load failed|network request failed/i.test(
      String(e.message || ""),
    )
  )
    return "network";
  return "unknown";
}

/** Always returns a LoginError carrying the friendly text. Already-friendly LoginErrors pass through unchanged. */
export function toLoginError(e) {
  if (e instanceof LoginError) return e;
  const kind = classifyLoginError(e);
  const ref =
    e &&
    e.details &&
    typeof e.details === "object" &&
    REF.test(String(e.details.ref || ""))
      ? String(e.details.ref)
      : "";
  const text =
    ref && (kind === "server" || kind === "service")
      ? `${LOGIN_MESSAGES[kind]} Reference: ${ref}.`
      : undefined;
  return new LoginError(kind, text, {
    retryable: maxRetriesFor(kind) > 0,
    ref,
  });
}

/** How many extra attempts a kind of failure deserves. Wrong credentials, paused accounts, wrong portal, permission, session and
 *  verification problems are NEVER retried: repeating them cannot help and would only hammer the sign-in endpoint. */
const MAX_RETRIES = {
  network: 2,
  timeout: 2,
  busy: 2,
  server: 1,
  service: 1,
  account_changed: 1,
};
export const maxRetriesFor = (kind) => MAX_RETRIES[kind] || 0;

/** Delay before retry number `n` (0-based): 0.8 s, 1.6 s, ... plus a little jitter so a class signing in together does not retry in lockstep. */
export const backoffMs = (n, random = Math.random) =>
  800 * 2 ** n + Math.floor(random() * 250);

/**
 * Run `step(attempt, remainingMs)` with a small, bounded retry for genuinely transient failures only.
 *  - `step` must be safe to repeat (idempotent). The caller is responsible for that, e.g. registerSession carries an attempt id.
 *  - At most `maxAttempts` tries in total, never past `deadlineMs`, and each failure kind has its own ceiling (see MAX_RETRIES).
 *  - Resolves with step's value, or rejects with the LoginError of the LAST failure.
 */
export async function withRetry(
  step,
  {
    maxAttempts = 3,
    deadlineMs = 50_000,
    sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
    now = Date.now,
    random = Math.random,
    onRetry,
  } = {},
) {
  const start = now();
  const used = {};
  for (let attempt = 0; ; attempt++) {
    const remaining = deadlineMs - (now() - start);
    try {
      return await step(attempt, Math.max(remaining, 1000));
    } catch (e) {
      const err = toLoginError(e);
      used[err.kind] = (used[err.kind] || 0) + 1;
      const wait = backoffMs(attempt, random);
      const canRetry =
        attempt + 1 < maxAttempts &&
        used[err.kind] <= maxRetriesFor(err.kind) &&
        now() - start + wait + 1000 < deadlineMs;
      if (!canRetry) throw err;
      if (onRetry) onRetry(attempt + 1, err);
      await sleep(wait);
    }
  }
}
