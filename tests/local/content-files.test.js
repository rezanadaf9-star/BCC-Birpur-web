"use strict";
// Private-file access tests (local): the REAL functions/lib/private-files.js (readContentFile) and the REAL browser reader js/core/storage.js
// run against the in-memory fake + an in-memory Storage bucket. The Firebase web SDK and the network are stubbed.
// Run:  node tests/local/content-files.test.js
// LOCAL ONLY. Storage Rules are NOT exercised here (they need the emulator: tests/rules/storage-private-files.test.js, not run in this environment).
const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { register } = require("node:module");
const { pathToFileURL } = require("node:url");
register(pathToFileURL(path.join(__dirname, "esm-stubs.mjs")).href);
const F = require("./fake-firebase").install();
const admin = require("firebase-admin");
const P = require("../../functions/lib/private-files");
const C = require("../../functions/lib/content");
const { db } = F;

// ---- in-memory bucket with real range reads ----
const objects = new Map();
const put = (p, buf, o = {}) =>
  objects.set(p, { buf, generation: String(o.generation || 1) });
admin.storage = () => ({
  bucket: () => ({
    file: (p, opts) => ({
      getMetadata: async () => {
        const o = objects.get(p);
        if (
          !o ||
          (opts && opts.generation && String(opts.generation) !== o.generation)
        ) {
          const e = new Error("No such object");
          e.code = 404;
          throw e;
        }
        return [
          {
            size: String(o.buf.length),
            generation: o.generation,
            contentType: "application/octet-stream",
          },
        ];
      },
      download: async ({ start, end } = {}) => {
        const o = objects.get(p);
        if (!o) {
          const e = new Error("nf");
          e.code = 404;
          throw e;
        }
        return [
          o.buf.subarray(start || 0, end === undefined ? undefined : end + 1),
        ];
      },
    }),
  }),
});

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
const read = (who, data) =>
  P.readContentFile({
    auth: who
      ? {
          uid: who.uid,
          token: { role: who.tokenRole || who.role, bsid: "b-" + who.uid },
        }
      : null,
    data,
  });
const denies = async (p, code, reason) => {
  try {
    await p;
  } catch (e) {
    if (code && e.code !== code)
      throw new Error(`expected ${code}, got ${e.code}: ${e.message}`);
    if (reason && (!e.details || e.details.reason !== reason))
      throw new Error(
        `expected reason ${reason}, got ${JSON.stringify(e.details)}`,
      );
    return e;
  }
  throw new Error("expected a refusal but the file was served");
};
const serves = async (p) => {
  const r = await p;
  assert.ok(typeof r.base64 === "string");
  return r;
};
const mk = async (uid, role, o = {}) => {
  await db.doc("users/" + uid).set({
    role,
    full_name: uid,
    login_id: uid,
    is_active: true,
    ...o.profile,
  });
  if (o.session !== false)
    await db
      .doc(`users/${uid}/sessions/b-${uid}`)
      .set({ platform: "web", revoked_at: o.revoked ? "2026-01-01" : null });
  return { uid, role, tokenRole: o.tokenRole };
};

