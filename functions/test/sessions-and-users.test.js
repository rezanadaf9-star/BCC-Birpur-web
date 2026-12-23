// Integration tests for sessions and account management against the emulators. Run:  npm run test:functions
// STATUS: written, NOT yet executed (no network in the build environment to install the emulator).
// Needs env: FIRESTORE_EMULATOR_HOST=127.0.0.1:8080  FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099  GCLOUD_PROJECT=demo-bcc
const assert = require("assert");
process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || "demo-bcc";
const admin = require("firebase-admin");
admin.initializeApp({ projectId: process.env.GCLOUD_PROJECT });
const db = admin.firestore(),
  auth = admin.auth();
const PROJECT = process.env.GCLOUD_PROJECT,
  REGION = "asia-south1";
const AUTH = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST || "127.0.0.1:9099"}/identitytoolkit.googleapis.com/v1`;
const FN = (n) => `http://127.0.0.1:5001/${PROJECT}/${REGION}/${n}`;

const idTokenFor = async (email, password) =>
  (
    await (
      await fetch(`${AUTH}/accounts:signInWithPassword?key=x`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, returnSecureToken: true }),
      })
    ).json()
  ).idToken;
const exchange = async (customToken) =>
  (
    await (
      await fetch(`${AUTH}/accounts:signInWithCustomToken?key=x`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: customToken, returnSecureToken: true }),
      })
    ).json()
  ).idToken;
async function call(name, data, idToken) {
  const r = await fetch(FN(name), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
    },
    body: JSON.stringify({ data }),
  });
  return { status: r.status, body: await r.json() };
}
async function makeUser(role, email, extra = {}) {
  const rec = await auth.createUser({ email, password: "Passw0rd!" });
  const user = {
    role,
    full_name: email,
    login_id: email,
    is_active: true,
    ...extra,
  };
  await db.doc(`users/${rec.uid}`).set(user);
  const claims =
    role === "student" ? { role, classNo: user.student.class_no } : { role };
  await auth.setCustomUserClaims(rec.uid, claims);
  return rec.uid;
}
/** sign in + register a device session; returns the session id token */
async function login(email, platform = "web") {
  const account = await auth.getUserByEmail(email);
  const profileSnap = await db.doc(`users/${account.uid}`).get();
  const profile = profileSnap.data();

  // Parent access is tested with an emulator-only session; production login portals remain student/teacher.
  if (profile.role === "parent") {
    const sessionRef = db.collection(`users/${account.uid}/sessions`).doc();
    const customToken = await auth.createCustomToken(account.uid, {
      role: "parent",
      children: (profile.parent && profile.parent.children) || [],
      bsid: sessionRef.id,
    });
    await sessionRef.set({
      platform,
      device_label: "test",
      created_at: new Date().toISOString(),
      last_seen_at: new Date().toISOString(),
      revoked_at: null,
    });
    return {
      token: await exchange(customToken),
      reg: { sessionId: sessionRef.id },
    };
  }

  const first = await idTokenFor(email, "Passw0rd!");
  const portal = profile.role === "student" ? "student" : "teacher";
  const r = await call(
    "registerSession",
    { portal, platform, deviceLabel: "test" },
    first,
  );
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return {
    token: await exchange(r.body.result.customToken),
    reg: r.body.result,
  };
}

describe("device sessions", () => {
  let uid;
  before(async () => {
    uid = await makeUser("student", "stu1@students.test", {
      student: { class_no: 10, roll_number: "01", status: "active" },
    });
  });
  it("allows two web sessions, the third replaces the oldest", async () => {
    const a = await login("stu1@students.test");
    const b = await login("stu1@students.test");
    const c = await login("stu1@students.test");
    assert.equal(a.reg.replaced_sessions, 0);
    assert.equal(b.reg.replaced_sessions, 0);
    assert.equal(c.reg.replaced_sessions, 1);
    const active = (
      await db
        .collection(`users/${uid}/sessions`)
        .where("revoked_at", "==", null)
        .get()
    ).docs.filter((d) => d.get("platform") === "web");
    assert.equal(active.length, 2);
    const first = await db
      .doc(`users/${uid}/sessions/${a.reg.sessionId}`)
      .get();
    assert.ok(first.get("revoked_at"), "oldest session must be revoked");
    const profile = await db.doc(`users/${uid}`).get();
    assert.deepStrictEqual(
      new Set(profile.get("storage_session_ids")),
      new Set([b.reg.sessionId, c.reg.sessionId]),
    );
  });
  it("counts the app separately from the web", async () => {
    const x = await login("stu1@students.test", "android");
    const y = await login("stu1@students.test", "android");
    assert.equal(x.reg.replaced_sessions + y.reg.replaced_sessions, 0);
  });
  it("a paused account cannot register a session", async () => {
    await db.doc(`users/${uid}`).update({ is_active: false });
    const t = await idTokenFor("stu1@students.test", "Passw0rd!");
    const r = await call("registerSession", { platform: "web" }, t);
    assert.notEqual(r.status, 200);
    await db.doc(`users/${uid}`).update({ is_active: true });
  });
  it("rejects an unknown platform", async () => {
    const t = await idTokenFor("stu1@students.test", "Passw0rd!");
    const r = await call("registerSession", { platform: "tv" }, t);
    assert.notEqual(r.status, 200);
  });
});

