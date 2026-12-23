"use strict";
// Device sessions. Firebase cannot revoke ONE device's token, so every login is registered here and gets a
// custom token carrying a session id (claim "bsid"). Functions and sensitive rules reject a revoked bsid, and
// the browser/app watches its own session document and signs out the moment it is revoked.
const { isDeepStrictEqual } = require("node:util");
const { onCall } = require("./safe-call"); // an unexpected crash becomes a short message with a log reference, never a bare "internal"
const {
  db,
  auth,
  HttpsError,
  callOpts,
  hotOpts,
  SESSION_LIMITS,
  nowIso,
  claimsFromUser,
  assignedClasses,
  requireSession,
  requireRegisteredSession,
  throttle,
  validSessionId,
  activeAccount,
  unrevokedSession,
  FieldValue,
  bad,
} = require("./common");

const PLATFORMS = ["web", "android"];
// Login gets its own option set so cold starts can be removed for login ONLY (MIN_INSTANCES_LOGIN=1 in functions/.env) without
// paying for always-on instances of every other "hot" function. Unset = same behaviour as before.
const loginOpts = {
  ...hotOpts,
  minInstances:
    process.env.MIN_INSTANCES_LOGIN !== undefined
      ? Number(process.env.MIN_INSTANCES_LOGIN)
      : hotOpts.minInstances,
};
const ATTEMPT_ID = /^[A-Za-z0-9_-]{16,64}$/;

/** Firestore signals "try again" (deadline exceeded 4, aborted 10, unavailable 14) with numeric codes. Those become a retryable `unavailable`
 *  with a machine-readable reason; every other unexpected error is left for safe-call to log with a reference id. */
function transient(e) {
  const code = Number(e && e.code);
  return (
    [4, 10, 14].includes(code) ||
    /\b(ABORTED|UNAVAILABLE|DEADLINE_EXCEEDED)\b/.test(
      String((e && e.message) || ""),
    )
  );
}

/** Closes a session created by an attempt whose reply never reached the browser, so it cannot count against the device limit. */
async function cancelAttempt(uid, attemptId) {
  if (!ATTEMPT_ID.test(String(attemptId || ""))) throw bad("Invalid request.");
  const userRef = db.doc(`users/${uid}`);
  const ref = userRef.collection("sessions").doc(attemptId);
  await db.runTransaction(async (tx) => {
    const [profile, session] = await Promise.all([
      tx.get(userRef),
      tx.get(ref),
    ]);
    if (
      !session.exists ||
      session.get("attempt_id") !== attemptId ||
      session.get("revoked_at") !== null
    )
      return;
    tx.update(ref, { revoked_at: nowIso(), revoked_reason: "login-aborted" });
    if (profile.exists)
      tx.update(userRef, {
        storage_session_ids: FieldValue.arrayRemove(attemptId),
      });
  });
  return { ok: true };
}

/**
 * Called right after email+password sign-in. Enforces the per-platform limit and returns a session token.
 * Safe to repeat: the browser sends one `attemptId` per sign-in attempt and that id becomes the session id, so a retry after a lost reply
 * returns the SAME session (with a fresh token) instead of creating a second one or signing another device out.
 * Failure reasons the browser can act on (details.reason): no_profile, wrong_portal, inactive, token_signing, account_changed, busy, attempt_reused.
 */
