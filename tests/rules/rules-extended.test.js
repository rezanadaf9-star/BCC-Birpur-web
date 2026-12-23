// Extended Firestore/Storage security-rule tests for the audit fixes and the later collections.
// Run: npm run test:rules
const {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} = require("@firebase/rules-unit-testing");
const {
  doc,
  getDoc,
  getDocFromServer,
  setDoc,
  updateDoc,
  getDocs,
  collection,
  query,
  where,
} = require("firebase/firestore");
const { ref, getBytes, uploadBytes } = require("firebase/storage");
const fs = require("fs");
describe("Existing extended rules", () => {
  let env;
  const S10 = { role: "student", classNo: 10, bsid: "s" },
    S12 = { role: "student", classNo: 12, bsid: "s" },
    T10 = { role: "teacher", classes: [10], bsid: "s" },
    ADM = { role: "admin", bsid: "s" },
    PAR = { role: "parent", children: ["kid"], bsid: "s" };
  const NOSESS = { role: "student", classNo: 10 }; // a token that has no registered device session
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
  });
  after(async () => env.cleanup());
  beforeEach(async () => {
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      await setDoc(doc(db, "classes/10"), {
        class_no: 10,
        features: {
          quizzes: true,
          fees: true,
          alumni: true,
          notes: true,
          announcements: true,
          group_discussion: true,
          answer_sheets: true,
        },
      });
      for (const uid of ["s10", "s12", "active1", "paused1"])
        await setDoc(doc(db, `users/${uid}`), {
          role: "student",
          is_active: true,
          storage_session_ids: ["s"],
        });
      for (const [uid, role] of [
        ["t", "teacher"],
        ["adm", "admin"],
        ["par", "parent"],
      ])
        await setDoc(doc(db, `users/${uid}`), {
          role,
          is_active: true,
          storage_session_ids: ["s"],
          ...(role === "teacher"
            ? {
                teacher: {
                  super15: { publish: true },
                  assignments: [{ class_no: 10 }],
                  assigned_class_nos: [10],
                },
              }
            : {}),
        });
      await setDoc(doc(db, "users/s10/sessions/s"), { revoked_at: null });
      await setDoc(doc(db, "users/kid/sessions/s"), { revoked_at: null });
      await setDoc(doc(db, "users/par/sessions/s"), { revoked_at: null });
      await setDoc(doc(db, "users/adm/sessions/s"), { revoked_at: null });
      for (const uid of ["t", "active1", "paused1", "s12"])
        await setDoc(doc(db, `users/${uid}/sessions/s`), { revoked_at: null });
      await setDoc(doc(db, "super15_members/active1"), { is_active: true });
      await setDoc(doc(db, "super15_members/paused1"), { is_active: false });
      await setDoc(doc(db, "super15_materials/m1"), {
        kind: "material",
        title: "x",
      });
      await setDoc(doc(db, "discussion_messages/d1"), {
        scope: "super15",
        body: "hi",
      });
      await setDoc(doc(db, "discussion_messages/d2"), {
        scope: "class",
        class_no: 10,
        body: "hi",
      });
      await setDoc(doc(db, "discussion_messages/d3"), {
        scope: "class",
        class_no: 12,
        body: "hi",
      });
      await setDoc(doc(db, "fee_invoices/i1"), {
        student_id: "s10",
        amount: 100,
      });
      await setDoc(doc(db, "fee_invoices/i2"), {
        student_id: "other",
        amount: 100,
      });
      await setDoc(doc(db, "fee_invoices/i3"), {
        student_id: "kid",
        amount: 100,
      });
      await setDoc(doc(db, "exams/e1"), { class_no: 10 });
      await setDoc(doc(db, "exams/e1/marks/s10"), {
        class_no: 10,
        marks: { a: 1 },
      });
      await setDoc(doc(db, "gradesheets/x_s10"), {
        student: { id: "s10", class_no: 10 },
      });
      await setDoc(doc(db, "gradesheets/x_other"), {
        student: { id: "other", class_no: 10 },
      });
      await setDoc(doc(db, "quizzes/q1"), { class_no: 10, is_active: true });
      await setDoc(doc(db, "quizzes/q1/questions/a"), { correct_option: "A" });
      await setDoc(doc(db, "quizzes/q1/attempts/s10"), {
        student_id: "s10",
        class_no: 10,
        score: 5,
      });
      await setDoc(doc(db, "quizzes/q1/attempts/other"), {
        student_id: "other",
        class_no: 10,
        score: 9,
      });
      await setDoc(doc(db, "quiz_packs/q1"), { full: [] });
      await setDoc(doc(db, "quiz_sessions/q1_s10"), {});
      await setDoc(doc(db, "meeting_rooms/m1"), { room: "secret" });
      await setDoc(doc(db, "meetings/m1"), { kind: "ptm", audience: "all" });
      await setDoc(doc(db, "notifications/n_user"), { audience: ["user_s10"] });
      await setDoc(doc(db, "notifications/n_all"), { audience: ["all"] });
      await setDoc(doc(db, "alumni/a1"), { is_published: true });
      await setDoc(doc(db, "alumni/a2"), { is_published: false });
      await setDoc(doc(db, "answer_sheets/as1"), {
        student_id: "s10",
        class_no: 10,
      });
      await setDoc(doc(db, "answer_sheets/as2"), {
        student_id: "other",
        class_no: 10,
      });
    });
  });
  const as = (uid, c) => env.authenticatedContext(uid, c).firestore();
  describe("Super 15 needs ACTIVE membership", () => {
    it("active member reads materials", () =>
      assertSucceeds(
        getDoc(doc(as("active1", { ...S10 }), "super15_materials/m1")),
      ));
    it("paused member (document exists, is_active false) cannot", () =>
      assertFails(
        getDoc(doc(as("paused1", { ...S10 }), "super15_materials/m1")),
      ));
    it("non-member cannot", () =>
      assertFails(getDoc(doc(as("s10", S10), "super15_materials/m1"))));
    it("paused member cannot read the Super 15 chat", () =>
      assertFails(
        getDocs(
          query(
            collection(as("paused1", S10), "discussion_messages"),
            where("scope", "==", "super15"),
          ),
        ),
      ));
    it("active member reads the Super 15 chat", () =>
      assertSucceeds(
        getDocs(
          query(
            collection(as("active1", S10), "discussion_messages"),
            where("scope", "==", "super15"),
          ),
        ),
      ));
    it("admin can pause a member but not change anything else", async () => {
      await assertSucceeds(
        updateDoc(doc(as("adm", ADM), "super15_members/active1"), {
          is_active: false,
        }),
      );
      await assertFails(
        updateDoc(doc(as("adm", ADM), "super15_members/active1"), {
          name: "x",
        }),
      );
    });
    it("a student cannot make themselves a member", () =>
      assertFails(
        setDoc(doc(as("s10", S10), "super15_members/s10"), { is_active: true }),
      ));
  });
  describe("fees, marks, results, quizzes: own data only", () => {
    it("private profile access needs an active session", async () => {
      await assertSucceeds(getDoc(doc(as("s10", S10), "users/s10")));
      await assertFails(getDoc(doc(as("s10", NOSESS), "users/s10")));
    });
    it("teacher can read enrollments only for assigned classes", async () => {
      await env.withSecurityRulesDisabled(async (c) => {
        await setDoc(doc(c.firestore(), "users/s10/enrollments/current"), {
          class_no: 10,
        });
        await setDoc(doc(c.firestore(), "users/s12/enrollments/current"), {
          class_no: 12,
        });
      });
      await assertSucceeds(
        getDoc(doc(as("t", T10), "users/s10/enrollments/current")),
      );
      await assertFails(
        getDoc(doc(as("t", T10), "users/s12/enrollments/current")),
      );
    });
    it("student reads own invoice, not another student's", async () => {
      await assertSucceeds(getDoc(doc(as("s10", S10), "fee_invoices/i1")));
      await assertFails(getDoc(doc(as("s10", S10), "fee_invoices/i2")));
    });
    it("a revoked device loses access to its owner’s invoice", async () => {
      const invoice = "fee_invoices/i1";
      await assertSucceeds(getDocFromServer(doc(as("s10", S10), invoice)));
      await env.withSecurityRulesDisabled((context) =>
        updateDoc(doc(context.firestore(), "users/s10/sessions/s"), {
          revoked_at: "2026-01-15T00:00:00Z",
        }),
      );
      await assertFails(getDocFromServer(doc(as("s10", S10), invoice)));
    });
    it("a token without any session cannot read fees", () =>
      assertFails(getDoc(doc(as("s10", NOSESS), "fee_invoices/i1"))));
    it("parent reads only the linked child", async () => {
      await assertSucceeds(getDoc(doc(as("par", PAR), "fee_invoices/i3")));
      await assertFails(getDoc(doc(as("par", PAR), "fee_invoices/i1")));
    });
    it("no one writes an invoice from the browser", () =>
      assertFails(
        updateDoc(doc(as("adm", ADM), "fee_invoices/i1"), { amount: 0 }),
      ));
    it("student cannot read raw marks; teacher of the class can", async () => {
      await assertFails(getDoc(doc(as("s10", S10), "exams/e1/marks/s10")));
      await assertSucceeds(getDoc(doc(as("t", T10), "exams/e1/marks/s10")));
    });
    it("student reads own report card only", async () => {
      await assertSucceeds(getDoc(doc(as("s10", S10), "gradesheets/x_s10")));
      await assertFails(getDoc(doc(as("s10", S10), "gradesheets/x_other")));
    });
    it("student cannot read quiz answers, packs or sessions", async () => {
      await assertFails(getDoc(doc(as("s10", S10), "quizzes/q1/questions/a")));
      await assertFails(getDoc(doc(as("s10", S10), "quiz_packs/q1")));
      await assertFails(getDoc(doc(as("s10", S10), "quiz_sessions/q1_s10")));
    });
    it("student reads own attempt but not a classmate's", async () => {
      await assertSucceeds(
        getDoc(doc(as("s10", S10), "quizzes/q1/attempts/s10")),
      );
      await assertFails(
        getDoc(doc(as("s10", S10), "quizzes/q1/attempts/other")),
      );
    });
    it("class 12 student cannot read the class 10 quiz", () =>
      assertFails(getDoc(doc(as("s12", S12), "quizzes/q1"))));
    it("student cannot write an attempt (cannot set own score)", () =>
      assertFails(
        setDoc(doc(as("s10", S10), "quizzes/q1/attempts/s10"), {
          student_id: "s10",
          score: 999,
        }),
      ));
  });
  describe("other collections", () => {
    it("meeting room names are never readable", () =>
      assertFails(getDoc(doc(as("adm", ADM), "meeting_rooms/m1"))));
    it("students cannot list meetings", () =>
      assertFails(getDoc(doc(as("s10", S10), "meetings/m1"))));
    it("a personal notification is private; teachers cannot read it, the owner can", async () => {
      await assertSucceeds(getDoc(doc(as("s10", S10), "notifications/n_user")));
      await assertFails(getDoc(doc(as("t", T10), "notifications/n_user")));
      await assertSucceeds(getDoc(doc(as("t", T10), "notifications/n_all")));
    });
    it("students see published alumni only", async () => {
      await assertSucceeds(getDoc(doc(as("s10", S10), "alumni/a1")));
      await assertFails(getDoc(doc(as("s10", S10), "alumni/a2")));
    });
    it("answer sheets: own only", async () => {
      await assertSucceeds(getDoc(doc(as("s10", S10), "answer_sheets/as1")));
      await assertFails(getDoc(doc(as("s10", S10), "answer_sheets/as2")));
    });
    it("class chat: own class only", async () => {
      await assertSucceeds(
        getDocs(
          query(
            collection(as("s10", S10), "discussion_messages"),
            where("scope", "==", "class"),
            where("class_no", "==", 10),
          ),
        ),
      );
      await assertFails(
        getDocs(
          query(
            collection(as("s10", S10), "discussion_messages"),
            where("scope", "==", "class"),
            where("class_no", "==", 12),
          ),
        ),
      );
    });
  });
  describe("storage", () => {
    const st = (uid, c) => env.authenticatedContext(uid, c).storage();
    // uploads now check the teacher's CURRENT assignments in the account document, not the login token
    before(() =>
      env.withSecurityRulesDisabled((c) =>
        setDoc(doc(c.firestore(), "users/t"), {
          role: "teacher",
          is_active: true,
          storage_session_ids: ["s"],
          teacher: {
            super15: { publish: true },
            assignments: [{ class_no: 10 }],
            assigned_class_nos: [10],
          },
        }),
      ),
    );
    it("a student cannot read another class's notes file", async () => {
      await env.withSecurityRulesDisabled(async (c) =>
        uploadBytes(
          ref(c.storage(), "bcc-content/notes/10/a.pdf"),
          new Uint8Array([1]),
          { contentType: "application/pdf" },
        ),
      );
      await assertFails(
        getBytes(ref(st("s10", S10), "bcc-content/notes/10/a.pdf")),
      );
      await assertFails(
        getBytes(ref(st("s12", S12), "bcc-content/notes/10/a.pdf")),
      );
    });
    it("private Storage denies an authenticated client without a device session", async () => {
      await env.withSecurityRulesDisabled((c) =>
        uploadBytes(
          ref(c.storage(), "bcc-content/notes/10/session.pdf"),
          new Uint8Array([1]),
          { contentType: "application/pdf" },
        ),
      );
      await assertFails(
        getBytes(ref(st("s10", S10), "bcc-content/notes/10/session.pdf")),
      );
      await assertFails(
        getBytes(ref(st("s10", NOSESS), "bcc-content/notes/10/session.pdf")),
      );
    });
    it("allows class staff to upload Word originals and restricts preview access to the assigned class", async () => {
      const original = "bcc-content/notes/10/demo-word.docx";
      const preview = original + ".json";
      const fixture = new Uint8Array([1]);
      const contentType =
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
      await assertSucceeds(
        uploadBytes(ref(st("t", T10), original), fixture, { contentType }),
      );
      await assertFails(
        uploadBytes(
          ref(st("s10", S10), original.replace("demo-word", "student-word")),
          fixture,
          { contentType },
        ),
      );
      await assertFails(
        uploadBytes(ref(st("t", T10), preview), fixture, {
          contentType: "application/pdf",
        }),
      );
      await env.withSecurityRulesDisabled((c) =>
        uploadBytes(ref(c.storage(), preview), fixture, {
          contentType: "application/json",
        }),
      );
      await assertFails(getBytes(ref(st("s10", S10), preview)));
      await assertFails(getBytes(ref(st("s12", S12), preview)));
    });
    it("a student cannot upload notes", () =>
      assertFails(
        uploadBytes(
          ref(st("s10", S10), "bcc-content/notes/10/b.pdf"),
          new Uint8Array([1]),
          { contentType: "application/pdf" },
        ),
      ));
    it("a teacher of the class can upload a PDF; wrong type is refused", async () => {
      await assertSucceeds(
        uploadBytes(
          ref(st("t", T10), "bcc-content/notes/10/c.pdf"),
          new Uint8Array([1]),
          { contentType: "application/pdf" },
        ),
      );
      await assertFails(
        uploadBytes(
          ref(st("t", T10), "bcc-content/notes/10/c.exe"),
          new Uint8Array([1]),
          { contentType: "application/x-msdownload" },
        ),
      );
    });
    it("Super 15 files: paused member refused", async () => {
      await env.withSecurityRulesDisabled(async (c) =>
        uploadBytes(
          ref(c.storage(), "bcc-content/super15/x.pdf"),
          new Uint8Array([1]),
          { contentType: "application/pdf" },
        ),
      );
      await assertFails(
        getBytes(ref(st("paused1", S10), "bcc-content/super15/x.pdf")),
      );
    });
    it("Super 15: teacher can upload PDF and Office formats", async () => {
      const files = [
        ["a.pdf", "application/pdf"],
        [
          "b.docx",
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        ],
        [
          "c.xlsx",
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        ],
        [
          "d.pptx",
          "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        ],
      ];
      for (const [name, type] of files) {
        await assertSucceeds(
          uploadBytes(
            ref(st("t", T10), `bcc-content/super15-uploads/t/${name}`),
            new Uint8Array([1]),
            { contentType: type },
          ),
        );
      }
    });

    it("Super 15: admin can upload and student cannot", async () => {
      await assertSucceeds(
        uploadBytes(
          ref(st("adm", ADM), "bcc-content/super15-uploads/adm/admin.pdf"),
          new Uint8Array([1]),
          { contentType: "application/pdf" },
        ),
      );
      await assertFails(
        uploadBytes(
          ref(st("s10", S10), "bcc-content/super15-uploads/s10/student.pdf"),
          new Uint8Array([1]),
          { contentType: "application/pdf" },
        ),
      );
    });

    it("Super 15: unsupported MIME types are rejected", async () => {
      await assertFails(
        uploadBytes(
          ref(st("t", T10), "bcc-content/super15-uploads/t/bad.exe"),
          new Uint8Array([1]),
          { contentType: "application/x-msdownload" },
        ),
      );
      await assertFails(
        uploadBytes(
          ref(st("t", T10), "bcc-content/super15-uploads/t/bad.zip"),
          new Uint8Array([1]),
          { contentType: "application/zip" },
        ),
      );
    });
    it("a student can upload only their own profile photo", async () => {
      await assertSucceeds(
        uploadBytes(
          ref(st("s10", S10), "student-photos/s10.jpg"),
          new Uint8Array([1]),
          { contentType: "image/jpeg" },
        ),
      );
      await assertFails(
        uploadBytes(
          ref(st("s10", S10), "student-photos/other.jpg"),
          new Uint8Array([1]),
          { contentType: "image/jpeg" },
        ),
      );
    });
  });
});