describe("account management", () => {
  let adminTok, studentTok;
  before(async () => {
    await makeUser("admin", "adm@bcc.test");
    await makeUser("student", "stu2@students.test", {
      student: { class_no: 10, roll_number: "02", status: "active" },
    });
    adminTok = (await login("adm@bcc.test")).token;
    studentTok = (await login("stu2@students.test")).token;
    await db
      .doc("classes/10")
      .set({ class_no: 10, label: "Class 10", is_active: true });
    await db.collection("academic_sessions").add({
      label: "2026-27",
      starts_on: "2026-04-01",
      ends_on: "2027-03-31",
      is_current: true,
    });
  });
  it("a student cannot create accounts", async () => {
    const r = await call(
      "adminUsers",
      { type: "student", full_name: "X", class_no: 10, password: "abcdefgh" },
      studentTok,
    );
    assert.equal(r.status, 403);
  });
  it("a call without a session is rejected", async () => {
    const r = await call("adminUsers", { type: "student" }, null);
    assert.equal(r.status, 401);
  });
  it("admin creates a student: id format, claims, enrollment", async () => {
    const r = await call(
      "adminUsers",
      {
        type: "student",
        full_name: "New Student",
        class_no: 10,
        password: "abcdefgh",
      },
      adminTok,
    );
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const out = r.body.result;
    assert.match(out.login_id, /^26BCC10\d\d$/);
    assert.match(out.admission_no, /^BCC\/\d\d\/0001$/);
    const rec = await auth.getUser(out.user_id);
    assert.equal(rec.customClaims.role, "student");
    assert.equal(rec.customClaims.classNo, 10);
    assert.equal(
      (await db.collection(`users/${out.user_id}/enrollments`).get()).size,
      1,
    );
  });
  it("rejects a short password and an inactive class", async () => {
    assert.notEqual(
      (
        await call(
          "adminUsers",
          { type: "student", full_name: "X", class_no: 10, password: "short" },
          adminTok,
        )
      ).status,
      200,
    );
    assert.notEqual(
      (
        await call(
          "adminUsers",
          {
            type: "student",
            full_name: "X",
            class_no: 9,
            password: "abcdefgh",
          },
          adminTok,
        )
      ).status,
      200,
    );
  });
  it("pausing a student signs them out everywhere", async () => {
    const s = await login("stu2@students.test");
    const uid = (await auth.getUserByEmail("stu2@students.test")).uid;
    const r = await call(
      "adminUsers",
      { action: "set-status", user_id: uid, is_active: false },
      adminTok,
    );
    assert.equal(r.status, 200);
    const left = (
      await db
        .collection(`users/${uid}/sessions`)
        .where("revoked_at", "==", null)
        .get()
    ).size;
    assert.equal(left, 0);
    const profile = await db.doc(`users/${uid}`).get();
    assert.equal(profile.get("is_active"), false);
    assert.deepStrictEqual(profile.get("storage_session_ids"), []);
    assert.ok((await auth.getUser(uid)).disabled);
  });
});

describe("attendance", () => {
  let adminTok, teacherTok, otherTeacherTok, studentTok, parentTok;
  let studentUid, otherStudentUid;

  before(async () => {
    await db
      .collection("academic_sessions")
      .get()
      .then(async (snap) => {
        const batch = db.batch();
        snap.docs.forEach((d) => batch.update(d.ref, { is_current: false }));
        await batch.commit();
      });

    await db.doc("academic_sessions/attendance-test").set({
      label: "2026-27",
      starts_on: "2026-04-01",
      ends_on: "2027-03-31",
      is_current: true,
    });

    await db.doc("classes/10").set({
      class_no: 10,
      label: "Class 10",
      is_active: true,
    });

    studentUid = await makeUser("student", "att-student@students.test", {
      student: { class_no: 10, roll_number: "AT01", status: "active" },
    });

    otherStudentUid = await makeUser("student", "att-other@students.test", {
      student: { class_no: 10, roll_number: "AT02", status: "active" },
    });

    await makeUser("admin", "att-admin@bcc.test");

    await makeUser("teacher", "att-teacher@bcc.test", {
      teacher: { assignments: [{ class_no: 10 }] },
    });

    await makeUser("teacher", "att-other-teacher@bcc.test", {
      teacher: { assignments: [{ class_no: 9 }] },
    });

    await makeUser("parent", "att-parent@bcc.test", {
      parent: { children: [studentUid] },
    });

    adminTok = (await login("att-admin@bcc.test")).token;
    teacherTok = (await login("att-teacher@bcc.test")).token;
    otherTeacherTok = (await login("att-other-teacher@bcc.test")).token;
    studentTok = (await login("att-student@students.test")).token;
    parentTok = (await login("att-parent@bcc.test")).token;
  });

  it("allows assigned teacher to save class attendance and student to view own month", async () => {
    const date = "2026-11-19";

    const saved = await call(
      "saveClassAttendance",
      {
        class_no: 10,
        date,
        rows: [
          { student_id: studentUid, status: "present" },
          { student_id: otherStudentUid, status: "absent" },
        ],
      },
      teacherTok,
    );

    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal(saved.body.result.saved, 2);

    const month = await call(
      "attendanceMonth",
      { month: "2026-11" },
      studentTok,
    );

    assert.equal(month.status, 200, JSON.stringify(month.body));
    assert.equal(month.body.result.by_date[date], "present");

    const summary = await call(
      "attendanceSummary",
      { from: date, to: date },
      studentTok,
    );
    assert.equal(summary.status, 200, JSON.stringify(summary.body));
    assert.equal(summary.body.result.present, 1);
    assert.equal(summary.body.result.working_days, 1);
  });

  it("allows a parent to view their linked child but not an unrelated student", async () => {
    const allowed = await call(
      "attendanceMonth",
      {
        student_id: studentUid,
        month: "2026-11",
      },
      parentTok,
    );

    assert.equal(allowed.status, 200, JSON.stringify(allowed.body));

    const denied = await call(
      "attendanceMonth",
      {
        student_id: otherStudentUid,
        month: "2026-11",
      },
      parentTok,
    );

    assert.equal(denied.status, 403);
  });

  it("denies a teacher access to a class outside their assignments", async () => {
    const result = await call(
      "getClassAttendance",
      {
        class_no: 10,
        date: "2026-11-19",
      },
      otherTeacherTok,
    );

    assert.equal(result.status, 403);
  });

  it("denies a student from reading another student attendance", async () => {
    const result = await call(
      "attendanceMonth",
      {
        student_id: otherStudentUid,
        month: "2026-11",
      },
      studentTok,
    );

    assert.equal(result.status, 403);
  });

  it("rejects impossible calendar dates", async () => {
    const result = await call(
      "getClassAttendance",
      {
        class_no: 10,
        date: "2026-02-31",
      },
      adminTok,
    );

    assert.notEqual(result.status, 200);
  });

  it("rejects invalid attendance months", async () => {
    const result = await call(
      "attendanceMonth",
      { month: "2026-13" },
      studentTok,
    );

    assert.notEqual(result.status, 200);
  });

  it("rejects attendance thresholds outside 0 to 100", async () => {
    const result = await call(
      "lowAttendance",
      {
        class_no: 10,
        threshold: 150,
      },
      teacherTok,
    );

    assert.notEqual(result.status, 200);
  });

  it("rejects a reversed attendance date range", async () => {
    const result = await call(
      "lowAttendance",
      {
        class_no: 10,
        from: "2026-11-20",
        to: "2026-11-19",
      },
      teacherTok,
    );

    assert.notEqual(result.status, 200);
  });
});