exports.registerSession = onCall(loginOpts, async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Please sign in.");
  const uid = request.auth.uid;
  const data = request.data || {};
  if (data.cancelAttempt !== undefined)
    return cancelAttempt(uid, data.cancelAttempt);
  throttle(uid, "session-register", 30, 60000);
  const platform = data.platform;
  const portal = data.portal;
  if (!PLATFORMS.includes(platform)) throw bad("Unsupported platform.");
  if (!["student", "teacher"].includes(portal))
    throw bad("Unsupported login portal.");
  if (data.attemptId !== undefined && !ATTEMPT_ID.test(String(data.attemptId)))
    throw bad("Invalid request.");
  const attemptId =
    data.attemptId === undefined ? null : String(data.attemptId);
  const label = String(data.deviceLabel || "").slice(0, 120);

  const userRef = db.doc(`users/${uid}`);
  let userSnap;
  try {
    userSnap = await userRef.get();
  } catch (e) {
    if (transient(e))
      throw new HttpsError(
        "unavailable",
        "Sign-in is busy. Please try again.",
        { reason: "busy" },
      );
    throw e;
  }
  // `details.reason` lets the browser tell the difference between "no such account", "paused account" and "wrong portal"
  // without parsing English text. The messages stay readable, but no internal detail is ever put in them.
  if (!userSnap.exists)
    throw new HttpsError(
      "not-found",
      "No BCC account was found for this login.",
      { reason: "no_profile" },
    );
  const u = userSnap.data();
  // The administrator signs in on the Teacher card. The role is read from the trusted profile here; the browser's "ADMIN" shortcut proves nothing.
  const portalRoleOk =
    portal === "teacher"
      ? ["teacher", "admin"].includes(u.role)
      : u.role === portal;
  if (!portalRoleOk)
    throw new HttpsError(
      "permission-denied",
      "This account is not registered for this login portal.",
      { reason: "wrong_portal" },
    );
  if (!activeAccount(u, u.role))
    throw new HttpsError(
      "permission-denied",
      "This account is paused. Please contact the centre.",
      { reason: "inactive" },
    );
  // A BCC session token must never bootstrap its own replacement after revocation.
  if (request.auth.token?.bsid !== undefined)
    throw new HttpsError("unauthenticated", "Sign in again with your credentials.");
  const limit = SESSION_LIMITS[u.role] || 2;

  const sessionsCol = db.collection(`users/${uid}/sessions`);
  const newRef = attemptId ? sessionsCol.doc(attemptId) : sessionsCol.doc(); // the id is known before anything is written, so the token can be made first

  // Make the sign-in token BEFORE touching any session. If signing fails (for example the function's service account lacks
  // permission to sign tokens), nothing has been written: no other device of this person is signed out and no orphan session is left.
  const claims = claimsFromUser(u);
  let customToken;
  try {
    customToken = await auth.createCustomToken(uid, {
      ...claims,
      bsid: newRef.id,
    });
  } catch (e) {
    // The real reason (usually iam.serviceAccounts.signBlob denied) goes to Cloud Logging only, never to the browser.
    console.error(
      "registerSession: createCustomToken failed:",
      e && e.code,
    );
    throw new HttpsError("unavailable", "Login is temporarily unavailable.", {
      reason: "token_signing",
    });
  }

  // housekeeping (forget sessions closed more than 30 days ago) runs at the same time as the session transaction, not after it
  const prune = (async () => {
    try {
      const old = await sessionsCol
        .where(
          "revoked_at",
          "<",
          new Date(Date.now() - 30 * 864e5).toISOString(),
        )
        .limit(20)
        .get();
      if (!old.empty) {
        const b = db.batch();
        old.forEach((d) => b.delete(d.ref));
        await b.commit();
      }
    } catch (e) {
      console.warn("session prune skipped");
    }
  })();
  let replaced,
    replayed = false;
  try {
    replaced = await db.runTransaction(async (tx) => {
      const latest = (await tx.get(userRef)).data();
      if (!activeAccount(latest, u.role))
        throw new HttpsError(
          "permission-denied",
          "This account is paused. Please contact the centre.",
          { reason: "inactive" },
        );
      if (!isDeepStrictEqual(claimsFromUser(latest), claims))
        throw new HttpsError(
          "failed-precondition",
          "Your account changed. Please sign in again.",
          { reason: "account_changed" },
        );
      if (attemptId) {
        const existing = await tx.get(newRef);
        if (existing.exists) {
          // Same attempt, repeated: hand back the session that attempt already created. Anything else using this id is refused.
          if (
            existing.get("attempt_id") === attemptId &&
            existing.get("revoked_at") === null &&
            existing.get("platform") === platform
          ) {
            replayed = true;
            return 0;
          }
          throw new HttpsError(
            "aborted",
            "This sign-in attempt can no longer be used. Please try again.",
            { reason: "attempt_reused" },
          );
        }
      }
      const active = await tx.get(sessionsCol.where("revoked_at", "==", null));
      const mine = active.docs
        .filter((d) => d.get("platform") === platform)
        .sort((a, b) =>
          String(a.get("created_at")).localeCompare(
            String(b.get("created_at")),
          ),
        );
      let removed = 0;
      // after adding the new one there must be at most `limit`: revoke the oldest ones
      while (mine.length + 1 - removed > limit) {
        tx.update(mine[removed].ref, {
          revoked_at: nowIso(),
          revoked_reason: "replaced",
        });
        removed++;
      }
      tx.set(newRef, {
        platform,
        device_label: label,
        created_at: nowIso(),
        last_seen_at: nowIso(),
        revoked_at: null,
        ...(attemptId ? { attempt_id: attemptId } : {}),
      });
      const replacedIds = new Set(
        mine.slice(0, removed).map((session) => session.id),
      );
      const storageSessions = active.docs
        .map((session) => session.id)
        .filter((id) => !replacedIds.has(id));
      const patch = { storage_session_ids: [...storageSessions, newRef.id] };
      if (u.role === "teacher")
        patch["teacher.assigned_class_nos"] = assignedClasses(latest);
      tx.update(userRef, patch);
      return removed;
    });
  } catch (e) {
    if (!(e instanceof HttpsError) && transient(e)) {
      console.warn(
        "registerSession: transaction did not complete (retryable):",
        e && e.code,
      );
      throw new HttpsError(
        "unavailable",
        "Sign-in is busy. Please try again.",
        { reason: "busy" },
      );
    }
    throw e;
  }
  await prune;
  const profile = {
    role: u.role,
    full_name: u.full_name,
    login_id: u.login_id,
    is_active: u.is_active,
    photo_path: u.photo_path || null,
    last_notif_seen_at: u.last_notif_seen_at || null,
    student: u.student || null,
    teacher: u.teacher || null,
    parent: u.parent || null,
  };
  return {
    customToken,
    sessionId: newRef.id,
    replaced_sessions: replaced,
    allowed_sessions: limit,
    replayed,
    profile,
  };
});

