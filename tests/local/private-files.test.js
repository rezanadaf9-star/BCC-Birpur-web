"use strict";
// Secure file access tests. Run:  node tests/local/private-files.test.js
// Runs the real readContentFile / saveContent code against an in-memory fake (no network, no emulator). Storage is a small stub.
// LOCAL ONLY: it cannot prove the Storage Rules or the live Firebase project; those need the emulator suites (npm run test:rules / test:functions).
const assert = require("assert");
const F = require("./fake-firebase").install();
const { db } = F;
const admin = require("firebase-admin");
const store = new Map(); // object name -> Buffer
admin.storage = () => ({
  bucket: () => ({
    file: (name) => ({
      getMetadata: async () => {
        if (!store.has(name)) {
          const e = new Error("nf");
          e.code = 404;
          throw e;
        }
        return [
          {
            size: String(store.get(name).length),
            generation: "1",
            contentType: "application/octet-stream",
          },
        ];
      },
      download: async () => [store.get(name)],
      exists: async () => [store.has(name)],
      setMetadata: async () => {},
    }),
  }),
});
const { readContentFile } = require("../../functions/lib/private-files");
const { parseTarget } = require("../../functions/lib/private-access");
const C = require("../../functions/lib/content");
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
const code = async (p) => {
  try {
    await p;
  } catch (e) {
    return e.code;
  }
  return "allowed";
};
const roles = {}; // uid -> role: a real ID token always carries the role claim set at sign-in
const open = (uid, path, bucket = "bcc-content", token = {}) =>
  readContentFile({
    auth: uid
      ? { uid, token: { role: roles[uid], bsid: "s-" + uid, ...token } }
      : undefined,
    data: { path: bucket + "/" + path },
  });
const user = (uid, o, sessionRevoked = false) => (
  (roles[uid] = o.role),
  Promise.all([
    db
      .doc("users/" + uid)
      .set({ full_name: uid, login_id: uid, is_active: true, ...o }),
    db.doc(`users/${uid}/sessions/s-${uid}`).set({
      platform: "web",
      revoked_at: sessionRevoked ? "2026-12-01" : null,
    }),
  ])
);
const file = (name, text = "hello") => store.set(name, Buffer.from(text));

