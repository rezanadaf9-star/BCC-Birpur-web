"use strict";
// Public quizzes (local, in-memory fake): audience on create, public list/start/submit without login, BCC quizzes never exposed, no answer leaks.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const F = require("./fake-firebase").install();
const Q = require("../../functions/lib/quizzes");
const PQ = require("../../functions/lib/public-quizzes");
const { db } = F;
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
const anon = (data, ip = "1.1.1." + Math.floor(Math.random() * 250)) => ({
  auth: null,
  data,
  rawRequest: { ip, headers: {} },
});
const fails = async (p, code) => {
  try {
    await p;
  } catch (e) {
    if (code && e.code !== code)
      throw new Error(`expected ${code}, got ${e.code}`);
    return e;
  }
  throw new Error("expected failure");
};
const future = (d) => new Date(Date.now() + d * 864e5).toISOString(),
  past = (d) => new Date(Date.now() - d * 864e5).toISOString();
const pack = (id) =>
  db.doc("quiz_packs/" + id).set({
    n: 2,
    updated_at: "x",
    full: [
      {
        id: "q1",
        position: 1,
        question_text: "Q1?",
        option_a: "a1",
        option_b: "b1",
        option_c: "c1",
        option_d: "",
        correct_option: "B",
        explanation: "because b",
      },
      {
        id: "q2",
        position: 2,
        question_text: "Q2?",
        option_a: "a2",
        option_b: "b2",
        option_c: "",
        option_d: "",
        correct_option: "A",
        explanation: "",
      },
    ],
  });
const quiz = (id, o) =>
  db.doc("quizzes/" + id).set({
    class_no: 10,
    subject_name: "Physics",
    title: "T-" + id,
    quiz_type: "Weekly",
    duration_minutes: 20,
    language_mode: "both",
    is_active: true,
    correct_marks: 2,
    wrong_marks: 1,
    question_count: 2,
    created_at: new Date().toISOString(),
    ...o,
  });