(async () => {
  for (const c of [9, 10, 11])
    await db
      .doc("classes/" + c)
      .set({ class_no: c, features: { notes: true, homework: true } });
  await db
    .doc("classes/12")
    .set({ class_no: 12, features: { notes: false, homework: false } });
  const pdf10 = Buffer.from("%PDF-class10-notes"),
    pdf9 = Buffer.from("%PDF-class9"),
    pdf11 = Buffer.from("%PDF-class11"),
    hw10 = Buffer.from("%PDF-hw10");
  put("bcc-content/notes/10/n10.pdf", pdf10);
  put("bcc-content/notes/9/n9.pdf", pdf9);
  put("bcc-content/notes/11/n11.pdf", pdf11);
  put("bcc-content/homework/10/h10.pdf", hw10);
  put("bcc-content/notes/12/n12.pdf", Buffer.from("x"));
  put("bcc-content/notes/10/w10.docx", Buffer.from("docx-bytes"));
  put("bcc-content/notes/10/w10.docx.json", Buffer.from('{"blocks":[]}'));
  put("bcc-content/notes/10/orphan.pdf", Buffer.from("unpublished"));
  const big = crypto.randomBytes(15 * 1024 * 1024);
  put("bcc-content/homework/10/big.pdf", big);
  put("bcc-content/notes/10/huge.pdf", Buffer.alloc(15 * 1024 * 1024 + 1));
  const rec = (type, c, file) =>
    db
      .doc(`${type}/r-${file}`)
      .set({ class_no: c, file_path: `${type}/${c}/${file}`, title: file });
  await rec("notes", 10, "n10.pdf");
  await rec("notes", 9, "n9.pdf");
  await rec("notes", 11, "n11.pdf");
  await rec("homework", 10, "h10.pdf");
  await rec("homework", 10, "big.pdf");
  await rec("notes", 10, "w10.docx");
  await rec("notes", 12, "n12.pdf");
  await rec("notes", 10, "huge.pdf");

  const s10 = await mk("s10", "student", {
    profile: { student: { class_no: 10 } },
  });
  const s9 = await mk("s9", "student", {
    profile: { student: { class_no: 9 } },
  });
  const s12 = await mk("s12", "student", {
    profile: { student: { class_no: 12 } },
  });
  const sOff = await mk("sOff", "student", {
    profile: { is_active: false, student: { class_no: 10 } },
  });
  const sRev = await mk("sRev", "student", {
    revoked: true,
    profile: { student: { class_no: 10 } },
  });
  const sNoSes = await mk("sNoSes", "student", {
    session: false,
    profile: { student: { class_no: 10 } },
  });
  const t10 = await mk("t10", "teacher", {
    profile: {
      teacher: { assignments: [{ class_no: 10 }], assigned_class_nos: [10] },
    },
  });
  const t9 = await mk("t9", "teacher", {
    profile: {
      teacher: { assignments: [{ class_no: 9 }], assigned_class_nos: [9] },
    },
  });
  const tOff = await mk("tOff", "teacher", {
    profile: { is_active: false, teacher: { assignments: [{ class_no: 10 }] } },
  });
  const tRev = await mk("tRev", "teacher", {
    revoked: true,
    profile: { teacher: { assignments: [{ class_no: 10 }] } },
  });
  const adm = await mk("adm", "admin");
  const admOff = await mk("admOff", "admin", { profile: { is_active: false } });
  const admRev = await mk("admRev", "admin", { revoked: true });
  const fakeAdmin = await mk("fakeAdmin", "student", {
    tokenRole: "admin",
    profile: { student: { class_no: 10 } },
  }); // token says admin, profile says student
  const par = await mk("par", "parent", {
    profile: { parent: { children: ["s10"] } },
  });
  const N10 = { path: "bcc-content/notes/10/n10.pdf" };

  // ---------- student ----------
  await t(
    "Student",
    "Active class 10 student opens class 10 notes and homework",
    "bytes returned",
    async () => {
      assert.equal(
        Buffer.from((await serves(read(s10, N10))).base64, "base64").toString(),
        pdf10.toString(),
      );
      await serves(read(s10, { path: "bcc-content/homework/10/h10.pdf" }));
    },
  );
  await t(
    "Student",
    "Class 10 student cannot open class 9 or class 11 files",
    "permission-denied",
    async () => {
      for (const p of [
        "bcc-content/notes/9/n9.pdf",
        "bcc-content/notes/11/n11.pdf",
      ])
        await denies(
          read(s10, { path: p }),
          "permission-denied",
          "file_denied",
        );
    },
  );
  await t(
    "Student",
    "Class is taken from the profile, not from the browser or the token",
    "a student whose token claims class 11 still only gets their real class",
    async () => {
      const forged = { ...s10 };
      await denies(
        P.readContentFile({
          auth: {
            uid: "s10",
            token: { role: "student", bsid: "b-s10", classNo: 11 },
          },
          data: { path: "bcc-content/notes/11/n11.pdf" },
        }),
        "permission-denied",
      );
    },
  );
  await t("Student", "Deactivated student", "permission-denied", () =>
    denies(read(sOff, N10), "permission-denied"),
  );
  await t("Student", "Revoked-session student", "unauthenticated", () =>
    denies(read(sRev, N10), "unauthenticated"),
  );
  await t("Student", "Session document missing", "unauthenticated", () =>
    denies(read(sNoSes, N10), "unauthenticated"),
  );
  await t(
    "Student",
    "Notes feature switched off for the class",
    "denied even for the right class",
    async () => {
      await denies(
        read(s12, { path: "bcc-content/notes/12/n12.pdf" }),
        "permission-denied",
      );
    },
  );
  await t(
    "Student",
    "File not belonging to any published item (orphan upload)",
    "denied for students",
    () =>
      denies(
        read(s10, { path: "bcc-content/notes/10/orphan.pdf" }),
        "permission-denied",
      ),
  );
  await t(
    "Student",
    "Deleted content: record removed",
    "denied immediately",
    async () => {
      await db.doc("notes/r-n9.pdf").delete();
      await denies(
        read(s9, { path: "bcc-content/notes/9/n9.pdf" }),
        "permission-denied",
      );
      await rec("notes", 9, "n9.pdf");
    },
  );
  await t(
    "Student",
    "Word document and its preview file",
    "both readable by the right class only",
    async () => {
      await serves(read(s10, { path: "bcc-content/notes/10/w10.docx" }));
      const r = await serves(
        read(s10, { path: "bcc-content/notes/10/w10.docx.json" }),
      );
      assert.equal(r.contentType, "application/json");
      await denies(
        read(s9, { path: "bcc-content/notes/10/w10.docx.json" }),
        "permission-denied",
      );
    },
  );
  await t(
    "Student",
    "Parent account cannot read class notes",
    "permission-denied",
    () => denies(read(par, N10), "permission-denied"),
  );

  // ---------- teacher ----------
  await t(
    "Teacher",
    "Teacher reads an assigned class (live assignments)",
    "bytes",
    async () => {
      await serves(read(t10, N10));
      await serves(read(t10, { path: "bcc-content/homework/10/h10.pdf" }));
      await serves(read(t10, { path: "bcc-content/notes/10/orphan.pdf" }));
    },
  );
  await t(
    "Teacher",
    "Teacher cannot open an unassigned class",
    "permission-denied",
    async () => {
      await denies(read(t9, N10), "permission-denied");
      await denies(
        read(t10, { path: "bcc-content/notes/9/n9.pdf" }),
        "permission-denied",
      );
    },
  );
  await t(
    "Teacher",
    "Assignment removed after login: the old token class list does not help",
    "denied at once",
    async () => {
      await db.doc("users/t10").update({
        teacher: { assignments: [{ class_no: 9 }], assigned_class_nos: [9] },
      });
      await denies(
        P.readContentFile({
          auth: {
            uid: "t10",
            token: { role: "teacher", bsid: "b-t10", classes: [10] },
          },
          data: N10,
        }),
        "permission-denied",
      );
      await db.doc("users/t10").update({
        teacher: {
          assignments: [{ class_no: 10 }],
          assigned_class_nos: [10],
        },
      });
    },
  );
  await t("Teacher", "Deactivated teacher", "permission-denied", () =>
    denies(read(tOff, N10), "permission-denied"),
  );
  await t("Teacher", "Revoked-session teacher", "unauthenticated", () =>
    denies(read(tRev, N10), "unauthenticated"),
  );

  // ---------- admin / anonymous ----------
  await t(
    "Admin",
    "Active admin opens every class",
    "bytes for 9, 10, 11",
    async () => {
      for (const p of [
        "notes/9/n9.pdf",
        "notes/10/n10.pdf",
        "notes/11/n11.pdf",
        "homework/10/h10.pdf",
      ])
        await serves(read(adm, { path: "bcc-content/" + p }));
    },
  );
  await t(
    "Admin",
    "Deactivated admin / revoked admin session",
    "denied",
    async () => {
      await denies(read(admOff, N10), "permission-denied");
      await denies(read(admRev, N10), "unauthenticated");
    },
  );
  await t(
    "Admin",
    'Token claims admin but the account is not admin ("unauthorised admin")',
    "permission-denied",
    () =>
      denies(
        read(fakeAdmin, { path: "bcc-content/notes/9/n9.pdf" }),
        "permission-denied",
      ),
  );
  await t("Anonymous", "Unauthenticated request", "unauthenticated", () =>
    denies(read(null, N10), "unauthenticated"),
  );
  await t(
    "Anonymous",
    "Signed in but no session claim (bsid)",
    "unauthenticated",
    () =>
      denies(
        P.readContentFile({
          auth: { uid: "s10", token: { role: "student" } },
          data: N10,
        }),
        "unauthenticated",
      ),
  );

  // ---------- paths ----------
  await t(
    "Paths",
    "Traversal, odd shapes, other buckets, super-long paths",
    "refused before any lookup",
    async () => {
      for (const p of [
        "bcc-content/notes/10/../9/n9.pdf",
        "bcc-content/notes/10/n10.pdf/../../9/n9.pdf",
        "student-photos/x.jpg",
        "bcc-enotes/source/x.docx",
        "bcc-content/super15-uploads/u/x.pdf",
        "bcc-content/notes/10/n10.exe",
        "bcc-content/notes/010/n10.pdf",
        "bcc-content/notes/99/x.pdf",
        "/bcc-content/notes/10/n10.pdf",
        "x".repeat(400),
        "",
        123,
        null,
      ])
        await denies(read(adm, { path: p }), null);
    },
  );
  await t(
    "Paths",
    "Error messages do not leak internals or reveal whether a file exists",
    "same denial for missing and forbidden files",
    async () => {
      const a = await denies(read(s10, { path: "bcc-content/notes/9/n9.pdf" }));
      const b = await denies(
        read(s10, { path: "bcc-content/notes/9/nothing.pdf" }),
      );
      assert.equal(a.message, b.message);
      assert.ok(!/firestore|bucket|stack|users\//i.test(a.message));
      const m = await denies(
        read(adm, { path: "bcc-content/notes/10/nothere.pdf" }),
        "not-found",
        "file_missing",
      );
      assert.ok(!/bucket|gs:\/\//i.test(m.message));
    },
  );
  await t("Paths", "Bad offset / generation", "invalid-argument", async () => {
    for (const d of [
      { offset: -1 },
      { offset: 1.5 },
      { offset: "x" },
      { generation: "abc" },
      { offset: 9999999 },
    ])
      await denies(read(s10, { ...N10, ...d }), "invalid-argument");
  });

  // ---------- 15 MB ----------
  await t(
    "Chunking",
    "15 MB file arrives in 4 MiB pieces; each reply stays small",
    "4 pieces, each reply under 6 MB of base64",
    async () => {
      let off = 0,
        parts = 0,
        gen;
      const out = [];
      for (;;) {
        const r = await read(s10, {
          path: "bcc-content/homework/10/big.pdf",
          offset: off,
          ...(gen ? { generation: gen } : {}),
        });
        gen = r.generation;
        assert.ok(r.base64.length < 6 * 1024 * 1024);
        out.push(Buffer.from(r.base64, "base64"));
        parts++;
        off += r.length;
        if (r.done) break;
      }
      assert.equal(parts, 4);
      assert.ok(Buffer.concat(out).equals(big));
      return `${parts} pieces, ${off} bytes identical`;
    },
  );
  await t(
    "Chunking",
    "Each piece is authorised again (access removed between pieces)",
    "second piece refused",
    async () => {
      const r1 = await read(s10, { path: "bcc-content/homework/10/big.pdf" });
      assert.equal(r1.done, false);
      await db.doc("users/s10").update({ is_active: false });
      try {
        await denies(
          read(s10, {
            path: "bcc-content/homework/10/big.pdf",
            offset: r1.length,
            generation: r1.generation,
          }),
          "permission-denied",
        );
      } finally {
        await db.doc("users/s10").update({ is_active: true });
      }
    },
  );
  await t("Chunking", "File over 15 MB", "refused", () =>
    denies(
      read(adm, { path: "bcc-content/notes/10/huge.pdf" }),
      "failed-precondition",
      "file_too_large",
    ),
  );
  await t(
    "Chunking",
    "Replaced object (generation changed mid-download)",
    "not-found, no mixed bytes",
    async () => {
      const r1 = await read(s10, { path: "bcc-content/homework/10/big.pdf" });
      put("bcc-content/homework/10/big.pdf", big, { generation: 2 });
      try {
        await denies(
          read(s10, {
            path: "bcc-content/homework/10/big.pdf",
            offset: r1.length,
            generation: r1.generation,
          }),
          "not-found",
        );
      } finally {
        put("bcc-content/homework/10/big.pdf", big, { generation: 1 });
      }
    },
  );

  // ---------- other private features ----------
  put("answer-sheets/s10/sheet1.pdf", Buffer.from("sheet"));
  put("bcc-content/fees/qr1.jpg", Buffer.from("qr"));
  put("bcc-content/super15/m1.pdf", Buffer.from("s15"));
  put("alumni-photos/p/a1.jpg", Buffer.from("alumnus"));
  const sOther = await mk("sOther", "student", {
    profile: { student: { class_no: 10 } },
  });
  await db.doc("users/s10").update({ student: { class_no: 10 } });
  await t(
    "Answer sheets",
    "Owner, linked parent, admin, teacher of the class: yes. Other student, unlinked parent, other-class teacher: no",
    "matrix",
    async () => {
      const p = { path: "answer-sheets/s10/sheet1.pdf" };
      const par2 = await mk("par2", "parent", {
        profile: { parent: { children: ["zzz"] } },
      });
      await denies(read(t10, p), "permission-denied"); // no publication record yet
      await db.doc("answer_sheets/sheet1").set({
        student_id: "s10", class_no: 10, file_path: "s10/sheet1.pdf"
      });
      for (const w of [s10, par, adm, t10]) await serves(read(w, p));
      for (const w of [sOther, par2, t9])
        await denies(read(w, p), "permission-denied");
    },
  );
  await t(
    "Fee QR",
    "Any active signed-in role; not deactivated / revoked / anonymous",
    "matrix",
    async () => {
      const p = { path: "bcc-content/fees/qr1.jpg" };
      for (const w of [s10, t10, adm, par]) await serves(read(w, p));
      await denies(read(sOff, p), "permission-denied");
      await denies(read(sRev, p), "unauthenticated");
      await denies(read(null, p), "unauthenticated");
    },
  );
  await t(
    "Super 15",
    "Active member, permitted teacher, admin: yes. Non-member, paused member, teacher without permission: no",
    "matrix",
    async () => {
      const p = { path: "bcc-content/super15/m1.pdf" };
      await db.doc("super15_members/s10").set({ is_active: true });
      await db.doc("super15_members/sOther").set({ is_active: false });
      const tp = await mk("tp", "teacher", {
        profile: {
          teacher: {
            assignments: [],
            assigned_class_nos: [],
            super15: { read_materials: true },
          },
        },
      });
      for (const w of [s10, tp, adm]) await serves(read(w, p));
      for (const w of [s9, sOther, t10])
        await denies(read(w, p), "permission-denied");
    },
  );
  await t("Alumni preview", "Admin only", "matrix", async () => {
    const p = { path: "alumni-photos/p/a1.jpg" };
    await serves(read(adm, p));
    for (const w of [s10, t10, par])
      await denies(read(w, p), "permission-denied");
  });
  await t(
    "AI Study Hub",
    "Holds links only (no Storage file path): nothing here can be read from Storage",
    "no AI Hub path is readable through the file reader",
    async () => {
      for (const p of [
        "ai-hub/10/x.pdf",
        "notebooklm/10/x.pdf",
        "bcc-content/ai-hub/10/x.pdf",
      ])
        await denies(read(adm, { path: p }), null);
    },
  );

  // ---------- uploads / replace / delete (server side) ----------
  await t(
    "Upload",
    "Teacher cannot publish into a class they are not assigned to, even with a stale token class list",
    "permission-denied",
    async () => {
      await db.doc("subjects/sub9").set({ class_no: 9, name: "Maths" });
      await denies(
        C.saveContent({
          auth: {
            uid: "t10",
            token: { role: "teacher", bsid: "b-t10", classes: [9, 10] },
          },
          data: {
            type: "notes",
            class_no: 9,
            subject_id: "sub9",
            title: "x",
            source: "upload",
            file_path: "notes/9/n9.pdf",
          },
        }),
        "permission-denied",
      );
    },
  );
  await t(
    "Replace / delete",
    "Only an active admin may replace or delete content; teachers and students are refused",
    "permission-denied",
    async () => {
      for (const w of [t10, s10]) {
        await denies(
          C.updateContent({
            auth: { uid: w.uid, token: { role: w.role, bsid: "b-" + w.uid } },
            data: { type: "notes", id: "r-n10.pdf", title: "t" },
          }),
          "permission-denied",
        );
        await denies(
          C.deleteContent({
            auth: { uid: w.uid, token: { role: w.role, bsid: "b-" + w.uid } },
            data: { type: "notes", id: "r-n10.pdf" },
          }),
          "permission-denied",
        );
      }
      await denies(
        C.deleteContent({
          auth: { uid: "admOff", token: { role: "admin", bsid: "b-admOff" } },
          data: { type: "notes", id: "r-n10.pdf" },
        }),
        "permission-denied",
      );
    },
  );

  // ---------- the REAL browser reader (js/core/storage.js) ----------
  const mem = () => {
    const m = new Map();
    return {
      getItem: (k) => (m.has(k) ? m.get(k) : null),
      setItem: (k, v) => m.set(k, String(v)),
      removeItem: (k) => m.delete(k),
    };
  };
  globalThis.localStorage = mem();
  globalThis.sessionStorage = mem();
  let who = s10,
    plan = [],
    calls = 0;
  const apps = new Map();
  globalThis.__fb = {
    initializeApp: (c, n) => {
      const a = { name: n };
      apps.set(n, a);
      return a;
    },
    getApps: () => [...apps.values()],
    deleteApp: async () => {},
    getAuth: (a) => ({ app: a, currentUser: { uid: who.uid } }),
    onAuthStateChanged: () => () => {},
    getFirestore: () => ({}),
    getStorage: () => ({}),
    getFunctions: () => ({}),
    initializeAppCheck: () => {},
    ref: () => ({}),
    httpsCallable: () => async (data) => {
      calls++;
      const p = plan.shift();
      const ce = (code, message, details) =>
        Object.assign(new Error(message), { code, details });
      if (p === "noResponse") throw ce("functions/internal", "internal");
      if (p === "unavailable") throw ce("functions/unavailable", "unavailable");
      try {
        return { data: await read(who, data) };
      } catch (e) {
        throw ce("functions/" + e.code, e.message, e.details);
      }
    },
  };
  const SC = await import(
    pathToFileURL(path.resolve(__dirname, "../../js/core/storage.js")).href
  );
  const quiet = console.error;
  console.error = () => {};
  await t(
    "Browser reader",
    "15 MB file reassembled byte-for-byte as a Blob with the right type",
    "identical",
    async () => {
      calls = 0;
      const b = await SC.readStoredFile("homework/10/big.pdf");
      assert.equal(b.type, "application/pdf");
      assert.ok(Buffer.from(await b.arrayBuffer()).equals(big));
      assert.equal(calls, 4);
    },
  );
  await t(
    "Browser reader",
    "Transient failure on one piece is retried; the file still arrives",
    "identical",
    async () => {
      plan = ["ok", "unavailable", "noResponse"];
      const b = await SC.readStoredFile("homework/10/big.pdf");
      assert.ok(Buffer.from(await b.arrayBuffer()).equals(big));
    },
  );
  await t(
    "Browser reader",
    "Class 9 file as a class 10 student",
    "storage/unauthorized, one call, no retry",
    async () => {
      calls = 0;
      const e = await denies(SC.readStoredFile("notes/9/n9.pdf"));
      assert.equal(e.code, "storage/unauthorized");
      assert.equal(calls, 1);
      assert.ok(e.userMessage);
    },
  );
  await t(
    "Browser reader",
    "Missing file / revoked session map to the codes the viewer understands",
    "object-not-found / unauthenticated",
    async () => {
      who = adm;
      let e = await denies(SC.readStoredFile("notes/10/nothere.pdf"));
      assert.equal(e.code, "storage/object-not-found");
      who = sRev;
      e = await denies(SC.readStoredFile("notes/10/n10.pdf"));
      assert.equal(e.code, "storage/unauthenticated");
      who = s10;
    },
  );
  await t(
    "Browser reader",
    "Persistent failure is bounded and not called an Internet problem unless nothing answered",
    "3 calls then a clear message",
    async () => {
      calls = 0;
      plan = ["unavailable", "unavailable", "unavailable"];
      const e = await denies(SC.readStoredFile("notes/10/n10.pdf"));
      assert.equal(calls, 3);
      assert.equal(e.code, "storage/unknown");
      assert.ok(!/internet/i.test(e.userMessage));
    },
  );
  await t(
    "Browser reader",
    "signed() (fee QR) goes through the reader and returns an object URL or null",
    "works",
    async () => {
      globalThis.URL.createObjectURL = () => "blob:test";
      assert.equal(
        (await SC.signed("qr1.jpg", 3600, "bcc-content".replace("", ""))) ===
          null,
        true,
      );
      /* path is bcc-content/qr1.jpg (not fees/) -> refused -> null */ assert.equal(
        await SC.signed("fees/qr1.jpg"),
        "blob:test",
      );
    },
  );
  console.error = quiet;

  const failed = results.filter((r) => !r.pass).length;
  console.log(
    `\nCONTENT FILE TESTS: ${results.length - failed}/${results.length} passed`,
  );
  fs.writeFileSync(
    path.join(__dirname, "content-files-results.json"),
    JSON.stringify(results, null, 1),
  );
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error("HARNESS ERROR", e);
  process.exit(2);
});