describe("public results data minimization", () => {
  it("returns published result cards without private fields", async () => {
    await Promise.all([
      db.doc("site_toppers/visible-test").set({
        level: "matric",
        is_published: true,
        name: "Published student",
        marks: 455,
        batch_year: 2026,
        bseb_roll: "synthetic-private-value",
      }),
      db.doc("site_toppers/hidden-test").set({
        level: "matric",
        is_published: false,
        name: "Unpublished student",
        marks: 470,
        batch_year: 2026,
      }),
    ]);
    const response = await fetch(FN("publicResults"));
    assert.equal(response.status, 200);
    const results = await response.json();
    assert.equal(results.matric.length, 1);
    assert.equal(results.matric[0].name, "Published student");
    assert.deepEqual(Object.keys(results.matric[0]).sort(), [
      "batch_year",
      "marks",
      "name",
    ]);
  });
});

describe("student Board Results", () => {
  it("shows published batch history without exam roll numbers", async () => {
    await Promise.all([
      db.doc("site_toppers/board-visible-test").set({
        level: "matric",
        is_published: true,
        name: "Published board entry",
        marks: 450,
        batch_year: 2025,
        bseb_roll: "synthetic-private-value",
      }),
      db.doc("site_toppers/board-hidden-test").set({
        level: "matric",
        is_published: false,
        name: "Unpublished board entry",
        marks: 490,
        batch_year: 2025,
      }),
    ]);
    const email = "board-results-student@example.invalid";
    await makeUser("student", email, { student: { class_no: 10 } });
    const { token } = await login(email);
    const response = await call("boardResults", {}, token);
    assert.equal(response.status, 200);
    const card = response.body.result.find(
      (row) => row.name === "Published board entry",
    );
    assert.equal(card.level, "matric");
    assert.equal(card.full_marks, 500);
    assert.equal("bseb_roll" in card, false);
    assert.equal(
      response.body.result.some(
        (row) => row.name === "Unpublished board entry",
      ),
      false,
    );
  });
});

