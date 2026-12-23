const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} = require("@firebase/rules-unit-testing");
const {
  doc,
  getDocFromServer,
  setDoc,
  updateDoc,
  deleteDoc,
} = require("firebase/firestore");
const {
  ref,
  getBytes,
  getMetadata,
  listAll,
  uploadBytes,
  deleteObject,
} = require("firebase/storage");
const config = require("../../firebase.json");

const STUDENT = "phase1-student";
const PEER = "phase1-peer";
const OTHER = "phase1-other-class";
const TEACHER = "phase1-teacher";
const ADMIN = "phase1-admin";
const REVOKED_DB = "phase1-revoked-db";
const REVOKED_FILE = "phase1-revoked-file";
const INACTIVE_DB = "phase1-inactive-db";
const INACTIVE_FILE = "phase1-inactive-file";
const NOTES_STUDENT = "phase1-notes";
const SESSION = "phase1-session";
const MONTH = "2026-01";
const file = {
  note: "bcc-content/notes/10/phase1.pdf",
  otherNote: "bcc-content/notes/12/phase1.pdf",
  featureNote: "bcc-content/notes/11/phase1.pdf",
  staffNote: "bcc-content/notes/9/phase1.pdf",
  homework: "bcc-content/homework/12/phase1.pdf",
  answer: `answer-sheets/${STUDENT}/phase1.pdf`,
  peerAnswer: `answer-sheets/${PEER}/phase1.pdf`,
  otherAnswer: `answer-sheets/${OTHER}/phase1.pdf`,
  revokedAnswer: `answer-sheets/${REVOKED_FILE}/phase1.pdf`,
  inactiveAnswer: `answer-sheets/${INACTIVE_FILE}/phase1.pdf`,
  photo: `student-photos/${STUDENT}.jpg`,
  original: "bcc-enotes/source/phase1.docx",
  unknown: "phase1-private/file.pdf",
};

