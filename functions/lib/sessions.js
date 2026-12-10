'use strict';
// Device sessions. Firebase cannot revoke ONE device's token, so every login is registered here and gets a
// custom token carrying a session id (claim "bsid"). Functions and sensitive rules reject a revoked bsid, and
// the browser/app watches its own session document and signs out the moment it is revoked.
const { isDeepStrictEqual } = require('node:util');
const { onCall } = require('firebase-functions/v2/https');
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
    validSessionId,
    activeAccount,
    unrevokedSession,
    FieldValue,
    bad
} = require('./common');

const PLATFORMS = ['web', 'android'];

/** Called right after email+password sign-in. Enforces the per-platform limit and returns a session token. */
exports.registerSession = onCall(hotOpts, async request => {
    if (!request.auth) throw new HttpsError('unauthenticated', 'Please sign in.');
    const uid = request.auth.uid;
    const platform = request.data && request.data.platform;
    const portal = request.data && request.data.portal;
    if (!PLATFORMS.includes(platform)) throw bad('Unsupported platform.');
    if (!['student', 'teacher'].includes(portal)) throw bad('Unsupported login portal.');
    const label = String((request.data && request.data.deviceLabel) || '').slice(0, 120);

    const userRef = db.doc(`users/${uid}`);
    const userSnap = await userRef.get();
    // `details.reason` lets the browser tell the difference between "no such account", "paused account" and "wrong portal"
    // without parsing English text. The messages stay readable, but no internal detail is ever put in them.
    if (!userSnap.exists) throw new HttpsError('not-found', 'No BCC account was found for this login.', { reason: 'no_profile' });
    const u = userSnap.data();
    const portalRoleOk = portal === 'teacher' ? ['teacher', 'admin'].includes(u.role) : u.role === portal;
    if (!portalRoleOk)
        throw new HttpsError('permission-denied', 'This account is not registered for this login portal.', { reason: 'wrong_portal' });
    if (!activeAccount(u, u.role))
        throw new HttpsError('permission-denied', 'This account is paused. Please contact the centre.', { reason: 'inactive' });
    const limit = SESSION_LIMITS[u.role] || 2;

    const sessionsCol = db.collection(`users/${uid}/sessions`);
    const newRef = sessionsCol.doc(); // the id is known before anything is written, so the token can be made first

    // Make the sign-in token BEFORE touching any session. If signing fails (for example the function's service account lacks
    // permission to sign tokens), nothing has been written: no other device of this person is signed out and no orphan session is left.
    const claims = claimsFromUser(u);
    let customToken;
    try {
        customToken = await auth.createCustomToken(uid, { ...claims, bsid: newRef.id });
    } catch (e) {
        // The real reason (usually iam.serviceAccounts.signBlob denied) goes to Cloud Logging only, never to the browser.
        console.error('registerSession: createCustomToken failed:', e && e.code, e && e.message);
        throw new HttpsError('unavailable', 'Login is temporarily unavailable.', { reason: 'token_signing' });
    }

    // housekeeping (forget sessions closed more than 30 days ago) runs at the same time as the session transaction, not after it
    const prune = (async () => {
        try {
            const old = await sessionsCol
                .where('revoked_at', '<', new Date(Date.now() - 30 * 864e5).toISOString())
                .limit(20)
                .get();
            if (!old.empty) {
                const b = db.batch();
                old.forEach(d => b.delete(d.ref));
                await b.commit();
            }
        } catch (e) {
            console.warn('session prune skipped', e.message);
        }
    })();
    const replaced = await db.runTransaction(async tx => {
        const latest = (await tx.get(userRef)).data();
        if (!activeAccount(latest, u.role))
            throw new HttpsError('permission-denied', 'This account is paused. Please contact the centre.', { reason: 'inactive' });
        if (!isDeepStrictEqual(claimsFromUser(latest), claims))
            throw new HttpsError('failed-precondition', 'Your account changed. Please sign in again.');
        const active = await tx.get(sessionsCol.where('revoked_at', '==', null));
        const mine = active.docs.filter(d => d.get('platform') === platform).sort((a, b) => String(a.get('created_at')).localeCompare(String(b.get('created_at'))));
        let removed = 0;
        // after adding the new one there must be at most `limit`: revoke the oldest ones
        while (mine.length + 1 - removed > limit) {
            tx.update(mine[removed].ref, { revoked_at: nowIso(), revoked_reason: 'replaced' });
            removed++;
        }
        tx.set(newRef, {
            platform,
            device_label: label,
            created_at: nowIso(),
            last_seen_at: nowIso(),
            revoked_at: null
        });
        const replacedIds = new Set(mine.slice(0, removed).map(session => session.id));
        const storageSessions = active.docs.map(session => session.id).filter(id => !replacedIds.has(id));
        const patch = { storage_session_ids: [...storageSessions, newRef.id] };
        if (u.role === 'teacher') patch['teacher.assigned_class_nos'] = assignedClasses(latest);
        tx.update(userRef, patch);
        return removed;
    });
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
        parent: u.parent || null
    };
    return {
        customToken,
        sessionId: newRef.id,
        replaced_sessions: replaced,
        allowed_sessions: limit,
        profile
    };
});