(async () => {
  await quiz("pub1", { audience: "public" });
  await pack("pub1");
  await quiz("bcc1", { audience: "bcc" });
  await pack("bcc1");
  await quiz("legacy", {});
  await pack("legacy"); // quizzes made before this feature have no audience: BCC only
  await quiz("off", { audience: "public", is_active: false });
  await pack("off");
  await quiz("ended", { audience: "public", end_at: past(1) });
  await pack("ended");
  await quiz("soon", { audience: "public", start_at: future(2) });
  await pack("soon");
  await quiz("empty", { audience: "public", question_count: 0 });

  await t(
    "List",
    "Only open public quizzes with questions are listed, with card fields and no answers",
    "pub1 + soon (upcoming, flagged)",
    async () => {
      const r = await PQ.listPublicQuizzes(anon({}));
      const ids = r.quizzes.map((q) => q.id).sort();
      assert.deepEqual(ids, ["pub1", "soon"]);
      const c = r.quizzes.find((q) => q.id === "pub1");
      assert.equal(c.class_no, 10);
      assert.equal(c.subject_name, "Physics");
      assert.equal(c.title, "T-pub1");
      assert.equal(c.question_count, 2);
      assert.ok(r.quizzes.find((q) => q.id === "soon").starts_at);
      assert.ok(!JSON.stringify(r).includes("correct_option"));
    },
  );
  await t(
    "Start",
    "Public quiz starts without login; questions carry no correct answer or explanation",
    "questions only",
    async () => {
      const r = await PQ.startPublicQuiz(
        anon({ attempt_id: require("crypto").randomUUID(), quiz_id: "pub1" }),
      );
      assert.equal(r.questions.length, 2);
      assert.ok(!JSON.stringify(r).match(/correct_option|because b/));
      assert.equal(r.quiz.duration_minutes, 20);
    },
  );
  await t(
    "Start",
    "BCC-only, legacy, inactive, ended and not-yet-started quizzes cannot be started publicly",
    "refused",
    async () => {
      for (const id of ["bcc1", "legacy", "off"])
        await fails(
          PQ.startPublicQuiz(
            anon({ attempt_id: require("crypto").randomUUID(), quiz_id: id }),
          ),
          "not-found",
        );
      await fails(
        PQ.startPublicQuiz(
          anon({
            attempt_id: require("crypto").randomUUID(),
            quiz_id: "ended",
          }),
        ),
        "failed-precondition",
      );
      await fails(
        PQ.startPublicQuiz(
          anon({ attempt_id: require("crypto").randomUUID(), quiz_id: "soon" }),
        ),
        "failed-precondition",
      );
      await fails(
        PQ.startPublicQuiz(
          anon({ attempt_id: require("crypto").randomUUID(), quiz_id: "../x" }),
        ),
        "invalid-argument",
      );
    },
  );
  await t(
    "Submit",
    "Grading uses the quiz marks (+2 right, -1 wrong) and reveals answers after submit",
    "score 1 of 4",
    async () => {
      const r = await PQ.submitPublicQuiz(
        anon({
          attempt_id: require("crypto").randomUUID(),
          quiz_id: "pub1",
          answers: { q1: "b", q2: "B" },
        }),
      ); // q1 right (+2), q2 wrong (-1)
      assert.equal(r.result.score, 1);
      assert.equal(r.result.total_marks, 4);
      assert.equal(r.result.correct_count, 1);
      assert.equal(r.result.wrong_count, 1);
      assert.equal(r.questions[0].status, "correct");
      assert.equal(r.questions[1].correct_option, "A");
      assert.equal(r.questions[0].explanation, "because b");
    },
  );
  await t(
    "Submit",
    "Unattempted, invalid options and junk are ignored safely",
    "counted as not attempted",
    async () => {
      const r = await PQ.submitPublicQuiz(
        anon({
          attempt_id: require("crypto").randomUUID(),
          quiz_id: "pub1",
          answers: { q1: "Z", q2: "C", zzz: "A" },
        }),
      );
      assert.equal(r.result.unattempted_count, 2);
      assert.equal(r.result.score, 0);
      await fails(
        PQ.submitPublicQuiz(
          anon({
            attempt_id: require("crypto").randomUUID(),
            quiz_id: "pub1",
            answers: [],
          }),
        ),
        "invalid-argument",
      );
      await fails(
        PQ.submitPublicQuiz(
          anon({
            attempt_id: require("crypto").randomUUID(),
            quiz_id: "bcc1",
            answers: {},
          }),
        ),
        "not-found",
      );
    },
  );
  await t(
    "Rate limit",
    "One address cannot hammer the endpoints",
    "resource-exhausted after 30 per minute",
    async () => {
      let hit;
      for (let i = 0; i < 40 && !hit; i++) {
        try {
          await PQ.startPublicQuiz(
            anon(
              { attempt_id: require("crypto").randomUUID(), quiz_id: "pub1" },
              "9.9.9.9",
            ),
          );
        } catch (e) {
          hit = e;
        }
      }
      assert.equal(hit && hit.code, "resource-exhausted");
    },
  );
  await t(
    "BCC students",
    "A BCC student cannot start a public quiz through the normal route",
    "permission-denied",
    async () => {
      await db
        .doc("users/s1")
        .set({ role: "student", is_active: true, student: { class_no: 10 } });
      await db.doc("users/s1/sessions/b-s1").set({ revoked_at: null });
      await db.doc("classes/10").set({ features: { quizzes: true } });
      await fails(
        Q.startQuiz({
          auth: {
            uid: "s1",
            token: { role: "student", bsid: "b-s1", classNo: 10 },
          },
          data: { quiz_id: "pub1" },
        }),
        "permission-denied",
      );
    },
  );
  await t(
    "Create",
    "createQuiz stores the audience; default is BCC; invalid values refused; public quizzes send no class notification",
    "audience saved",
    async () => {
      await db.doc("users/adm").set({ role: "admin", is_active: true });
      await db.doc("users/adm/sessions/b-adm").set({ revoked_at: null });
      const a = { uid: "adm", token: { role: "admin", bsid: "b-adm" } },
        base = {
          class_no: 10,
          title: "New",
          quiz_type: "Weekly",
          duration_minutes: 10,
          language_mode: "en",
        };
      const p = await Q.createQuiz({
        auth: a,
        data: { ...base, audience: "public" },
      });
      assert.equal(
        (await db.doc("quizzes/" + p.id).get()).get("audience"),
        "public",
      );
      const d = await Q.createQuiz({ auth: a, data: base });
      assert.equal(
        (await db.doc("quizzes/" + d.id).get()).get("audience"),
        "bcc",
      );
      await fails(
        Q.createQuiz({ auth: a, data: { ...base, audience: "everyone" } }),
        "invalid-argument",
      );
      const notes = (await db.collection("notifications").get()).docs.map((x) =>
        x.get("ref_id"),
      );
      assert.ok(!notes.includes(p.id));
      assert.ok(notes.includes(d.id));
    },
  );
  await t("Submit", "Closed and scheduled public quizzes stay unavailable on submission",
    "failed-precondition", async () => {
      for (const quiz_id of ["ended", "soon"])
        await fails(PQ.submitPublicQuiz(anon({ quiz_id, answers: {},
          attempt_id: require("crypto").randomUUID() })), "failed-precondition");
    });
  await t("Submit", "One marker per public attempt", "duplicate denied", async () => {
    const payload = { quiz_id: "pub1", attempt_id: require("crypto").randomUUID(), answers: {} };
    await PQ.submitPublicQuiz(anon(payload));
    await fails(PQ.submitPublicQuiz(anon(payload)), "already-exists");
    await fails(PQ.submitPublicQuiz(anon({ ...payload, attempt_id: "bad" })), "invalid-argument");
  });
  const failed = results.filter((r) => !r.pass).length;
  console.log(
    `\nPUBLIC QUIZ TESTS: ${results.length - failed}/${results.length} passed`,
  );
  fs.writeFileSync(
    path.join(__dirname, "public-quizzes-results.json"),
    JSON.stringify(results, null, 1),
  );
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error("HARNESS ERROR", e);
  process.exit(2);
});
