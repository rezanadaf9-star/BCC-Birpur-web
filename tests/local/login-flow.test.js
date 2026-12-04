'use strict';
// Login fix tests. Run:  node tests/local/login-flow.test.js
// 1) the error-message mapping used by the three portals (js/core/login-errors.js)
// 2) the real registerSession function against the in-memory fake (role check, paused account, wrong portal, token-signing failure)
// LOCAL ONLY: nothing here talks to Firebase. It cannot prove that the live IAM permissions are right.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const F = require('./fake-firebase').install();
const S = require('../../functions/lib/sessions');
const { db, authApi } = F;
const results = [];
async function t(group, scenario, expected, fn) {
    let actual = 'ok', pass = true;
    try { const r = await fn(); if (typeof r === 'string') actual = r; } catch (e) { pass = false; actual = 'FAILED: ' + e.message; }
    results.push({ group, scenario, expected, actual, pass });
    console.log((pass ? 'PASS' : 'FAIL') + ' | ' + group + ' | ' + scenario + ' | expected: ' + expected + ' | actual: ' + actual);
}
const rejects = async (p, code, reason) => {
    try { await p; } catch (e) {
        if (code && e.code !== code) throw new Error(`expected ${code}, got ${e.code}: ${e.message}`);
        if (reason && !(e.details && e.details.reason === reason)) throw new Error(`expected reason ${reason}, got ${JSON.stringify(e.details)}`);
        return e;
    }
    throw new Error('expected an error but the call succeeded');
};
const call = (uid, data) => ({ auth: { uid, token: {} }, data });

