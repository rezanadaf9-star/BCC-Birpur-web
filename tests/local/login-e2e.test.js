"use strict";
// End-to-end LOGIN tests (local): the REAL browser code (js/core/auth.js + login-errors.js + firebase-client.js) runs against the REAL
// server function (functions/lib/sessions.js registerSession) on the in-memory fake. Only the Firebase web SDK and the network are stubbed.
// Run:  node tests/local/login-e2e.test.js     (takes ~30 s: the real retry back-off delays are used)
// LOCAL ONLY. It proves the logic and the retry/idempotency behaviour; it cannot prove live IAM permissions, CORS, App Check or real cold starts.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { register } = require("node:module");
const { pathToFileURL } = require("node:url");
register(pathToFileURL(path.join(__dirname, "esm-stubs.mjs")).href);
const F = require("./fake-firebase").install();
const S = require("../../functions/lib/sessions");
const { db, authApi } = F;

// ---- browser globals ----
const mem = () => {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    _m: m,
  };
};
globalThis.localStorage = mem();
globalThis.sessionStorage = mem();
Object.defineProperty(globalThis, "navigator", {
  value: { userAgent: "test-agent", onLine: true },
  configurable: true,
});

// ---- stub SDK driven by the test ----
const ctl = {
  users: new Map(),
  callLog: [],
  passLog: 0,
  tokenLog: 0,
  callPlan: [],
  passPlan: [],
  tokenPlan: [],
};
const apps = new Map();
const clientErr = (code, message, details) =>
  Object.assign(new Error(message || code), { code, details });
globalThis.__fb = {
  initializeApp: (cfg, name) => {
    const a = { name, cfg };
    apps.set(name, a);
    return a;
  },
  getApps: () => [...apps.values()],
  deleteApp: async (a) => {
    apps.delete(a.name);
  },
  getAuth: (app) =>
    (app.__auth ||= {
      app,
      currentUser: null,
      async signOut() {
        this.currentUser = null;
      },
    }),
  onAuthStateChanged: (auth, cb) => {
    cb(auth.currentUser);
    return () => {};
  },
  getFirestore: (app) => ({ app }),
  doc: () => ({}),
  getDoc: async () => ({}),
  onSnapshot: () => () => {},
  getFunctions: (app) => ({ app }),
  getStorage: (app) => ({ app }),
  initializeAppCheck: () => {},
  signInWithEmailAndPassword: async (auth, email, password) => {
    ctl.passLog++;
    const plan = ctl.passPlan.shift();
    if (plan) throw clientErr(plan);
    const u = ctl.users.get(email);
    if (!u || u.password !== password)
      throw clientErr("auth/invalid-credential");
    if (u.disabled) throw clientErr("auth/user-disabled");
    auth.currentUser = {
      uid: u.uid,
      getIdTokenResult: async () => ({ claims: {} }),
    };
  },
  signInWithCustomToken: async (auth, token) => {
    ctl.tokenLog++;
    const plan = ctl.tokenPlan.shift();
    if (plan) throw clientErr(plan);
    const { uid, claims } = JSON.parse(token.slice(6));
    auth.currentUser = {
      uid,
      getIdTokenResult: async () => ({ claims: ctl.claimsOverride || claims }),
    };
  },
  httpsCallable: (functions, name) => async (data) => {
    const auth = functions.app.__auth;
    const plan = ctl.callPlan.shift() || "ok";
    ctl.callLog.push({ name, plan, data });
    if (plan === "noResponse")
      throw clientErr("functions/internal", "internal");
    if (plan === "unavailable")
      throw clientErr("functions/unavailable", "unavailable");
    if (plan === "deadline")
      throw clientErr("functions/deadline-exceeded", "deadline-exceeded");
    if (plan === "internal500")
      throw clientErr("functions/internal", "INTERNAL");
    const quiet = console.error;
    console.error = () => {};
    try {
      const out = await S.registerSession({
        auth: { uid: auth.currentUser.uid, token: {} },
        data,
      });
      if (plan === "lostReply")
        throw clientErr("functions/internal", "internal"); // server finished, browser never heard
      return { data: out };
    } catch (e) {
      if (
        e.code &&
        !String(e.code).startsWith("functions/") &&
        !e.message.startsWith("lost")
      )
        throw clientErr("functions/" + e.code, e.message, e.details);
      throw e;
    } finally {
      console.error = quiet;
    }
  },
};

