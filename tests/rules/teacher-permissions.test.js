"use strict";

const fs = require("node:fs");
const {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
} = require("@firebase/rules-unit-testing");
const {
  collection,
  doc,
  getDocFromServer,
  getDocsFromServer,
  query,
  setDoc,
  updateDoc,
  deleteDoc,
  where,
  writeBatch,
} = require("firebase/firestore");

describe("Teacher rankings and conduct", () => {
  let env;
  const rankings = ["exam_leaderboards", "quiz_boards", "class_boards"];
  const client = (uid, role, extra = {}) =>
    env
      .authenticatedContext(uid, { role, bsid: "device", ...extra })
      .firestore();
  const get = (db, path) => getDocFromServer(doc(db, path));

  it("uses the current profile for student, exam, quiz and material reads", async () => {
    const stale = client("reassigned", "teacher", { classes: [10] });
    const current = client("teacher", "teacher", { classes: [10] });
    const paths = ["users/student", "exams/test", "quizzes/test", "notes/test",
      "homework/test", "answer_sheets/test", "quizzes/test/questions/one"];
    await env.withSecurityRulesDisabled(async context => {
      const db = context.firestore();
      await updateDoc(doc(db, "users/student"), { "student.class_no": 10 });
      for (const path of paths.slice(1)) await setDoc(doc(db, path), { class_no: 10, student_id: "student" });
    });
    for (const path of paths) {
      await assertFails(get(stale, path));
      await assertSucceeds(get(current, path));
    }
    const link = { class_no: 10, created_by: "teacher", title: "Test", url: "https://example.org" };
    await assertSucceeds(setDoc(doc(current, "notebooklm_resources/allowed"), link));
    await assertFails(setDoc(doc(current, "notebooklm_resources/extra"), { ...link, role: "admin" }));
    await assertFails(setDoc(doc(stale, "notebooklm_resources/x"), {
      class_no: 10, created_by: "reassigned", title: "Test", url: "https://example.org"
    }));
  });

  before(async () => {
    env = await initializeTestEnvironment({
      projectId: "demo-bcc-hardening",
      firestore: {
        rules: fs.readFileSync("firestore.rules", "utf8"),
        host: "127.0.0.1",
        port: 8180,
      },
    });
    await env.clearFirestore();
    await env.withSecurityRulesDisabled((context) => {
      const db = context.firestore();
      const batch = writeBatch(db);
      const accounts = {
        teacher: {
          role: "teacher",
          teacher: {
            assignments: [{ class_no: 10 }],
            assigned_class_nos: [10],
          },
        },
        reassigned: {
          role: "teacher",
          teacher: {
            assignments: [{ class_no: 12 }],
            assigned_class_nos: [12],
          },
        },
        legacy: { role: "teacher" },
        admin: { role: "admin" },
        student: { role: "student" },
        parent: { role: "parent" },
      };
      for (const [uid, profile] of Object.entries(accounts)) {
        batch.set(doc(db, `users/${uid}`), { ...profile, is_active: true });
        batch.set(doc(db, `users/${uid}/sessions/device`), {
          revoked_at: null,
        });
      }
      for (const path of rankings) {
        batch.set(doc(db, `${path}/old-10`), {
          class_no: 10,
          historical: true,
        });
        batch.set(doc(db, `${path}/new-12`), { class_no: 12 });
      }
      batch.set(doc(db, "conduct/term_student"), {
        student_id: "student",
        session_id: "term",
        conduct: "O",
      });
      batch.set(doc(db, "gradesheets/term_student"), {
        student: { id: "student", class_no: 10 },
        conduct: { conduct: "O" },
      });
      batch.set(doc(db, "gradesheets/term_other"), {
        student: { id: "other", class_no: 10 },
        conduct: { conduct: "O" },
      });
      return batch.commit();
    });
  });

  after(async () => {
    await env?.cleanup();
  });

  for (const path of rankings) {
    it(`scopes ${path} gets and queries to the current class, including history`, async () => {
      const db = client("teacher", "teacher", { classes: [10] });
      await assertSucceeds(get(db, `${path}/old-10`));
      await assertFails(get(db, `${path}/new-12`));
      await assertSucceeds(
        getDocsFromServer(
          query(collection(db, path), where("class_no", "==", 10)),
        ),
      );
      await assertFails(getDocsFromServer(collection(db, path)));
      await assertFails(
        get(
          client("reassigned", "teacher", { classes: [10] }),
          `${path}/old-10`,
        ),
      );
      await assertFails(
        get(client("legacy", "teacher", { classes: [10] }), `${path}/old-10`),
      );
      await assertSucceeds(get(client("admin", "admin"), `${path}/new-12`));
    });
  }

  it("restricts conduct operations to Admin and preserves field and delete restrictions", async () => {
    const teacher = client("teacher", "teacher", { classes: [10] });
    const admin = client("admin", "admin");
    const path = "conduct/term_student";
    const record = { student_id: "student", session_id: "term", conduct: "O" };
    await assertFails(get(teacher, path));
    await assertFails(getDocsFromServer(collection(teacher, "conduct")));
    await assertFails(setDoc(doc(teacher, "conduct/new"), record));
    await assertFails(updateDoc(doc(teacher, path), { conduct: "S" }));
    await assertFails(deleteDoc(doc(teacher, path)));
    await assertSucceeds(get(admin, path));
    await assertSucceeds(setDoc(doc(admin, "conduct/new"), record));
    await assertSucceeds(updateDoc(doc(admin, path), { conduct: "S" }));
    await assertFails(updateDoc(doc(admin, path), { unapproved: true }));
    await assertFails(deleteDoc(doc(admin, path)));
  });

  it("keeps released cards for owners and linked parents while denying teacher stored reads", async () => {
    const path = "gradesheets/term_student";
    const student = client("student", "student", { classNo: 10 });
    const parent = client("parent", "parent", { children: ["student"] });
    await assertSucceeds(get(student, path));
    await assertSucceeds(get(parent, path));
    await assertFails(get(student, "gradesheets/term_other"));
    await assertFails(get(parent, "gradesheets/term_other"));
    await assertSucceeds(get(client("admin", "admin"), path));
    await assertFails(
      get(client("teacher", "teacher", { classes: [10] }), path),
    );
  });
});