describe("account activity for private callables and Storage sessions", () => {
  const accountFor = async (role, tag = role) => {
    const email = `step3-${tag}@bcc.test`;
    const extra =
      role === "student" ? { student: { class_no: 10, status: "active" } } : {};
    const uid = await makeUser(role, email, extra);
    const entry = await login(email);
    const profile = db.doc(`users/${uid}`);
    return {
      ...entry,
      email,
      profile,
      session: profile.collection("sessions").doc(entry.reg.sessionId),
    };
  };
  const assertCallStatus = async (expected, endpoint, token, data = {}) => {
    const result = await call(endpoint, data, token);
    assert.equal(result.status, expected, JSON.stringify(result.body));
    return result.body;
  };

  for (const role of ["student", "teacher", "admin", "parent"]) {
    it(`requires the current ${role} profile to remain active for private operations`, async () => {
      const { token, profile, session } = await accountFor(role);
      await assertCallStatus(200, "currentSessionId", token);
      await assertCallStatus(200, "touchSession", token);
      assert.deepStrictEqual((await profile.get()).get("storage_session_ids"), [
        session.id,
      ]);
      await profile.update({ is_active: false });
      assert.strictEqual((await session.get()).get("revoked_at"), null);
      await assertCallStatus(403, "currentSessionId", token);
      await assertCallStatus(403, "touchSession", token);
    });
  }

  it("denies private callables when the account profile is absent or its activity or role is invalid", async () => {
    const { token, profile, session } = await accountFor("student", "invalid");
    await assertCallStatus(200, "currentSessionId", token);
    for (const patch of [
      { is_active: admin.firestore.FieldValue.delete() },
      { is_active: "true" },
      { is_active: true, role: "teacher" },
    ]) {
      await profile.update(patch);
      await assertCallStatus(403, "currentSessionId", token);
    }
    await profile.delete();
    assert.strictEqual((await session.get()).get("revoked_at"), null);
    await assertCallStatus(403, "currentSessionId", token);
  });

  it("rejects session registration with a missing or malformed activity flag", async () => {
    const { email, profile } = await accountFor(
      "student",
      "invalid-registration",
    );
    const token = await idTokenFor(email, "Passw0rd!");
    for (const is_active of [admin.firestore.FieldValue.delete(), "true", 1]) {
      await profile.update({ is_active });
      const response = await assertCallStatus(403, "registerSession", token, {
        platform: "web",
        portal: "student",
      });
      assert.strictEqual(response.error.details.reason, "inactive");
    }
  });

  it("limits inactive cleanup to other owned sessions and rejects revoked callers", async () => {
    const owner = await accountFor("student", "inactive-owner");
    const foreign = await accountFor("student", "foreign-owner");
    const second = await login(owner.email, "android");
    await owner.profile.update({ is_active: false });
    const revoke = (status, token, sessionId) =>
      assertCallStatus(status, "revokeMySession", token, { sessionId });
    await revoke(401, null, second.reg.sessionId);
    await revoke(400, owner.token, owner.session.id);
    await revoke(400, owner.token, "../invalid");
    const outside = await revoke(200, owner.token, foreign.session.id);
    assert.strictEqual(outside.result.ok, false);
    assert.strictEqual((await foreign.session.get()).get("revoked_at"), null);
    await assertCallStatus(200, "currentSessionId", foreign.token);
    const removed = await revoke(200, owner.token, second.reg.sessionId);
    assert.strictEqual(removed.result.ok, true);
    await revoke(401, second.token, owner.session.id);
    await assertCallStatus(403, "getAdmissionSignature", owner.token);
    await assertCallStatus(401, "getAdmissionSignature", null);
    await assertCallStatus(403, "currentSessionId", owner.token);
    await assertCallStatus(403, "touchSession", owner.token);
    assert.strictEqual((await owner.session.get()).get("revoked_at"), null);
    assert.deepStrictEqual((await owner.profile.get()).get("storage_session_ids"), [owner.session.id]);
  });

  it("lets an inactive user revoke an owned device and log out without restoring private access", async () => {
    const { email, token, profile, session } = await accountFor(
      "student",
      "logout",
    );
    const other = await login(email);
    const otherRef = profile.collection("sessions").doc(other.reg.sessionId);
    await profile.update({ is_active: false });
    await assertCallStatus(403, "touchSession", token);
    const result = await assertCallStatus(200, "revokeMySession", token, {
      sessionId: otherRef.id,
    });
    assert.strictEqual(result.result.ok, true);
    assert.strictEqual((await otherRef.get()).get("revoked_reason"), "user");
    assert.deepStrictEqual((await profile.get()).get("storage_session_ids"), [
      session.id,
    ]);
    await assertCallStatus(200, "logoutSession", token);
    await assertCallStatus(200, "logoutSession", token);
    assert.strictEqual((await session.get()).get("revoked_reason"), "logout");
    assert.deepStrictEqual(
      (await profile.get()).get("storage_session_ids"),
      [],
    );
    await profile.update({ is_active: true });
    await assertCallStatus(401, "registerSession", token, {
      platform: "web", portal: "student"
    });
    await assertCallStatus(401, "currentSessionId", token);
  });

  it("preserves only the current Storage session after changing a password", async () => {
    const { email, token, profile, session } = await accountFor(
      "student",
      "password",
    );
    const other = await login(email, "android");
    await assertCallStatus(200, "changeMyPassword", token, {
      password: "NewPassw0rd!",
    });
    assert.deepStrictEqual((await profile.get()).get("storage_session_ids"), [
      session.id,
    ]);
    await assertCallStatus(200, "currentSessionId", token);
    await assertCallStatus(401, "currentSessionId", other.token);
  });

  it("adds an active legacy session on touch while direct Notes reads remain blocked", async () => {
    const { token, profile, session } = await accountFor(
      "student",
      "legacy-storage",
    );
    await profile.update({
      storage_session_ids: admin.firestore.FieldValue.delete(),
    });
    await db
      .doc("classes/10")
      .set({ features: { notes: true } }, { merge: true });
    const path = "bcc-content/notes/10/step3-legacy.pdf";
    await admin
      .storage()
      .bucket(`${PROJECT}.appspot.com`)
      .file(path)
      .save(Buffer.from([1]), {
        contentType: "application/pdf",
        resumable: false,
      });
    const url = `http://127.0.0.1:9199/v0/b/${PROJECT}.appspot.com/o/${encodeURIComponent(path)}?alt=media`;
    const status = async () => {
      const response = await fetch(url, {
        headers: { Authorization: `Firebase ${token}` },
      });
      await response.arrayBuffer();
      return response.status;
    };
    assert.strictEqual(await status(), 403);
    await assertCallStatus(200, "touchSession", token);
    assert.deepStrictEqual((await profile.get()).get("storage_session_ids"), [
      session.id,
    ]);
    assert.strictEqual(await status(), 403);
    await assertCallStatus(200, "logoutSession", token);
    assert.strictEqual(await status(), 403);
  });
});