const results = [];
async function t(group, scenario, expected, fn) {
  let actual = "ok",
    pass = true;
  try {
    const r = await fn();
    if (typeof r === "string") actual = r;
  } catch (e) {
    pass = false;
    actual = "FAILED: " + e.message;
  }
  results.push({ group, scenario, expected, actual, pass });
  console.log(
    (pass ? "PASS" : "FAIL") +
      " | " +
      group +
      " | " +
      scenario +
      " | expected: " +
      expected +
      " | actual: " +
      actual,
  );
}
const reset = () => {
  ctl.callLog = [];
  ctl.passLog = 0;
  ctl.tokenLog = 0;
  ctl.callPlan = [];
  ctl.passPlan = [];
  ctl.tokenPlan = [];
  ctl.claimsOverride = null;
  sessionStorage._m.clear();
};
let n = 0;
async function account(role, o = {}) {
  const uid = "u" + ++n,
    email = o.email || `${role}${n}@x.test`;
  ctl.users.set(email, {
    uid,
    password: o.password || "pw-ok",
    disabled: !!o.disabled,
  });
  if (!o.noProfile)
    await db.doc("users/" + uid).set({
      role,
      full_name: role + n,
      login_id: email,
      is_active: o.active !== false,
      ...(role === "student" ? { student: { class_no: 10 } } : {}),
      ...(role === "teacher"
        ? { teacher: { assignments: [{ class_no: 10 }] } }
        : {}),
    });
  return { uid, email };
}
const sessions = async (uid) =>
  (await db.collection(`users/${uid}/sessions`).get()).docs;
const fails = async (p) => {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error("expected failure");
};