/** Remove an owned session from both representations without needing an active account. */
async function closeSession(uid, sid, reason) {
    const user = db.doc(`users/${uid}`);
    const ref = user.collection('sessions').doc(sid);
    return db.runTransaction(async tx => {
        const [profile, session] = await tx.getAll(user, ref);
        if (profile.exists) tx.update(user, { storage_session_ids: FieldValue.arrayRemove(sid) });
        if (!unrevokedSession(session)) return false;
        tx.update(ref, { revoked_at: nowIso(), revoked_reason: reason });
        return true;
    });
}

/** Sign out this device only. */
exports.logoutSession = onCall(callOpts, async request => {
    const sid = request.auth?.token.bsid;
    if (validSessionId(sid)) await closeSession(request.auth.uid, sid, 'logout');
    return { ok: true };
});

/** Sign out another of my own devices. */
exports.revokeMySession = onCall(callOpts, async request => {
    const me = await requireRegisteredSession(request);
    const id = request.data?.sessionId;
    if (!validSessionId(id) || id === me.token.bsid) throw bad('Choose another device.');
    const caller = db.doc(`users/${me.uid}/sessions/${me.token.bsid}`);
    const user = caller.parent.parent;
    const target = caller.parent.doc(id);
    const ok = await db.runTransaction(async tx => {
        const [profile, current, session] = await tx.getAll(user, caller, target);
        if (!unrevokedSession(current))
            throw new HttpsError('unauthenticated', 'This login session was replaced. Please sign in again.');
        if (profile.exists) tx.update(user, { storage_session_ids: FieldValue.arrayRemove(id) });
        if (!unrevokedSession(session)) return false;
        tx.update(target, { revoked_at: nowIso(), revoked_reason: 'user' });
        return true;
    });
    return { ok };
});

/** Update the activity timestamp and initialize Storage access for a legacy session. */
exports.touchSession = onCall(callOpts, async request => {
    const me = await requireSession(request);
    const user = db.doc(`users/${me.uid}`);
    const ref = user.collection('sessions').doc(me.token.bsid);
    await db.runTransaction(async tx => {
        const [profile, session] = await tx.getAll(user, ref);
        if (!activeAccount(profile.data(), me.role))
            throw new HttpsError('permission-denied', 'This account is not active.');
        if (!unrevokedSession(session))
            throw new HttpsError('unauthenticated', 'This login session was replaced. Please sign in again.');
        const storageSessions = profile.get('storage_session_ids');
        if (!Array.isArray(storageSessions) || !storageSessions.includes(me.token.bsid))
            tx.update(user, { storage_session_ids: FieldValue.arrayUnion(me.token.bsid) });
        tx.update(ref, { last_seen_at: nowIso() });
    });
    return { ok: true };
});