describe("Current teacher report-card scope", () => {
  it("omits conduct for teachers while preserving Admin and existing owner access", async () => {
    const teacherId = await makeUser("teacher", "ranking-teacher@bcc.test", {
      teacher: { assignments: [{ class_no: 10 }] },
    });
    const uid = await makeUser("student", "ranking-student@bcc.test", {
      student: { class_no: 10, status: "active" },
    });
    await makeUser("admin", "ranking-admin@bcc.test");
    await makeUser("parent", "ranking-parent@bcc.test", {
      parent: { children: [uid] },
    });
    const sessionId = "report-scope";
    const [teacher, adminUser, student, parent] = await Promise.all(
      [
        "ranking-teacher",
        "ranking-admin",
        "ranking-student",
        "ranking-parent",
      ].map((name) => login(`${name}@bcc.test`)),
    );
    const conduct = { conduct: "O" };
    const batch = db.batch();
    batch.set(db.doc(`academic_sessions/${sessionId}`), {
      label: "Synthetic term",
      starts_on: "2026-04-01",
    });
    batch.set(db.doc(`users/${uid}/enrollments/${sessionId}`), {
      session_id: sessionId,
      class_no: 10,
      status: "active",
      roll_number: "1",
    });
    batch.set(db.doc(`conduct/${sessionId}_${uid}`), conduct);
    batch.set(db.doc(`gradesheets/${sessionId}_${uid}`), {
      student: { id: uid, class_no: 10 },
      conduct,
    });
    await batch.commit();
    const params = { class_no: 10, session_id: sessionId, student_id: uid };
    const t = await call("getGradesheets", params, teacher.token);
    assert.equal(t.status, 200);
    assert.equal(t.body.result.sheets[0].student.id, uid);
    assert.ok(!Object.hasOwn(t.body.result.sheets[0], "conduct"));
    for (const account of [adminUser, student, parent]) {
      const r = await call("getGradesheets", params, account.token);
      assert.equal(r.status, 200);
      assert.deepStrictEqual(r.body.result.sheets[0].conduct, conduct);
    }
    assert.equal(
      (
        await call(
          "getGradesheets",
          { ...params, student_id: "unlinked" },
          parent.token,
        )
      ).status,
      403,
    );
    const signedParams = { ...params, include_signature: true };
    // default: no print_settings document at all -> the signature IS sent (it used to be skipped silently)
    const fsDefault = require("node:fs"),
      pngPath = require("node:path").resolve(
        __dirname,
        "../private-assets/principal-signature.png",
      );
    if (fsDefault.existsSync(pngPath)) {
      const byDefault = await call(
        "getGradesheets",
        signedParams,
        adminUser.token,
      );
      assert.equal(
        Buffer.compare(
          Buffer.from(byDefault.body.result.principalSignature, "base64"),
          fsDefault.readFileSync(pngPath),
        ),
        0,
      );
      await db
        .doc("print_settings/main")
        .set({ use_digital_signatures: false });
      const off = await call("getGradesheets", signedParams, adminUser.token);
      assert.ok(
        !Object.hasOwn(off.body.result, "principalSignature"),
        "explicit false switches the signature off",
      );
    }
    await db.doc("print_settings/main").set({ use_digital_signatures: true });
    assert.equal(
      (await call("getGradesheets", signedParams, null)).status,
      401,
    );
    for (const account of [adminUser, teacher, student, parent]) {
      const signed = await call("getGradesheets", signedParams, account.token);
      assert.equal(signed.status, 200);
      const fs = require("node:fs");
      const path = require("node:path").resolve(
        __dirname,
        "../private-assets/principal-signature.png",
      );
      if (fs.existsSync(path))
        assert.equal(
          Buffer.compare(
            Buffer.from(signed.body.result.principalSignature, "base64"),
            fs.readFileSync(path),
          ),
          0,
        );
      else assert.ok(!Object.hasOwn(signed.body.result, "principalSignature"));
    }
    const empty = await call(
      "getGradesheets",
      { ...signedParams, student_id: "no-card" },
      adminUser.token,
    );
    assert.deepStrictEqual(empty.body.result, { sheets: [] });
    const payload = {
      student_id: uid,
      session_id: sessionId,
      evaluations: {
        conduct: "S",
        public_speaking: "O",
        homework_completion: null,
        effort: "N",
        art: null,
      },
    };
    for (const account of [teacher, student, parent])
      assert.equal(
        (await call("saveYearlyEvaluation", payload, account.token)).status,
        403,
      );
    assert.equal(
      (
        await call(
          "saveYearlyEvaluation",
          { ...payload, evaluations: { ...payload.evaluations, conduct: "A" } },
          adminUser.token,
        )
      ).status,
      400,
    );
    const saved = await call("saveYearlyEvaluation", payload, adminUser.token);
    assert.equal(saved.status, 200);
    const expected = { conduct: "S", public_speaking: "O", effort: "N" };
    assert.deepStrictEqual(saved.body.result.evaluations, expected);
    for (const account of [student, parent]) {
      const card = await call("getGradesheets", params, account.token);
      assert.deepStrictEqual(card.body.result.sheets[0].conduct, expected);
    }

    await db.doc(`users/${teacherId}`).update({
      "teacher.assignments": [{ class_no: 12 }],
      "teacher.assigned_class_nos": [12],
    });
    assert.equal(
      (await call("getGradesheets", params, teacher.token)).status,
      403,
    );
  });
});