(async () => {
    const M = await import(path.resolve(__dirname, '../../js/core/login-errors.js'));
    const E = (code, details) => Object.assign(new Error('raw firebase text: ' + code), { code, details });

    // ---------- 1. message mapping ----------
    const A = 'Incorrect Login ID or Password. Please check your credentials and try again.';
    const B = 'No account found. Please check your Login ID and try again.';
    const C = 'Unable to log in right now. Please check your internet connection and try again.';
    await t('Messages', 'Exact wording of the three required messages', 'A, B, C match the specification word for word', async () => {
        assert.equal(M.LOGIN_MESSAGES.credentials, A); assert.equal(M.LOGIN_MESSAGES.not_found, B); assert.equal(M.LOGIN_MESSAGES.network, C);
    });
    const cases = [
        ['Wrong password (auth/invalid-credential)', E('auth/invalid-credential'), 'credentials', A],
        ['Wrong password (auth/wrong-password)', E('auth/wrong-password'), 'credentials', A],
        ['Unknown account (auth/user-not-found)', E('auth/user-not-found'), 'not_found', B],
        ['Auth user exists but BCC profile missing', E('functions/not-found', { reason: 'no_profile' }), 'not_found', B],
        ['Paused account, Auth user disabled', E('auth/user-disabled'), 'inactive', M.LOGIN_MESSAGES.inactive],
        ['Paused account, server refuses', E('functions/permission-denied', { reason: 'inactive' }), 'inactive', M.LOGIN_MESSAGES.inactive],
        ['Wrong portal', E('functions/permission-denied', { reason: 'wrong_portal' }), 'wrong_portal', M.LOGIN_MESSAGES.wrong_portal],
        ['Too many attempts', E('auth/too-many-requests'), 'too_many', M.LOGIN_MESSAGES.too_many],
        ['Browser offline', E('auth/network-request-failed'), 'network', C],
        ['Function unavailable (token signing)', E('functions/unavailable', { reason: 'token_signing' }), 'network', C],
        ['Function internal error', E('functions/internal'), 'network', C],
        ['Function deadline exceeded', E('functions/deadline-exceeded'), 'network', C],
        ['fetch TypeError, no code', new TypeError('Failed to fetch'), 'network', C],
        ['Unknown error object', E('something/new'), 'network', C],
        ['null / undefined thrown', null, 'network', C]
    ];
    for (const [name, err, kind, msg] of cases)
        await t('Messages', name, `${kind}`, async () => { const x = M.toLoginError(err); assert.equal(x.kind, kind); assert.equal(x.message, msg); return x.message; });
    await t('Messages', 'No internal text can leak', 'message never contains the raw error text, code or "firebase"', async () => {
        for (const [, err] of cases) { const m = M.toLoginError(err).message; assert.ok(!/raw firebase|auth\/|functions\/|signBlob|stack|undefined|\[object/i.test(m), m); }
    });
    await t('Messages', 'Server failures are never called a wrong password', 'network/internal/unavailable/unknown never map to "credentials"', async () => {
        for (const c of ['auth/network-request-failed', 'functions/unavailable', 'functions/internal', 'functions/unknown', 'auth/internal-error', 'auth/timeout', 'x/y'])
            assert.notEqual(M.classifyLoginError(E(c)), 'credentials', c);
    });
    await t('Messages', 'A LoginError passes through unchanged', 'same object', async () => { const x = new M.LoginError('validation', 'Teachers sign in with their email address.'); assert.strictEqual(M.toLoginError(x), x); });

    // ---------- 2. registerSession ----------
    const mk = (uid, o) => db.doc('users/' + uid).set({ full_name: uid, login_id: uid, is_active: true, ...o });
    await mk('stu', { role: 'student', student: { class_no: 10 } });
    await mk('tea', { role: 'teacher', teacher: { assignments: [{ class_no: 10 }] } });
    await mk('adm', { role: 'admin' });
    await mk('off', { role: 'student', is_active: false, student: { class_no: 10 } });
    const reg = (uid, portal) => S.registerSession(call(uid, { portal, platform: 'web', deviceLabel: 'test' }));
    const claims = r => JSON.parse(r.customToken.slice(6)).claims;

    await t('registerSession', 'Student on the Student portal', 'token + profile, role student, session id claim', async () => { const r = await reg('stu', 'student'); assert.equal(r.profile.role, 'student'); assert.ok(claims(r).bsid === r.sessionId); assert.equal(claims(r).role, 'student'); });
    await t('registerSession', 'Teacher on the Teacher portal', 'role teacher', async () => { const r = await reg('tea', 'teacher'); assert.equal(r.profile.role, 'teacher'); assert.equal(claims(r).role, 'teacher'); });
    await t('registerSession', 'Admin signs in through the Teacher card (ID: ADMIN)', 'role admin', async () => { const r = await reg('adm', 'teacher'); assert.equal(r.profile.role, 'admin'); assert.equal(claims(r).role, 'admin'); });
    await t('registerSession', 'Student account on the Teacher portal', 'permission-denied / wrong_portal', () => rejects(reg('stu', 'teacher'), 'permission-denied', 'wrong_portal'));
    await t('registerSession', 'Teacher account on the Student portal', 'permission-denied / wrong_portal', () => rejects(reg('tea', 'student'), 'permission-denied', 'wrong_portal'));
    await t('registerSession', 'Admin account on the Student portal', 'permission-denied / wrong_portal', () => rejects(reg('adm', 'student'), 'permission-denied', 'wrong_portal'));
    await t('registerSession', 'Inactive account', 'permission-denied / inactive, and NO session written', async () => { await rejects(reg('off', 'student'), 'permission-denied', 'inactive'); assert.equal((await db.collection('users/off/sessions').get()).size, 0); });
    await t('registerSession', 'No BCC profile', 'not-found / no_profile', () => rejects(reg('ghost', 'student'), 'not-found', 'no_profile'));
    await t('registerSession', 'Unsupported portal value (e.g. "admin")', 'invalid-argument', () => rejects(reg('adm', 'admin'), 'invalid-argument'));

    await t('registerSession', 'Token signing fails (IAM)', 'unavailable / token_signing, friendly text, other devices stay signed in, no orphan session', async () => {
        await mk('ia', { role: 'student', student: { class_no: 10 } });
        const a = await reg('ia', 'student'), b = await reg('ia', 'student'); // limit is 2 web sessions: both active
        const orig = authApi.createCustomToken;
        authApi.createCustomToken = async () => { const e = new Error('Permission iam.serviceAccounts.signBlob denied'); e.code = 'auth/insufficient-permission'; throw e; };
        let err;
        try { const quiet = console.error; console.error = () => {}; try { await reg('ia', 'student'); } finally { console.error = quiet; } } catch (e) { err = e; } finally { authApi.createCustomToken = orig; }
        assert.ok(err, 'should have failed'); assert.equal(err.code, 'unavailable'); assert.equal(err.details.reason, 'token_signing');
        assert.ok(!/signBlob|iam|permission/i.test(err.message), 'internal detail leaked: ' + err.message);
        const all = (await db.collection('users/ia/sessions').get()).docs;
        assert.equal(all.length, 2, 'no orphan session'); assert.ok(all.every(d => !d.get('revoked_at')), 'a working session was revoked by a failed login');
        assert.ok(all.some(d => d.id === a.sessionId) && all.some(d => d.id === b.sessionId));
        const c = await reg('ia', 'student'); assert.equal(c.replaced_sessions, 1); // and the next healthy login still works
    });

    const failed = results.filter(r => !r.pass).length;
    console.log(`\nLOGIN TESTS: ${results.length - failed}/${results.length} passed`);
    fs.writeFileSync(path.join(__dirname, 'login-results.json'), JSON.stringify(results, null, 1));
    process.exit(failed ? 1 : 0);
})();