(async () => {
  for (const n of [9, 10, 11]) {
    await db.doc("classes/" + n).set({
      class_no: n,
      is_active: true,
      features: { notes: true, homework: true },
    });
    for (const type of ["notes", "homework"]) {
      file(`bcc-content/${type}/${n}/f${n}.pdf`, `${type}-${n}`);
      await db
        .doc(`${type}/${type}${n}`)
        .set({ class_no: n, file_path: `${type}/${n}/f${n}.pdf` });
    }
  }
  file("bcc-content/notes/10/w.docx.json", "{}");
  await db.doc("notes/w10").set({ class_no: 10, file_path: "notes/10/w.docx" });
  file("bcc-content/homework/10/orphan.pdf"); // uploaded but never published
  await user("s10", { role: "student", student: { class_no: 10 } });
  await user("sOff", {
    role: "student",
    is_active: false,
    student: { class_no: 10, status: "paused" },
  });
  await user("sRev", { role: "student", student: { class_no: 10 } }, true);
  await user("t10", {
    role: "teacher",
    teacher: { assignments: [{ class_no: 10 }] },
  });
  await user("tOff", {
    role: "teacher",
    is_active: false,
    teacher: { assignments: [{ class_no: 10 }] },
  });
  await user(
    "tRev",
    { role: "teacher", teacher: { assignments: [{ class_no: 10 }] } },
    true,
  );
  await user("adm", { role: "admin" });
  await user("admOff", { role: "admin", is_active: false });
  await user("fakeAdm", { role: "student", student: { class_no: 10 } });

  const ok = async (uid, path, expectText, bucket) => {
    const r = await open(uid, path, bucket);
    assert.equal(Buffer.from(r.base64, "base64").toString(), expectText);
    return r;
  };

  await t(
    "Student",
    "Active Class 10 student opens Class 10 notes and homework",
    "bytes returned",
    async () => {
      await ok("s10", "notes/10/f10.pdf", "notes-10");
      await ok("s10", "homework/10/f10.pdf", "homework-10");
    },
  );
  await t(
    "Student",
    "Class 10 student opens a Word preview companion (.docx.json) of a published note",
    "bytes returned",
    () => ok("s10", "notes/10/w.docx.json", "{}"),
  );
  await t(
    "Student",
    "Class 10 student cannot open Class 9 or Class 11 files",
    "permission-denied",
    async () => {
      for (const p of [
        "notes/9/f9.pdf",
        "notes/11/f11.pdf",
        "homework/9/f9.pdf",
        "homework/11/f11.pdf",
      ])
        assert.equal(await code(open("s10", p)), "permission-denied", p);
    },
  );
  await t(
    "Student",
    "Deactivated / paused student is denied",
    "permission-denied",
    async () =>
      assert.equal(
        await code(open("sOff", "notes/10/f10.pdf")),
        "permission-denied",
      ),
  );
  await t(
    "Student",
    "Removed student (profile deleted) is denied",
    "denied",
    async () => {
      roles.gone = "student";
      await db.doc("users/gone/sessions/s-gone").set({ revoked_at: null });
      assert.notEqual(await code(open("gone", "notes/10/f10.pdf")), "allowed");
    },
  );
  await t(
    "Student",
    "Student with a revoked session is denied",
    "unauthenticated",
    async () =>
      assert.equal(
        await code(open("sRev", "notes/10/f10.pdf")),
        "unauthenticated",
      ),
  );
  await t(
    "Student",
    "Notes switched off for the class are denied (homework still opens)",
    "denied / allowed",
    async () => {
      await db
        .doc("classes/10")
        .update({ features: { notes: false, homework: true } });
      assert.equal(
        await code(open("s10", "notes/10/f10.pdf")),
        "permission-denied",
      );
      await ok("s10", "homework/10/f10.pdf", "homework-10");
      await db
        .doc("classes/10")
        .update({ features: { notes: true, homework: true } });
    },
  );
  await t(
    "Student",
    "An unpublished (orphan) upload cannot be opened, even by its own class",
    "permission-denied",
    async () =>
      assert.equal(
        await code(open("s10", "homework/10/orphan.pdf")),
        "permission-denied",
      ),
  );
  await t(
    "Student",
    "A claim saying class 9 does not help: the class comes from Firestore",
    "permission-denied",
    async () =>
      assert.equal(
        await code(
          open("s10", "notes/9/f9.pdf", "bcc-content", {
            classNo: 9,
            role: "student",
          }),
        ),
        "permission-denied",
      ),
  );
  await t(
    "Teacher",
    "Active teacher opens an assigned class file",
    "bytes returned",
    () => ok("t10", "homework/10/f10.pdf", "homework-10"),
  );
  await t(
    "Teacher",
    "Teacher cannot open an unassigned class file (even with a stale token claim)",
    "permission-denied",
    async () => {
      assert.equal(
        await code(
          open("t10", "notes/9/f9.pdf", "bcc-content", { classes: [9, 10] }),
        ),
        "permission-denied",
      );
    },
  );
  await t(
    "Teacher",
    "Deactivated teacher is denied",
    "permission-denied",
    async () =>
      assert.equal(
        await code(open("tOff", "notes/10/f10.pdf")),
        "permission-denied",
      ),
  );
  await t(
    "Teacher",
    "Teacher with a revoked session is denied",
    "unauthenticated",
    async () =>
      assert.equal(
        await code(open("tRev", "notes/10/f10.pdf")),
        "unauthenticated",
      ),
  );
  await t(
    "Teacher",
    "A teacher removed from the class in Firestore loses access at once",
    "permission-denied",
    async () => {
      await db
        .doc("users/t10")
        .update({ teacher: { assignments: [{ class_no: 11 }] } });
      assert.equal(
        await code(open("t10", "notes/10/f10.pdf")),
        "permission-denied",
      );
      await ok("t10", "notes/11/f11.pdf", "notes-11");
      await db
        .doc("users/t10")
        .update({ teacher: { assignments: [{ class_no: 10 }] } });
    },
  );
  await t(
    "Admin",
    "Active admin opens every class",
    "bytes returned",
    async () => {
      for (const n of [9, 10, 11])
        await ok("adm", `notes/${n}/f${n}.pdf`, `notes-${n}`);
    },
  );
  await t(
    "Admin",
    "Deactivated admin is denied",
    "permission-denied",
    async () =>
      assert.equal(
        await code(open("admOff", "notes/10/f10.pdf")),
        "permission-denied",
      ),
  );
  await t(
    "Admin",
    "A student whose token claims role=admin is denied (role comes from the profile)",
    "permission-denied",
    async () =>
      assert.equal(
        await code(
          open("fakeAdm", "notes/9/f9.pdf", "bcc-content", { role: "admin" }),
        ),
        "permission-denied",
      ),
  );
  await t(
    "Admin",
    'Signing in with the ID "admin" grants nothing: only the stored admin role does',
    "a student is denied",
    async () => {
      await user("admin", { role: "student", student: { class_no: 10 } });
      assert.equal(
        await code(open("admin", "notes/9/f9.pdf")),
        "permission-denied",
      );
    },
  );
  await t(
    "Anonymous",
    "Unauthenticated user is denied",
    "unauthenticated",
    async () =>
      assert.equal(
        await code(open(null, "notes/10/f10.pdf")),
        "unauthenticated",
      ),
  );
  await t(
    "Anonymous",
    "A token without a session id (bsid) is denied",
    "unauthenticated",
    async () =>
      assert.equal(
        await code(
          readContentFile({
            auth: { uid: "s10", token: {} },
            data: { path: "bcc-content/notes/10/f10.pdf" },
          }),
        ),
        "unauthenticated",
      ),
  );
  await t(
    "Paths",
    "Traversal, other folders and odd names are refused",
    "invalid-argument or permission-denied",
    async () => {
      for (const [b, p] of [
        ["bcc-content", "notes/10/../9/f9.pdf"],
        ["bcc-content", "student-photos/x.jpg"],
        ["bcc-content", "notes/13/f.pdf"],
        ["bcc-content", "notes/10/f.exe"],
        ["site-public", "a.jpg"],
        ["bcc-content", "notes/10//f.pdf"],
      ])
        assert.equal(
          await code(open("adm", p, b)),
          p.includes("..") ? "invalid-argument" : "permission-denied",
          b + "/" + p,
        );
      assert.equal(parseTarget("bcc-content", "notes/10/f10.pdf").classNo, 10);
    },
  );
  await t(
    "Files",
    "Missing object -> not-found; oversize object is refused",
    "not-found / failed-precondition",
    async () => {
      await db
        .doc("notes/gone")
        .set({ class_no: 10, file_path: "notes/10/gone.pdf" });
      assert.equal(await code(open("s10", "notes/10/gone.pdf")), "not-found");
      file("bcc-content/notes/10/big.pdf");
      store.set("bcc-content/notes/10/big.pdf", { length: 16 * 1024 * 1024 });
      await db
        .doc("notes/big")
        .set({ class_no: 10, file_path: "notes/10/big.pdf" });
      assert.equal(
        await code(open("s10", "notes/10/big.pdf")),
        "failed-precondition",
      );
    },
  );
  await t(
    "Answer sheets",
    "Own sheet yes; another student no; admin yes; teacher of the class yes; other teacher no; linked parent yes",
    "as listed",
    async () => {
      file("answer-sheets/s10/a.pdf", "sheet");
      const sheet = db.doc("answer_sheets/s10_original");
      await sheet.set({ student_id: "s10", file_path: "s10/a.pdf", class_no: 9 });
      assert.equal(await code(open("t10", "s10/a.pdf", "answer-sheets")), "permission-denied");
      await sheet.update({ class_no: 10 });
      await user("s10b", { role: "student", student: { class_no: 10 } });
      await user("t9", {
        role: "teacher",
        teacher: { assignments: [{ class_no: 9 }] },
      });
      await user("par", { role: "parent", parent: { children: ["s10"] } });
      await ok("s10", "s10/a.pdf", "sheet", "answer-sheets");
      await ok("adm", "s10/a.pdf", "sheet", "answer-sheets");
      await ok("t10", "s10/a.pdf", "sheet", "answer-sheets");
      await ok("par", "s10/a.pdf", "sheet", "answer-sheets");
      assert.equal(
        await code(open("s10b", "s10/a.pdf", "answer-sheets")),
        "permission-denied",
      );
      assert.equal(
        await code(open("t9", "s10/a.pdf", "answer-sheets")),
        "permission-denied",
      );
    },
  );
  await t(
    "Fee QR",
    "Any active signed-in user opens it; a revoked session does not",
    "allowed / unauthenticated",
    async () => {
      file("bcc-content/fees/qr.jpg", "qr");
      await ok("s10", "fees/qr.jpg", "qr");
      assert.equal(await code(open("sRev", "fees/qr.jpg")), "unauthenticated");
    },
  );
  await t(
    "Super 15",
    "Admin yes; member student yes; non-member no; teacher only with read permission",
    "as listed",
    async () => {
      file("bcc-content/super15/m.pdf", "m");
      await db.doc("super15_members/s10").set({ is_active: true });
      await ok("adm", "super15/m.pdf", "m");
      await ok("s10", "super15/m.pdf", "m");
      assert.equal(
        await code(open("s10b", "super15/m.pdf")),
        "permission-denied",
      );
      assert.equal(
        await code(open("t10", "super15/m.pdf")),
        "permission-denied",
      );
      await db.doc("users/t10").update({
        teacher: {
          assignments: [{ class_no: 10 }],
          super15: { read_materials: true },
        },
      });
      await ok("t10", "super15/m.pdf", "m");
    },
  );
  // ---- uploads, replacements, deletions ----
  const staleTeacher = {
    auth: {
      uid: "t10",
      token: { role: "teacher", bsid: "s-t10", classes: [9, 10] },
    },
  };
  await t(
    "Upload",
    "A teacher not assigned to the class cannot add content, even with a stale class claim",
    "permission-denied",
    async () =>
      assert.equal(
        await code(
          C.saveContent({
            ...staleTeacher,
            data: {
              type: "notes",
              class_no: 9,
              subject_id: "x",
              title: "t",
              file_path: "notes/9/z.pdf",
            },
          }),
        ),
        "permission-denied",
      ),
  );
  await t(
    "Upload",
    "Teachers cannot replace or delete content (admin only)",
    "permission-denied",
    async () => {
      for (const fn of [C.updateContent, C.deleteContent])
        assert.equal(
          await code(
            fn({ ...staleTeacher, data: { type: "notes", id: "notes10" } }),
          ),
          "permission-denied",
        );
    },
  );
  await t(
    "Upload",
    "Students cannot add, replace or delete content",
    "permission-denied",
    async () => {
      for (const fn of [C.saveContent, C.updateContent, C.deleteContent])
        assert.equal(
          await code(
            fn({
              auth: { uid: "s10", token: { role: "student", bsid: "s-s10" } },
              data: { type: "notes", class_no: 10, id: "x" },
            }),
          ),
          "permission-denied",
        );
    },
  );
  const failed = results.filter((r) => !r.pass).length;
  console.log(
    `\nPRIVATE FILE TESTS: ${results.length - failed}/${results.length} passed`,
  );
  process.exit(failed ? 1 : 0);
})();