describe("Teacher meeting scope", () => {
  it("separates class admission, roster access, delegation and self-leave", async function () {
    this.timeout(60000); // Multiple device sign-ins and sequential callable/Firestore checks.
    const hostId = await makeUser("teacher", "meeting-host@bcc.test", {
      teacher: { assignments: [{ class_no: 10 }] },
    });
    await makeUser("teacher", "meeting-attendee@bcc.test", {
      teacher: { assignments: [{ class_no: 10 }] },
    });
    const replacementId = await makeUser(
      "teacher",
      "meeting-replacement@bcc.test",
      { teacher: { assignments: [{ class_no: 12 }] } },
    );
    await makeUser("admin", "meeting-admin@bcc.test");
    const [host, attendee, replacement, adminUser] = await Promise.all(
      ["host", "attendee", "replacement", "admin"].map((name) =>
        login(`meeting-${name}@bcc.test`),
      ),
    );
    const create = {
      kind: "ptm",
      audience: "classes",
      classes: [10],
      title: "Synthetic meeting",
    };
    assert.equal(
      (await call("createMeeting", { ...create, classes: [12] }, host.token))
        .status,
      403,
    );
    const made = await call("createMeeting", create, host.token);
    assert.equal(made.status, 200, JSON.stringify(made.body));
    const { id } = made.body.result;
    await db.doc(`meetings/${id}`).update({ status: "live" });
    assert.equal(
      (await call("staffMeetings", {}, host.token)).body.result.meetings[0].id,
      id,
    );
    assert.deepStrictEqual(
      (await call("staffMeetings", {}, replacement.token)).body.result.meetings,
      [],
    );
    assert.equal(
      (await call("joinMeeting", { id }, replacement.token)).status,
      403,
    );
    assert.equal((await call("joinMeeting", { id }, host.token)).status, 200);
    assert.equal(
      (await call("joinMeeting", { id }, attendee.token)).status,
      200,
    );
    const regular = (await call("meetingAttendance", { id }, attendee.token))
      .body.result;
    assert.deepStrictEqual(regular, { count: 2 });
    assert.equal(
      (await call("meetingAttendance", { id }, host.token)).body.result
        .participants.length,
      2,
    );
    await db.doc(`users/${hostId}`).update({
      "teacher.assignments": [{ class_no: 12 }],
      "teacher.assigned_class_nos": [12],
    });
    assert.equal(
      (await call("meetingSetStatus", { id, status: "ended" }, host.token))
        .status,
      403,
    );
    assert.equal((await call("leaveMeeting", { id }, host.token)).status, 200);
    assert.equal(
      (
        await call(
          "setMeetingStaff",
          { id, teacher_id: replacementId, manage: true },
          host.token,
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await call(
          "setMeetingStaff",
          { id, teacher_id: replacementId, manage: true },
          adminUser.token,
        )
      ).status,
      400,
    );
    // An explicit meeting grant cannot supersede current class assignments.
    await db.doc(`users/${replacementId}`).update({
      "teacher.assignments": [{ class_no: 10 }],
      "teacher.assigned_class_nos": [10],
    });
    assert.equal((await call("setMeetingStaff",
      { id, teacher_id: replacementId, manage: true }, adminUser.token)).status, 200);
    assert.equal(
      (
        await call(
          "meetingSetStatus",
          { id, status: "ended" },
          replacement.token,
        )
      ).status,
      200,
    );
    assert.equal(
      (await call("staffMeetings", { history: true }, replacement.token)).body
        .result.meetings[0].id,
      id,
    );
  });
});

describe("Super 15 teacher grants", () => {
  it("enforces distinct posting and publishing grants, including removal", async () => {
    const id = await makeUser("teacher", "programme-teacher@bcc.test", {
      teacher: { assignments: [{ class_no: 10 }] },
    });
    await makeUser("admin", "programme-admin@bcc.test");
    const teacher = await login("programme-teacher@bcc.test");
    const adminUser = await login("programme-admin@bcc.test");
    const set = (grants, token = adminUser.token) =>
      call(
        "adminUsers",
        { action: "set-super15-grants", user_id: id, grants },
        token,
      );
    const post = () =>
      call(
        "postDiscussionMessage",
        { scope: "super15", body: "Synthetic notice" },
        teacher.token,
      );
    const publish = (data) =>
      call(
        "saveSuper15Material",
        { kind: "material", title: "Synthetic material", ...data },
        teacher.token,
      );
    assert.equal((await set({ publish: true }, teacher.token)).status, 403);
    assert.equal((await post()).status, 403);
    assert.equal(
      (await publish({ url: "https://example.invalid/material" })).status,
      403,
    );
    assert.equal((await set({ post_chat: true })).status, 200);
    assert.equal((await post()).status, 200);
    assert.equal(
      (await publish({ url: "https://example.invalid/material" })).status,
      403,
    );
    assert.equal((await set({ publish: true })).status, 200);
    assert.equal((await post()).status, 403);
    assert.equal(
      (await publish({ file_path: "super15-uploads/someone-else/example.pdf" }))
        .status,
      400,
    );
    const own = `super15-uploads/${id}/synthetic.pdf`;
    const file = admin
      .storage()
      .bucket(`${PROJECT}.appspot.com`)
      .file(`bcc-content/${own}`);
    await file.save(Buffer.from([1]), {
      resumable: false,
      metadata: { contentType: "application/pdf" },
    });
    const made = await publish({ file_path: own });
    assert.equal(made.status, 200, JSON.stringify(made.body));
    const material = await db
      .doc(`super15_materials/${made.body.result.id}`)
      .get();
    assert.equal(material.get("created_by"), id);
    assert.match(material.get("file_path"), /^super15\/[^/]+[.]pdf$/);
    assert.equal((await file.exists())[0], false);
    assert.equal((await set({})).status, 200);
    assert.equal(
      (await publish({ url: "https://example.invalid/material" })).status,
      403,
    );
  });
});

describe("Scope-sensitive teacher dashboard cache", () => {
  it("cannot return a warm previous class cache after reassignment and fresh sign-in", async () => {
    const email = "dashboard-cache@bcc.test";
    const uid = await makeUser("teacher", email, {
      teacher: { assignments: [{ class_no: 10 }] },
    });
    const batch = db.batch();
    batch.set(db.doc("notes/cache-first"), {
      class_no: 10,
      title: "Synthetic class 10",
      created_at: "2026-12-05T00:00:00Z",
    });
    batch.set(db.doc("notes/cache-next"), {
      class_no: 12,
      title: "Synthetic class 12",
      created_at: "2026-12-05T00:00:00Z",
    });
    await batch.commit();
    const first = await call("dashboardStats", {}, (await login(email)).token);
    assert.equal(first.status, 200);
    assert.ok(first.body.result.recent.some((row) => row.id === "cache-first"));
    await db.doc(`users/${uid}`).update({
      "teacher.assignments": [{ class_no: 12 }],
      "teacher.assigned_class_nos": [12],
    });
    const next = await call("dashboardStats", {}, (await login(email)).token);
    assert.equal(next.status, 200);
    assert.ok(next.body.result.recent.some((row) => row.id === "cache-next"));
    assert.ok(!next.body.result.recent.some((row) => row.id === "cache-first"));
  });
});

describe("Authorized alumni and eNotes media", () => {
  it("serves only published alumni image associations to feature-enabled students", async () => {
    await makeUser("student", "media-alumni-student@bcc.test", {
      student: { class_no: 10, status: "active" },
    });
    await makeUser("admin", "media-alumni-admin@bcc.test");
    const student = await login("media-alumni-student@bcc.test"),
      administrator = await login("media-alumni-admin@bcc.test");
    const jpg = {
      image_b64: Buffer.from([255, 216, 255, 217]).toString("base64"),
    };
    assert.equal(
      (await call("uploadAlumniPhoto", jpg, student.token)).status,
      403,
    );
    const upload = await call("uploadAlumniPhoto", jpg, administrator.token);
    assert.equal(upload.status, 200);
    const { path } = upload.body.result;
    assert.match(path, /^p\/[^/]+[.]jpg$/);
    const [metadata] = await admin
      .storage()
      .bucket(`${PROJECT}.appspot.com`)
      .file(`alumni-photos/${path}`)
      .getMetadata();
    assert.ok(!metadata.metadata?.firebaseStorageDownloadTokens);
    await db
      .doc("alumni/media-alumni")
      .set({ photo_path: path, is_published: false });
    await db
      .doc("classes/10")
      .set({ features: { alumni: true } }, { merge: true });
    const data = { id: "media-alumni" };
    assert.equal(
      (await call("readAlumniPhoto", data, student.token)).status,
      403,
    );
    assert.equal(
      (await call("readAlumniPhoto", data, administrator.token)).status,
      200,
    );
    await db.doc("alumni/media-alumni").update({ is_published: true });
    assert.equal(
      (await call("readAlumniPhoto", data, student.token)).status,
      200,
    );
    await db.doc("classes/10").update({ "features.alumni": false });
    assert.equal(
      (await call("readAlumniPhoto", data, student.token)).status,
      403,
    );
    await db.doc("classes/10").update({ "features.alumni": "true" });
    assert.equal(
      (await call("readAlumniPhoto", data, student.token)).status,
      403,
    );
  });

  it("binds staged images to an article and applies later visibility and unpublishing changes", async () => {
    const owner = await makeUser("teacher", "media-enotes-teacher@bcc.test", {
      teacher: { assignments: [{ class_no: 10 }] },
    });
    await makeUser("student", "media-enotes-student@bcc.test", {
      student: { class_no: 10, status: "active" },
    });
    await makeUser("student", "media-enotes-other@bcc.test", {
      student: { class_no: 12, status: "active" },
    });
    const [teacher, student, other] = await Promise.all(
      ["teacher", "student", "other"].map((role) =>
        login(`media-enotes-${role}@bcc.test`),
      ),
    );
    const importId = "15ca15ca-aaaa-bbbb-cccc-555555555555";
    const path = `bcc-enotes/private-images/${importId}/15ca15ca-aaaa-bbbb-cccc-111111111111.png`;
    await admin
      .storage()
      .bucket(`${PROJECT}.appspot.com`)
      .file(path)
      .save(Buffer.from([2]), {
        resumable: false,
        metadata: { contentType: "image/png" },
      });
    await db
      .doc(`bcc_enotes_imports/${importId}`)
      .set({ owner_uid: owner, class_no: 10, paths: [path], article_id: null });
    await db
      .doc("subjects/media-subject")
      .set({ class_no: 10, name: "Synthetic" });
    assert.equal(
      (await call("readEnoteImage", { path, preview: true }, teacher.token))
        .status,
      200,
    );
    assert.notEqual((await call("readEnoteImage", { path }, null)).status, 200);
    const article = {
      class_no: 10,
      subject_id: "media-subject",
      title: "Synthetic article",
      blocks: [{ type: "image", path }],
    };
    const saved = await call(
      "bccEnotesSave",
      { ...article, visibility: "draft" },
      teacher.token,
    );
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const { id } = saved.body.result;
    assert.equal(
      (await call("readEnoteImage", { id, path }, teacher.token)).status,
      200,
    );
    assert.equal(
      (await call("readEnoteImage", { id, path }, student.token)).status,
      403,
    );
    assert.equal(
      (
        await call(
          "bccEnotesSave",
          { ...article, id, visibility: "students" },
          teacher.token,
        )
      ).status,
      200,
    );
    assert.equal(
      (await call("readEnoteImage", { id, path }, student.token)).status,
      200,
    );
    assert.equal(
      (await call("readEnoteImage", { id, path }, other.token)).status,
      403,
    );
    assert.equal(
      (
        await call(
          "bccEnotesSave",
          { ...article, id, visibility: "public" },
          teacher.token,
        )
      ).status,
      200,
    );
    assert.equal(
      (await call("readEnoteImage", { id, path }, null)).status,
      200,
    );
    assert.equal(
      (
        await call(
          "bccEnotesSave",
          { ...article, id, visibility: "draft" },
          teacher.token,
        )
      ).status,
      200,
    );
    assert.notEqual(
      (await call("readEnoteImage", { id, path }, null)).status,
      200,
    );
  });
});

describe("Web profile photo writes", () => {
  it("keeps owner and Admin upload permissions and writes bytes without a download token", async () => {
    const owner = await makeUser("student", "photo-write-student@bcc.test", {
      student: { class_no: 10, status: "active" },
    });
    const other = await makeUser("student", "photo-write-other@bcc.test", {
      student: { class_no: 10, status: "active" },
    });
    await makeUser("admin", "photo-write-admin@bcc.test");
    const [student, administrator] = await Promise.all([
      login("photo-write-student@bcc.test"),
      login("photo-write-admin@bcc.test"),
    ]);
    const data = {
      image_b64: Buffer.from([255, 216, 255, 217]).toString("base64"),
    };
    assert.equal(
      (
        await call(
          "uploadWebProfilePhoto",
          { ...data, user_id: other },
          student.token,
        )
      ).status,
      403,
    );
    assert.equal(
      (await call("uploadWebProfilePhoto", data, student.token)).status,
      200,
    );
    assert.equal(
      (
        await call(
          "uploadWebProfilePhoto",
          { ...data, user_id: other },
          administrator.token,
        )
      ).status,
      200,
    );
    const [meta] = await admin
      .storage()
      .bucket(`${PROJECT}.appspot.com`)
      .file(`student-photos/${owner}.jpg`)
      .getMetadata();
    assert.ok(!meta.metadata?.firebaseStorageDownloadTokens);
    assert.equal(
      (await db.doc(`users/${owner}`).get()).get("photo_path"),
      `${owner}.jpg`,
    );
  });
});

describe("student portal counts", () => {
  it("returns only enabled library counts for the session’s current class and verifies the unread audience", async function () {
    this.timeout(30000);
    const email = "portal-count-fixture@students.test";
    const uid = await makeUser("student", email, {
      student: { class_no: 9, status: "active" },
      last_notif_seen_at: "2098-01-01T00:00:00.000Z",
    });
    const { token } = await login(email);
    const date = "2099-01-01T00:00:00.000Z";
    const fixtures = {
      "classes/9": {
        features: { notes: true, lectures: true, homework: false },
      },
      "notes/count-own": { class_no: 9 },
      "notes/count-other": { class_no: 8 },
      "homework/count-disabled": { class_no: 9 },
      "notifications/count-centre": { audience: ["all"], created_at: date },
      "notifications/count-own-class": {
        audience: ["class_9"],
        created_at: date,
      },
      "notifications/count-other-class": {
        audience: ["class_8"],
        created_at: date,
      },
      [`users/${uid}/notif_reads/count-centre`]: {
        notif_created_at: date,
        read_at: date,
      },
    };
    try {
      await Promise.all(
        Object.entries(fixtures).map(([path, data]) => db.doc(path).set(data)),
      );
      const library = await call(
        "studentPortalCounts",
        { kind: "library" },
        token,
      );
      assert.equal(library.status, 200, JSON.stringify(library.body));
      assert.deepEqual(library.body.result, { notes: 1, lectures: 0 });
      const unread = await call(
        "studentPortalCounts",
        { kind: "unread" },
        token,
      );
      assert.equal(unread.status, 200, JSON.stringify(unread.body));
      assert.deepEqual(unread.body.result, { unread: 1 });
      assert.equal(
        (await call("studentPortalCounts", { kind: "library" }, null)).status,
        401,
      );
      await db.doc(`users/${uid}`).update({ "student.class_no": 8 });
      assert.equal(
        (await call("studentPortalCounts", { kind: "library" }, token)).status,
        403,
      );
    } finally {
      await Promise.all(
        Object.keys(fixtures).map((path) => db.doc(path).delete()),
      );
    }
  });
});

describe("Security regression checks", () => {
  it("blocks stale teacher calls and removes all indexed sessions on reassignment", async function () {
    this.timeout(60000);
    const id = await makeUser("teacher", "scope@bcc.test", {
      teacher: { assignments: [{ class_no: 10 }] },
    });
    await makeUser("admin", "scope-admin@bcc.test");
    const { token } = await login("scope@bcc.test");
    const adminLogin = await login("scope-admin@bcc.test");
    const ref = db.doc("users/" + id);
    const change = { action: "set-teacher-classes", user_id: id, assignments: [{ class_no: 11 }] };
    assert.equal((await call("adminUsers", change, token)).status, 403);
    assert.equal((await call("adminUsers", { ...change, user_id: "a/sessions/b" }, adminLogin.token)).status, 400);
    const invalid = await fetch(FN("getAdmissionSignature"), {
      method: "POST", headers: { "Content-Type": "application/json", "X-Firebase-AppCheck": "invalid" },
      body: JSON.stringify({ data: {} }),
    });
    assert.equal(invalid.status, 401); // invalid attestation never substitutes for Auth
    await ref.update({ "teacher.assignments": [{ class_no: 12 }], "teacher.assigned_class_nos": [12] });
    const post = { scope: "class", class_no: 10, body: "test", message: "test" };
    assert.equal((await call("postDiscussionMessage", post, token)).status, 403);
    assert.equal((await call("adminUsers", change, adminLogin.token)).status, 200);
    const account = await ref.get();
    assert.deepStrictEqual(account.get("teacher.assigned_class_nos"), [11]);
    assert.deepStrictEqual(account.get("storage_session_ids"), []);
    assert((await ref.collection("sessions").where("revoked_at", "==", null).get()).empty);
    assert.equal((await call("postDiscussionMessage", { ...post, class_no: 11 }, token)).status, 401);
  });

  it("denies prior-class attendance even when the student is now on the teacher roster", async () => {
    const sid = await makeUser("student", "transfer@bcc.test", { student: { class_no: 10 } });
    await makeUser("teacher", "newclass@bcc.test", { teacher: { assignments: [{ class_no: 10 }] } });
    const { token } = await login("newclass@bcc.test");
    const record = db.doc(`users/${sid}/attendance/2025-01`);
    await record.set({ class_no: 9, days: { "2025-01-01": "present" } });
    const month = { student_id: sid, month: "2025-01" };
    assert.equal((await call("attendanceMonth", month, token)).status, 403);
    assert.equal((await call("attendanceSummary", { ...month, from: "2025-01-01", to: "2025-01-02" }, token)).status, 403);
    assert.equal((await call("attendanceNotice", { student: sid, month: month.month }, token)).status, 403);
    await record.update({ class_no: 10 });
    assert.equal((await call("attendanceMonth", month, token)).status, 200);
  });

  it("deduplicates concurrent partial payment retries and rejects mismatched reuse", async function () {
    this.timeout(60000);
    const sid = await makeUser("student", "fee-test@bcc.test", { student: { class_no: 10 } });
    await makeUser("admin", "payment-admin@bcc.test");
    const invoice = db.doc("fee_invoices/" + sid + "_2026-12_tuition");
    await invoice.set({ amount: 500, adjustment: 0, paid: 0 });
    const { token } = await login("payment-admin@bcc.test");
    const data = { student_id: sid, period: "2026-12", method: "cash", paid_on: "2026-12-01",
      request_id: require("node:crypto").randomUUID(), items: [{ category: "Tuition", amount: 50 }] };
    const pay = (d) => call("recordFeePayment", d, token);
    const replies = await Promise.all([pay(data), pay(data)]);
    assert.deepStrictEqual(replies.map(r => r.status), [200, 200]);
    assert.equal(replies[0].body.result.receipt_no, replies[1].body.result.receipt_no);
    assert.equal((await pay({ ...data, method: "upi" })).status, 409);
    assert.equal((await invoice.get()).get("paid"), 50);
    const events = await db.collection("audit_log").where("target", "==", sid).get();
    assert.equal(events.docs.filter(d => d.get("action") === "fee_payment").length, 1);
  });
});