/** Remove an owned session from both representations without needing an active account. */
async function closeSession(uid, sid, reason) {
  const user = db.doc(`users/${uid}`);
  const ref = user.collection("sessions").doc(sid);
  return db.runTransaction(async (tx) => {
    const [profile, session] = await tx.getAll(user, ref);
    if (profile.exists)
      tx.update(user, { storage_session_ids: FieldValue.arrayRemove(sid) });
    if (!unrevokedSession(session)) return false;
    tx.update(ref, { revoked_at: nowIso(), revoked_reason: reason });
    return true;
  });
}

/** Sign out this device only. */
exports.logoutSession = onCall(callOpts, async (request) => {
  const sid = request.auth?.token.bsid;
  if (validSessionId(sid)) await closeSession(request.auth.uid, sid, "logout");
  return { ok: true };
});

/** Sign out another of my own devices. */
exports.revokeMySession = onCall(callOpts, async (request) => {
  // Cleanup only. An inactive owner may reduce access, never refresh it.
  const me = await requireRegisteredSession(request);
  const id = request.data?.sessionId;
  if (!validSessionId(id) || id === me.token.bsid)
    throw bad("Choose another device.");
  const caller = db.doc(`users/${me.uid}/sessions/${me.token.bsid}`);
  const user = caller.parent.parent;
  const target = caller.parent.doc(id);
  const ok = await db.runTransaction(async (tx) => {
    const [profile, current, session] = await tx.getAll(user, caller, target);
    if (!unrevokedSession(current))
      throw new HttpsError(
        "unauthenticated",
        "This login session was replaced. Please sign in again.",
      );
    if (profile.exists)
      tx.update(user, { storage_session_ids: FieldValue.arrayRemove(id) });
    if (!unrevokedSession(session)) return false;
    tx.update(target, { revoked_at: nowIso(), revoked_reason: "user" });
    return true;
  });
  return { ok };
});

/** Update the activity timestamp and initialize Storage access for a legacy session. */
exports.touchSession = onCall(callOpts, async (request) => {
  const me = await requireSession(request);
  const user = db.doc(`users/${me.uid}`);
  const ref = user.collection("sessions").doc(me.token.bsid);
  await db.runTransaction(async (tx) => {
    const [profile, session] = await tx.getAll(user, ref);
    if (!activeAccount(profile.data(), me.role))
      throw new HttpsError("permission-denied", "This account is not active.");
    if (!unrevokedSession(session))
      throw new HttpsError(
        "unauthenticated",
        "This login session was replaced. Please sign in again.",
      );
    const storageSessions = profile.get("storage_session_ids");
    if (
      !Array.isArray(storageSessions) ||
      !storageSessions.includes(me.token.bsid)
    )
      tx.update(user, {
        storage_session_ids: FieldValue.arrayUnion(me.token.bsid),
      });
    tx.update(ref, { last_seen_at: nowIso() });
  });
  return { ok: true };
});