describe("Phase 1 authorization coverage", () => {
  let env;

  const student = (uid, classNo = 10) =>
    env.authenticatedContext(uid, { role: "student", classNo, bsid: SESSION });
  const teacher = (classes = [10]) =>
    env.authenticatedContext(TEACHER, {
      role: "teacher",
      classes,
      bsid: SESSION,
    });
  const admin = () =>
    env.authenticatedContext(ADMIN, { role: "admin", bsid: SESSION });
  const signedOut = () => env.unauthenticatedContext();
  const record = (context, path) => doc(context.firestore(), path);
  const object = (context, path) => ref(context.storage(), path);
  const revoke = (uid) =>
    env.withSecurityRulesDisabled((context) =>
      updateDoc(record(context, `users/${uid}/sessions/${SESSION}`), {
        revoked_at: "2026-01-15T00:00:00Z",
      }),
    );
  const deactivate = (uid) =>
    env.withSecurityRulesDisabled((context) =>
      updateDoc(record(context, `users/${uid}`), {
        is_active: false,
        "student.status": "paused",
      }),
    );
  async function expectRecord(context, path) {
    const snapshot = await assertSucceeds(
      getDocFromServer(record(context, path)),
    );
    assert.ok(
      snapshot.exists(),
      "The allowed control must reference a seeded document",
    );
  }

  before(async () => {
    env = await initializeTestEnvironment({
      projectId: "demo-bcc-hardening",
      firestore: {
        rules: readFileSync(config.firestore.rules, "utf8"),
        host: "127.0.0.1",
        port: config.emulators.firestore.port,
      },
      storage: {
        rules: readFileSync(config.storage.rules, "utf8"),
        host: "127.0.0.1",
        port: config.emulators.storage.port,
      },
    });
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async (context) => {
      const students = [
        STUDENT,
        PEER,
        OTHER,
        REVOKED_DB,
        REVOKED_FILE,
        INACTIVE_DB,
        INACTIVE_FILE,
        NOTES_STUDENT,
      ];
      const classOf = (uid) =>
        uid === OTHER ? 12 : uid === NOTES_STUDENT ? 11 : 10;
      await Promise.all([
        ...students.map((uid) =>
          setDoc(record(context, `users/${uid}`), {
            role: "student",
            is_active: true,
            permissions: [],
            storage_session_ids: [SESSION],
            student: { class_no: classOf(uid), status: "active" },
          }),
        ),
        setDoc(record(context, `users/${TEACHER}`), {
          role: "teacher",
          is_active: true,
          storage_session_ids: [SESSION],
        }),
        setDoc(record(context, `users/${ADMIN}`), {
          role: "admin",
          is_active: true,
        }),
        ...[...students, TEACHER, ADMIN].map((uid) =>
          setDoc(record(context, `users/${uid}/sessions/${SESSION}`), {
            revoked_at: null,
          }),
        ),
        ...[STUDENT, PEER, REVOKED_DB, INACTIVE_DB].map((uid) =>
          setDoc(record(context, `users/${uid}/attendance/${MONTH}`), {
            class_no: 10,
            records: {},
          }),
        ),
        ...[10, 11, 12, 9].map((classNo) =>
          setDoc(record(context, `classes/${classNo}`), {
            class_no: classNo,
            features: { notes: classNo !== 9 },
          }),
        ),
        setDoc(record(context, "notes/phase1-feature"), {
          class_no: 11,
          title: "Synthetic note",
        }),
        setDoc(record(context, "notes/phase1-staff"), {
          class_no: 9,
          title: "Synthetic staff note",
        }),
        setDoc(record(context, "fee_invoices/phase1"), {
          student_id: STUDENT,
          amount: 100,
        }),
      ]);
      for (const path of Object.values(file)) {
        const contentType = path.endsWith(".jpg")
          ? "image/jpeg"
          : "application/octet-stream";
        await uploadBytes(object(context, path), Uint8Array.of(1), {
          contentType,
        });
      }
    });
  });
  after(async () => {
    if (env) await env.cleanup();
  });

  for (const path of [
    `users/${STUDENT}`,
    `users/${STUDENT}/attendance/${MONTH}`,
    "fee_invoices/phase1",
  ]) {
    it(`denies signed-out Firestore reads of ${path}`, async () => {
      await expectRecord(student(STUDENT), path);
      await assertFails(getDocFromServer(record(signedOut(), path)));
    });
  }

  for (const [field, value] of [
    ["role", "admin"],
    ["student.class_no", 12],
    ["is_active", false],
    ["student.status", "paused"],
    ["permissions", ["admin"]],
  ]) {
    it(`denies student self-updates to ${field}`, async () => {
      const ownProfile = record(student(STUDENT), `users/${STUDENT}`);
      await expectRecord(student(STUDENT), `users/${STUDENT}`);
      await assertFails(updateDoc(ownProfile, { [field]: value }));
    });
  }

  it("denies a student deleting their own attendance record", async () => {
    const path = `users/${STUDENT}/attendance/${MONTH}`;
    await expectRecord(student(STUDENT), path);
    await assertFails(deleteDoc(record(student(STUDENT), path)));
  });

  it("denies a student deleting their own answer-sheet file", async () => {
    const ownFile = object(student(STUDENT), file.answer);
    await assertFails(getBytes(ownFile));
    await assertFails(deleteObject(ownFile));
  });

  it("denies a same-class peer reading another student’s attendance", async () => {
    const path = `users/${STUDENT}/attendance/${MONTH}`;
    await expectRecord(student(STUDENT), path);
    await expectRecord(student(PEER), `users/${PEER}/attendance/${MONTH}`);
    await assertFails(getDocFromServer(record(student(PEER), path)));
  });

  it("denies a same-class peer reading another student’s answer-sheet file", async () => {
    await assertFails(getBytes(object(student(STUDENT), file.answer)));
    await assertFails(getBytes(object(student(PEER), file.peerAnswer)));
    await assertFails(getBytes(object(student(PEER), file.answer)));
  });

  it("limits teacher Notes file reads to assigned classes", async () => {
    await assertFails(getBytes(object(teacher(), file.note)));
    await assertFails(getBytes(object(student(OTHER, 12), file.otherNote)));
    await assertFails(getBytes(object(teacher(), file.otherNote)));
  });

  it("limits teacher answer-sheet file reads to assigned classes", async () => {
    await assertFails(getBytes(object(teacher(), file.answer)));
    await assertFails(getBytes(object(student(OTHER, 12), file.otherAnswer)));
    await assertFails(getBytes(object(teacher(), file.otherAnswer)));
  });

  it("denies owner attendance reads after revoking a previously authorized session", async () => {
    const path = `users/${REVOKED_DB}/attendance/${MONTH}`;
    await expectRecord(student(REVOKED_DB), path);
    await revoke(REVOKED_DB);
    await assertFails(getDocFromServer(record(student(REVOKED_DB), path)));
    const session = await assertSucceeds(
      getDocFromServer(
        record(student(REVOKED_DB), `users/${REVOKED_DB}/sessions/${SESSION}`),
      ),
    );
    assert.ok(
      session.get("revoked_at"),
      "The owner can still see their revocation status",
    );
  });

  it("denies owner answer-sheet file reads after revoking a previously authorized session", async () => {
    await assertFails(
      getBytes(object(student(REVOKED_FILE), file.revokedAnswer)),
    );
    await revoke(REVOKED_FILE);
    await assertFails(
      getBytes(object(student(REVOKED_FILE), file.revokedAnswer)),
    );
  });

  it("denies inactive owners attendance reads even when their session is still registered", async () => {
    const path = `users/${INACTIVE_DB}/attendance/${MONTH}`;
    await expectRecord(student(INACTIVE_DB), path);
    await deactivate(INACTIVE_DB);
    await assertFails(getDocFromServer(record(student(INACTIVE_DB), path)));
  });

  it("denies inactive owners answer-sheet file reads even when their session is still registered", async () => {
    await assertFails(
      getBytes(object(student(INACTIVE_FILE), file.inactiveAnswer)),
    );
    await deactivate(INACTIVE_FILE);
    await assertFails(
      getBytes(object(student(INACTIVE_FILE), file.inactiveAnswer)),
    );
    await assertFails(getBytes(object(teacher(), file.inactiveAnswer)));
    await assertFails(getBytes(object(admin(), file.inactiveAnswer)));
  });

  it("denies student Notes file reads when the Notes feature is turned off", async () => {
    const path = "notes/phase1-feature";
    await expectRecord(student(NOTES_STUDENT, 11), path);
    await assertFails(
      getBytes(object(student(NOTES_STUDENT, 11), file.featureNote)),
    );
    await env.withSecurityRulesDisabled((context) =>
      updateDoc(record(context, "classes/11"), { "features.notes": false }),
    );
    await assertFails(
      getDocFromServer(record(student(NOTES_STUDENT, 11), path)),
    );
    await assertFails(
      getBytes(object(student(NOTES_STUDENT, 11), file.featureNote)),
    );
  });

  it("preserves Notes metadata and file access for authorized staff when the class feature is disabled", async () => {
    const path = "notes/phase1-staff";
    const assign = classNo => env.withSecurityRulesDisabled(context =>
      updateDoc(record(context, `users/${TEACHER}`), {
        teacher: { assignments: [{ class_no: classNo }], assigned_class_nos: [classNo] }
      }));
    await assign(9);
    for (const context of [teacher([9]), admin()]) {
      await expectRecord(context, path);
      await assertFails(getBytes(object(context, file.staffNote)));
    }
    await assign(10);
    await assertFails(getDocFromServer(record(teacher([9]), path)));
    await assertFails(getDocFromServer(record(teacher(), path)));
    await assertFails(getBytes(object(teacher(), file.staffNote)));
  });

  it("requires server authorization for direct photo reads, including the owner", async () => {
    for (const context of [
      student(STUDENT),
      student(PEER),
      student(OTHER, 12),
      teacher(),
      admin(),
      signedOut(),
    ]) {
      await assertFails(getBytes(object(context, file.photo)));
    }
    await assertFails(listAll(object(student(STUDENT), "student-photos")));
  });

  it("preserves owner and admin photo uploads and denies a student overwriting another photo", async () => {
    const image = Uint8Array.of(255, 216, 255, 217);
    const metadata = { contentType: "image/jpeg" };
    await assertSucceeds(
      uploadBytes(object(student(STUDENT), file.photo), image, metadata),
    );
    await assertFails(
      uploadBytes(object(student(PEER), file.photo), image, metadata),
    );
    await assertSucceeds(
      uploadBytes(object(admin(), file.photo), image, metadata),
    );
  });

  it("denies signed-out reads of private answer-sheet files", async () => {
    await assertFails(getBytes(object(student(STUDENT), file.answer)));
    await assertFails(getBytes(object(signedOut(), file.answer)));
  });

  it("denies cross-class homework file reads", async () => {
    await assertFails(getBytes(object(student(OTHER, 12), file.homework)));
    await assertFails(getBytes(object(student(STUDENT), file.homework)));
  });

  for (const [title, path] of [
    ["original eNotes files", file.original],
    ["unmatched private files", file.unknown],
  ]) {
    it(`denies active student reads of ${title}`, async () => {
      await env.withSecurityRulesDisabled((context) =>
        getMetadata(object(context, path)),
      );
      await assertFails(getBytes(object(student(STUDENT), path)));
    });
  }
});
