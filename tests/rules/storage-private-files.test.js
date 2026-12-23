"use strict";
// Storage Rules for private files (EMULATOR TEST: needs `firebase emulators:exec --only firestore,storage "npx mocha tests/rules/storage-private-files.test.js"`).
// NOT EXECUTED in the environment where it was written (the emulator download is blocked there). Syntax-checked only.
const fs = require("fs");
const {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} = require("@firebase/rules-unit-testing");
const { doc, setDoc } = require("firebase/firestore");
const {
  ref,
  getBytes,
  uploadBytes,
  deleteObject,
  getDownloadURL,
} = require("firebase/storage");
let env;
const SES = "s";
const ctx = (uid, role, extra = {}) =>
  env.authenticatedContext(uid, { role, bsid: SES, ...extra });
const pdf = { contentType: "application/pdf" };
const one = new Uint8Array([1]);
const paths = [
  "bcc-content/notes/10/x.pdf",
  "bcc-content/homework/10/x.pdf",
  "bcc-content/fees/qr.jpg",
  "bcc-content/super15/x.pdf",
  "answer-sheets/s10/x.pdf",
  "alumni-photos/p/x.jpg",
];

describe("private files: direct reads closed, uploads follow LIVE assignments, replace/delete server-only", () => {
  before(async () => {
    env = await initializeTestEnvironment({
      projectId: "demo-bcc-hardening",
      firestore: {
        rules: fs.readFileSync("firestore.rules", "utf8"),
        host: "127.0.0.1",
        port: 8180,
      },
      storage: {
        rules: fs.readFileSync("storage.rules", "utf8"),
        host: "127.0.0.1",
        port: 9199,
      },
    });
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      const people = {
        s10: { role: "student", student: { class_no: 10 } },
        adm: { role: "admin" },
        t10: {
          role: "teacher",
          teacher: {
            assignments: [{ class_no: 10 }],
            assigned_class_nos: [10],
          },
        },
        t9: {
          role: "teacher",
          teacher: { assignments: [{ class_no: 9 }], assigned_class_nos: [9] },
        },
        tOff: {
          role: "teacher",
          is_active: false,
          teacher: {
            assignments: [{ class_no: 10 }],
            assigned_class_nos: [10],
          },
        },
      };
      for (const [uid, p] of Object.entries(people)) {
        await setDoc(doc(db, `users/${uid}`), {
          is_active: true,
          storage_session_ids: [SES],
          ...p,
        });
        await setDoc(doc(db, `users/${uid}/sessions/${SES}`), {
          revoked_at: null,
        });
      }
      for (const p of paths)
        await uploadBytes(ref(c.storage(), p), one, {
          contentType: p.endsWith(".jpg") ? "image/jpeg" : "application/pdf",
        });
    });
  });
  after(() => env && env.cleanup());

  it("nobody can read a private file directly: student, teacher, admin, anonymous", async () => {
    const who = [
      ctx("s10", "student", { classNo: 10 }),
      ctx("t10", "teacher", { classes: [10] }),
      ctx("adm", "admin"),
      env.unauthenticatedContext(),
    ];
    for (const w of who)
      for (const p of paths) {
        await assertFails(getBytes(ref(w.storage(), p)));
        await assertFails(getDownloadURL(ref(w.storage(), p)));
      }
  });
  it("old download-token links cannot be minted or used by the browser (no read, no getDownloadURL)", async () => {
    await assertFails(
      getDownloadURL(ref(ctx("adm", "admin").storage(), paths[0])),
    );
  });
  it("rejects mismatched extensions, disguised files and empty documents", async () => {
    const storage = ctx("adm", "admin").storage();
    for (const prefix of ["answer-sheets/s10/", "bcc-content/notes/10/"]) {
      for (const name of ["x.html", "x.png", "x.exe.pdf"])
        await assertFails(uploadBytes(ref(storage, prefix + name), one, pdf));
      await assertFails(uploadBytes(ref(storage, prefix + "empty.pdf"), new Uint8Array(0), pdf));
    }
  });
  it("admin and the assigned teacher can upload notes and homework", async () => {
    await assertSucceeds(
      uploadBytes(
        ref(ctx("adm", "admin").storage(), "bcc-content/notes/9/new1.pdf"),
        one,
        pdf,
      ),
    );
    await assertSucceeds(
      uploadBytes(
        ref(
          ctx("t10", "teacher", { classes: [10] }).storage(),
          "bcc-content/homework/10/new2.pdf",
        ),
        one,
        pdf,
      ),
    );
  });
  it("a teacher cannot upload to an unassigned class, even if the token class list says otherwise (stale token)", async () => {
    await assertFails(
      uploadBytes(
        ref(
          ctx("t9", "teacher", { classes: [9, 10] }).storage(),
          "bcc-content/notes/10/stale.pdf",
        ),
        one,
        pdf,
      ),
    );
    await assertFails(
      uploadBytes(
        ref(
          ctx("t10", "teacher", { classes: [10] }).storage(),
          "bcc-content/notes/9/other.pdf",
        ),
        one,
        pdf,
      ),
    );
  });
  it("deactivated teacher, student and anonymous cannot upload", async () => {
    await assertFails(
      uploadBytes(
        ref(
          ctx("tOff", "teacher", { classes: [10] }).storage(),
          "bcc-content/notes/10/off.pdf",
        ),
        one,
        pdf,
      ),
    );
    await assertFails(
      uploadBytes(
        ref(
          ctx("s10", "student", { classNo: 10 }).storage(),
          "bcc-content/notes/10/stu.pdf",
        ),
        one,
        pdf,
      ),
    );
    await assertFails(
      uploadBytes(
        ref(
          env.unauthenticatedContext().storage(),
          "bcc-content/notes/10/anon.pdf",
        ),
        one,
        pdf,
      ),
    );
  });
  it("replace (overwrite) and delete are denied for everyone, including admin: they are server-side only", async () => {
    for (const w of [
      ctx("adm", "admin"),
      ctx("t10", "teacher", { classes: [10] }),
    ]) {
      await assertFails(
        uploadBytes(ref(w.storage(), "bcc-content/notes/10/x.pdf"), one, pdf),
      );
      await assertFails(
        deleteObject(ref(w.storage(), "bcc-content/notes/10/x.pdf")),
      );
    }
  });
  it("server-made Word preview files cannot be forged by the browser", async () => {
    await assertFails(
      uploadBytes(
        ref(
          ctx("adm", "admin").storage(),
          "bcc-content/notes/10/fake.docx.json",
        ),
        one,
        { contentType: "application/json" },
      ),
    );
  });
});