describe("Teacher notification audiences", () => {
  let env;
  before(async () => {
    env = await initializeTestEnvironment({
      projectId: "demo-bcc-hardening",
      firestore: {
        rules: fs.readFileSync("firestore.rules", "utf8"),
        host: "127.0.0.1",
        port: 8180,
      },
    });
    await env.clearFirestore();
    await env.withSecurityRulesDisabled((context) => {
      const db = context.firestore();
      const batch = writeBatch(db);
      batch.set(doc(db, "users/notice-teacher"), {
        role: "teacher",
        is_active: true,
        teacher: { assignments: [{ class_no: 12 }], assigned_class_nos: [12] },
      });
      batch.set(doc(db, "users/notice-teacher/sessions/device"), {
        revoked_at: null,
      });
      for (const [id, classNo, audience] of [
        ["all", null, ["all"]],
        ["own", null, ["user_notice-teacher"]],
        ["other", null, ["user_someone"]],
        ["old", 10, ["class_10"]],
        ["current", 12, ["class_12"]],
        ["mixed", 12, ["class_12", "user_someone"]],
      ])
        batch.set(doc(db, `notifications/${id}`), {
          class_no: classNo,
          audience,
        });
      return batch.commit();
    });
  });
  after(async () => {
    await env?.cleanup();
  });

  it("allows centre-wide, own and current-class documents without granting an unscoped list", async () => {
    const db = env
      .authenticatedContext("notice-teacher", {
        role: "teacher",
        bsid: "device",
        classes: [10],
      })
      .firestore();
    for (const id of ["all", "own", "current"])
      await assertSucceeds(getDocFromServer(doc(db, `notifications/${id}`)));
    for (const id of ["other", "old", "mixed"])
      await assertFails(getDocFromServer(doc(db, `notifications/${id}`)));
    await assertFails(getDocsFromServer(collection(db, "notifications")));
  });
});

describe("Class calendar root and override access", () => {
  let env;
  before(async () => {
    env = await initializeTestEnvironment({
      projectId: "demo-bcc-hardening",
      firestore: {
        rules: fs.readFileSync("firestore.rules", "utf8"),
        host: "127.0.0.1",
        port: 8180,
      },
    });
    await env.clearFirestore();
    await env.withSecurityRulesDisabled((context) => {
      const db = context.firestore(),
        batch = writeBatch(db);
      for (const [uid, profile] of Object.entries({
        scoped: {
          role: "teacher",
          teacher: {
            assignments: [{ class_no: 10 }],
            assigned_class_nos: [10],
          },
        },
        administrator: { role: "admin" },
        learner: { role: "student" },
      })) {
        batch.set(doc(db, `users/${uid}`), { ...profile, is_active: true });
        batch.set(doc(db, `users/${uid}/sessions/device`), {
          revoked_at: null,
        });
      }
      for (const root of [
        "attendance_weekly_rules/example",
        "attendance_calendar/2026-12-10",
      ]) {
        batch.set(doc(db, root), { centre: true });
        for (const cls of [10, 12])
          batch.set(doc(db, `${root}/classes/${cls}`), { status: "working" });
      }
      return batch.commit();
    });
  });
  after(async () => {
    await env?.cleanup();
  });
  it("keeps shared calendars and scopes raw overrides to current teachers and Admin", async () => {
    const teacher = env
      .authenticatedContext("scoped", {
        role: "teacher",
        bsid: "device",
        classes: [12],
      })
      .firestore();
    const admin = env
      .authenticatedContext("administrator", { role: "admin", bsid: "device" })
      .firestore();
    const student = env
      .authenticatedContext("learner", {
        role: "student",
        bsid: "device",
        classNo: 10,
      })
      .firestore();
    for (const root of [
      "attendance_weekly_rules/example",
      "attendance_calendar/2026-12-10",
    ]) {
      await assertSucceeds(getDocFromServer(doc(student, root)));
      await assertSucceeds(
        getDocFromServer(doc(teacher, `${root}/classes/10`)),
      );
      await assertFails(getDocFromServer(doc(teacher, `${root}/classes/12`)));
      await assertFails(getDocFromServer(doc(student, `${root}/classes/10`)));
      await assertSucceeds(getDocFromServer(doc(admin, `${root}/classes/12`)));
    }
  });
});