(async () => {
  const A = await import(
    pathToFileURL(path.resolve(__dirname, "../../js/core/auth.js")).href
  );
  const FB = await import(
    pathToFileURL(path.resolve(__dirname, "../../js/core/firebase-client.js"))
      .href
  );
  const { CONFIG } = await import(
    pathToFileURL(path.resolve(__dirname, "../../js/config.js")).href
  );
  const URLS = {
    student: "student/dashboard.html",
    teacher: "teacher/dashboard.html",
    admin: "admin/dashboard.html",
  };

  // ---------- Admin ----------
  await t(
    "Admin",
    "ADMIN / admin on the Teacher card resolves to the configured admin e-mail",
    "zaq00850@gmail.com from js/config.js, any capitalisation",
    async () => {
      assert.equal(CONFIG.ADMIN_EMAIL, "zaq00850@gmail.com");
      for (const x of ["ADMIN", "admin", " Admin "])
        assert.equal(A.loginEmail("teacher", x), CONFIG.ADMIN_EMAIL);
    },
  );
  await t(
    "Admin",
    "Alias works only on the Teacher card",
    "student card never maps to the admin e-mail",
    async () => {
      assert.notEqual(A.loginEmail("student", "ADMIN"), CONFIG.ADMIN_EMAIL);
    },
  );
  await t(
    "Admin",
    "Admin correct credentials via alias",
    "admin dashboard, role admin, one session",
    async () => {
      reset();
      const a = await account("admin", {
        email: CONFIG.ADMIN_EMAIL,
        password: "AdminPw1",
      });
      const me = await A.login("teacher", "ADMIN", "AdminPw1");
      assert.equal(me.role, "admin");
      assert.ok(A.HOME[me.role].endsWith(URLS.admin));
      assert.equal((await sessions(a.uid)).length, 1);
    },
  );
  await t(
    "Admin",
    "Invalid admin credentials via alias",
    "credentials message, no session, registerSession never called",
    async () => {
      reset();
      const before = ctl.users.get(CONFIG.ADMIN_EMAIL).uid;
      const e = await fails(A.login("teacher", "admin", "WRONG"));
      assert.equal(e.kind, "credentials");
      assert.equal(ctl.callLog.length, 0);
      assert.equal(ctl.passLog, 1, "wrong password must not be retried");
      assert.equal(
        (await sessions(before)).length,
        1,
        "only the earlier successful session exists",
      );
    },
  );
  await t(
    "Admin",
    "Alias does not bypass the server role check",
    "a non-admin profile at that e-mail is refused or lands on its own role, never admin",
    async () => {
      reset();
      const email = "imposter@x.test";
      const saved = CONFIG.ADMIN_EMAIL;
      await account("student", { email, password: "pw1" });
      CONFIG.ADMIN_EMAIL = email;
      try {
        const e = await fails(A.login("teacher", "ADMIN", "pw1"));
        assert.equal(e.kind, "wrong_portal");
      } finally {
        CONFIG.ADMIN_EMAIL = saved;
      }
    },
  );

  // ---------- Teacher / Student ----------
  await t("Teacher", "Active teacher", "teacher dashboard", async () => {
    reset();
    const a = await account("teacher");
    const me = await A.login("teacher", a.email, "pw-ok");
    assert.equal(me.role, "teacher");
    assert.ok(A.HOME[me.role].endsWith(URLS.teacher));
  });
  await t(
    "Teacher",
    "Deactivated teacher (profile paused)",
    "inactive, no session, not retried",
    async () => {
      reset();
      const a = await account("teacher", { active: false });
      const e = await fails(A.login("teacher", a.email, "pw-ok"));
      assert.equal(e.kind, "inactive");
      assert.equal(
        ctl.callLog.length,
        1,
        "one call: refused once, not retried, no cancel needed",
      );
      assert.equal((await sessions(a.uid)).length, 0);
    },
  );
  await t(
    "Teacher",
    "Deactivated teacher (Auth user disabled)",
    "inactive message",
    async () => {
      reset();
      const a = await account("teacher", { disabled: true });
      const e = await fails(A.login("teacher", a.email, "pw-ok"));
      assert.equal(e.kind, "inactive");
    },
  );
  await t("Student", "Active student", "student dashboard", async () => {
    reset();
    const a = await account("student", {
      email: "s1@students.bcc-portal.invalid",
    });
    const me = await A.login("student", "s1", "pw-ok");
    assert.equal(me.role, "student");
    assert.ok(A.HOME[me.role].endsWith(URLS.student));
  });
  await t(
    "Student",
    "Deactivated student",
    "inactive, no session",
    async () => {
      reset();
      const a = await account("student", {
        email: "s2@students.bcc-portal.invalid",
        active: false,
      });
      const e = await fails(A.login("student", "s2", "pw-ok"));
      assert.equal(e.kind, "inactive");
      assert.equal((await sessions(a.uid)).length, 0);
    },
  );
  await t(
    "Student",
    "Incorrect Student ID / password",
    "credentials, nothing retried",
    async () => {
      reset();
      await account("student", { email: "s3@students.bcc-portal.invalid" });
      let e = await fails(A.login("student", "s3", "bad"));
      assert.equal(e.kind, "credentials");
      e = await fails(A.login("student", "nobody", "pw-ok"));
      assert.equal(e.kind, "credentials");
      assert.equal(ctl.callLog.length, 0);
    },
  );
  await t(
    "Student",
    "Student ID on the Teacher card",
    "wrong_portal",
    async () => {
      reset();
      const a = await account("student");
      const e = await fails(A.login("teacher", a.email, "pw-ok"));
      assert.equal(e.kind, "wrong_portal");
    },
  );
  await t(
    "All portals",
    "Account with no BCC profile",
    "not_found",
    async () => {
      reset();
      const a = await account("teacher", { noProfile: true });
      const e = await fails(A.login("teacher", a.email, "pw-ok"));
      assert.equal(e.kind, "not_found");
    },
  );

  // ---------- Transient failures and retries ----------
  await t(
    "Retry",
    "Temporary network failure on password sign-in",
    "retried once, then signed in",
    async () => {
      reset();
      const a = await account("teacher");
      ctl.passPlan = ["auth/network-request-failed"];
      const me = await A.login("teacher", a.email, "pw-ok");
      assert.equal(ctl.passLog, 2);
      assert.equal(me.role, "teacher");
    },
  );
  await t(
    "Retry",
    "Network down for good",
    "genuine network message after 3 tries, slot restored",
    async () => {
      reset();
      const a = await account("teacher");
      ctl.passPlan = Array(5).fill("auth/network-request-failed");
      const slot = FB.slot;
      const e = await fails(A.login("teacher", a.email, "pw-ok"));
      assert.equal(e.kind, "network");
      assert.equal(ctl.passLog, 3);
      assert.equal(FB.slot, slot);
    },
  );
  await t(
    "Retry",
    "registerSession: no reply once (network blip)",
    "retried, exactly ONE session",
    async () => {
      reset();
      const a = await account("student", {
        email: "s4@students.bcc-portal.invalid",
      });
      ctl.callPlan = ["noResponse"];
      await A.login("student", "s4", "pw-ok");
      assert.equal(ctl.callLog.length, 2);
      assert.equal((await sessions(a.uid)).length, 1);
    },
  );
  await t(
    "Retry",
    "Cold start: unavailable twice, then OK",
    "3 calls, signed in, one session",
    async () => {
      reset();
      const a = await account("teacher");
      ctl.callPlan = ["unavailable", "unavailable"];
      await A.login("teacher", a.email, "pw-ok");
      assert.equal(ctl.callLog.length, 3);
      assert.equal((await sessions(a.uid)).length, 1);
    },
  );
  await t(
    "Retry",
    "Function timeout once (deadline-exceeded)",
    "retried, signed in",
    async () => {
      reset();
      const a = await account("teacher");
      ctl.callPlan = ["deadline"];
      await A.login("teacher", a.email, "pw-ok");
      assert.equal(ctl.callLog.length, 2);
    },
  );
  await t(
    "Retry",
    "Function timeout every time",
    'timeout message after exactly 3 calls (bounded), not "internet"',
    async () => {
      reset();
      const a = await account("teacher");
      ctl.callPlan = ["deadline", "deadline", "deadline", "deadline"];
      const e = await fails(A.login("teacher", a.email, "pw-ok"));
      assert.equal(e.kind, "timeout");
      assert.equal(ctl.callLog.filter((c) => !c.data.cancelAttempt).length, 3);
    },
  );
  await t(
    "Retry",
    "Server 500 (internal, server answered)",
    '1 retry then "server" message, not internet',
    async () => {
      reset();
      const a = await account("teacher");
      ctl.callPlan = ["internal500", "internal500", "internal500"];
      const e = await fails(A.login("teacher", a.email, "pw-ok"));
      assert.equal(e.kind, "server");
      assert.equal(ctl.callLog.filter((c) => !c.data.cancelAttempt).length, 2);
    },
  );
  await t(
    "Retry",
    "LOST REPLY: server created the session, browser never heard (twice)",
    "retry returns the SAME session: one session, nobody else signed out",
    async () => {
      reset();
      const a = await account("student", {
        email: "s5@students.bcc-portal.invalid",
      });
      const old = await S.registerSession({
        auth: { uid: a.uid, token: {} },
        data: { portal: "student", platform: "web" },
      }); // another device
      ctl.callPlan = ["lostReply", "ok"];
      await A.login("student", "s5", "pw-ok");
      const all = await sessions(a.uid);
      assert.equal(all.length, 2, "old device + this one");
      assert.ok(
        all.every((d) => d.get("revoked_at") === null),
        "no duplicate, nothing revoked by the retry",
      );
      assert.ok(all.some((d) => d.id === old.sessionId));
    },
  );
  await t(
    "Retry",
    "LOST REPLY with the device limit already full",
    "retry revokes NOTHING extra (only the one oldest session that the first call replaced)",
    async () => {
      reset();
      const a = await account("student", {
        email: "s6@students.bcc-portal.invalid",
      });
      for (let i = 0; i < 2; i++)
        await S.registerSession({
          auth: { uid: a.uid, token: {} },
          data: { portal: "student", platform: "web" },
        });
      ctl.callPlan = ["lostReply", "ok"];
      await A.login("student", "s6", "pw-ok");
      const all = await sessions(a.uid);
      assert.equal(all.length, 3);
      assert.equal(all.filter((d) => d.get("revoked_at") === null).length, 2);
      assert.equal(all.filter((d) => d.get("revoked_at") !== null).length, 1);
    },
  );
  await t(
    "Retry",
    "Reply lost on EVERY try: the orphan session is closed",
    "login fails with the network message; the orphan session is cancelled (login-aborted)",
    async () => {
      reset();
      const a = await account("student", {
        email: "s7@students.bcc-portal.invalid",
      });
      ctl.callPlan = ["lostReply", "lostReply", "lostReply", "ok"];
      const e = await fails(A.login("student", "s7", "pw-ok"));
      assert.equal(e.kind, "network");
      const all = await sessions(a.uid);
      assert.equal(all.length, 1);
      assert.equal(all[0].get("revoked_reason"), "login-aborted");
    },
  );
  await t(
    "Retry",
    "Concurrent double submit of the same attempt id",
    "two simultaneous registerSession calls with one attempt id yield one session",
    async () => {
      reset();
      const a = await account("student", {
        email: "s8@students.bcc-portal.invalid",
      });
      const d = {
        portal: "student",
        platform: "web",
        attemptId: "a".repeat(32),
      };
      const [x, y] = await Promise.all([
        S.registerSession({ auth: { uid: a.uid, token: {} }, data: d }),
        S.registerSession({ auth: { uid: a.uid, token: {} }, data: d }),
      ]);
      assert.equal(x.sessionId, y.sessionId);
      assert.equal((await sessions(a.uid)).length, 1);
    },
  );

  // ---------- registerSession / token / session ----------
  await t(
    "Backend",
    "Token-signing failure (IAM)",
    '"service" message, 2 tries at most, no session written',
    async () => {
      reset();
      const a = await account("teacher");
      const orig = authApi.createCustomToken;
      authApi.createCustomToken = async () => {
        const e = new Error("signBlob denied");
        e.code = "auth/insufficient-permission";
        throw e;
      };
      try {
        const q = console.error;
        console.error = () => {};
        let e;
        try {
          e = await fails(A.login("teacher", a.email, "pw-ok"));
        } finally {
          console.error = q;
        }
        assert.equal(e.kind, "service");
        assert.ok(!/internet/i.test(e.message));
        assert.equal(
          ctl.callLog.filter((c) => !c.data.cancelAttempt).length,
          2,
        );
        assert.equal((await sessions(a.uid)).length, 0);
      } finally {
        authApi.createCustomToken = orig;
      }
    },
  );
  await t(
    "Backend",
    "Token without the right claims (bsid/role)",
    '"token" error, session cancelled, nothing left signed in',
    async () => {
      reset();
      const a = await account("teacher");
      ctl.claimsOverride = { role: "teacher" };
      const slot = FB.slot;
      const e = await fails(A.login("teacher", a.email, "pw-ok"));
      assert.equal(e.kind, "token");
      assert.equal(FB.slot, slot);
      const all = await sessions(a.uid);
      assert.ok(all.every((d) => d.get("revoked_at") !== null));
    },
  );
  await t(
    "Backend",
    "Custom-token sign-in fails transiently",
    "retried once with the same token (no new session)",
    async () => {
      reset();
      const a = await account("teacher");
      ctl.tokenPlan = ["auth/network-request-failed"];
      await A.login("teacher", a.email, "pw-ok");
      assert.equal(ctl.tokenLog, 2);
      assert.equal(ctl.callLog.filter((c) => !c.data.cancelAttempt).length, 1);
      assert.equal((await sessions(a.uid)).length, 1);
    },
  );
  await t(
    "Backend",
    "Session limit",
    "third web login signs the OLDEST out and says so; login succeeds",
    async () => {
      reset();
      const a = await account("student", {
        email: "s9@students.bcc-portal.invalid",
      });
      for (let i = 0; i < 2; i++)
        await S.registerSession({
          auth: { uid: a.uid, token: {} },
          data: { portal: "student", platform: "web" },
        });
      await A.login("student", "s9", "pw-ok");
      const all = await sessions(a.uid);
      assert.equal(all.filter((d) => d.get("revoked_at") === null).length, 2);
      assert.equal(
        all.filter((d) => d.get("revoked_reason") === "replaced").length,
        1,
      );
      assert.ok(
        /oldest browser was signed out/.test(
          sessionStorage.getItem("bcc-notice"),
        ),
      );
    },
  );
  await t(
    "Backend",
    "Revoked / reused attempt id",
    "a cancelled attempt id cannot be reused (attempt_reused)",
    async () => {
      reset();
      const a = await account("student", {
        email: "s10@students.bcc-portal.invalid",
      });
      const id = "b".repeat(32),
        req = (d) =>
          S.registerSession({ auth: { uid: a.uid, token: {} }, data: d });
      await req({ portal: "student", platform: "web", attemptId: id });
      await req({ cancelAttempt: id });
      const e = await fails(
        req({ portal: "student", platform: "web", attemptId: id }),
      );
      assert.equal(e.details.reason, "attempt_reused");
    },
  );
  await t(
    "Backend",
    "Cancel cannot touch another person's session or a normal session",
    "foreign / unknown ids are ignored",
    async () => {
      reset();
      const a = await account("student", {
          email: "s11@students.bcc-portal.invalid",
        }),
        b = await account("student", {
          email: "s12@students.bcc-portal.invalid",
        });
      const mine = "n".repeat(20);
      await db.doc(`users/${a.uid}/sessions/${mine}`).set({
        platform: "web",
        revoked_at: null,
        created_at: new Date().toISOString(),
      }); // an ordinary session (no attempt id)
      const theirs = "m".repeat(20);
      await db
        .doc(`users/${b.uid}/sessions/${theirs}`)
        .set({ platform: "web", revoked_at: null, attempt_id: theirs });
      await S.registerSession({
        auth: { uid: a.uid, token: {} },
        data: { cancelAttempt: mine },
      }); // not an attempt session: ignored
      await S.registerSession({
        auth: { uid: a.uid, token: {} },
        data: { cancelAttempt: theirs },
      }); // belongs to someone else: ignored
      assert.ok(
        (await sessions(b.uid)).every((d) => d.get("revoked_at") === null),
      );
      assert.ok(
        (await sessions(a.uid)).every((d) => d.get("revoked_at") === null),
      );
    },
  );
  await t(
    "Backend",
    "Frontend / backend contract",
    "reply carries customToken, sessionId, profile with role; HOME has a dashboard for each role",
    async () => {
      reset();
      const a = await account("teacher");
      const r = await S.registerSession({
        auth: { uid: a.uid, token: {} },
        data: { portal: "teacher", platform: "web", attemptId: "c".repeat(32) },
      });
      assert.ok(
        r.customToken &&
          r.sessionId === "c".repeat(32) &&
          r.profile.role === "teacher",
      );
      for (const role of ["student", "teacher", "admin"])
        assert.ok(A.HOME[role]);
    },
  );
  await t(
    "UI state",
    "Slot restored after every failure",
    "FB.slot unchanged after failed logins",
    async () => {
      reset();
      const slot = FB.slot;
      await account("student", { email: "s13@students.bcc-portal.invalid" });
      await fails(A.login("student", "s13", "bad"));
      assert.equal(FB.slot, slot);
    },
  );

  const failed = results.filter((r) => !r.pass).length;
  console.log(
    `\nLOGIN E2E TESTS: ${results.length - failed}/${results.length} passed`,
  );
  fs.writeFileSync(
    path.join(__dirname, "login-e2e-results.json"),
    JSON.stringify(results, null, 1),
  );
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error("HARNESS ERROR", e);
  process.exit(2);
});
