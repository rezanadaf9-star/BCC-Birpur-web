"use strict";
// Blank = subject not taken; 0 = a real mark. Run:  node tests/local/blank-marks.test.js   (in-memory fake, no network)
const assert = require("assert");
const F = require("./fake-firebase").install();
const E = require("../../functions/lib/exams");
const { db } = F;
const req = (data) => ({
  auth: { uid: "adm", token: { role: "admin", bsid: "b-adm" } },
  data,
});
const subs = ["eng", "hin", "mat", "sci", "sst", "urd"];
(async () => {
  await db.doc("academic_sessions/s1").set({
    label: "2026-27",
    starts_on: "2026-04-01",
    ends_on: "2027-03-31",
    is_current: true,
  });
  await db.doc("classes/10").set({ class_no: 10, is_active: true });
  await db
    .doc("users/adm")
    .set({ role: "admin", full_name: "Admin", is_active: true });
  await db.doc("users/adm/sessions/b-adm").set({ revoked_at: null });
  for (const id of subs)
    await db.doc("subjects/" + id).set({ class_no: 10, name: id });
  const ids = ["one", "zero", "multi", "none"];
  for (const [i, id] of ids.entries()) {
    await db.doc("users/" + id).set({
      role: "student",
      full_name: id,
      is_active: true,
      student: { class_no: 10 },
    });
    await db.doc(`users/${id}/enrollments/s1`).set({
      session_id: "s1",
      class_no: 10,
      status: "active",
      roll_number: String(i + 1),
    });
  }
  const ex = await E.createExam(
    req({
      class_no: 10,
      name: "T",
      subjects: subs.map((s) => ({ subject_id: s, full_marks: 100 })),
    }),
  );
  const row = (student_id, list) => ({
    student_id,
    marks: Object.fromEntries(
      list.map((v, i) => [subs[i], v]).filter(([, v]) => v !== ""),
    ),
  });
  await E.saveExamMarks(
    req({
      exam_id: ex.id,
      rows: [
        row("one", [80, 75, 90, 85, 70]),
        row("zero", [80, 75, 90, 85, 70, 0]),
        row("multi", [80, "", 90]),
        { student_id: "none", marks: { eng: "" }, included_subject_ids: null },
      ],
    }),
  );
  // a row stored as "draft" by the old rule must not block declaring
  await db.doc(`exams/${ex.id}/marks/one`).update({ status: "draft" });
  await E.declareResult(req({ exam_id: ex.id, declared: true }));
  const get = async (id) =>
    (await db.doc("gradesheets/s1_" + id).get()).data().exams[0];
  const check = async (id, fm, om, pct, rank) => {
    const x = await get(id);
    assert.deepEqual([x.fm, x.om, x.pct, x.rank], [fm, om, pct, rank], id);
    console.log("PASS", id, JSON.stringify([fm, om, pct, rank]));
  };
  await check("one", 500, 400, 80, 2);
  await check("zero", 600, 400, 66.67, 3);
  await check("multi", 200, 170, 85, 1);
  await check("none", null, null, null, null);
})().catch((e) => {
  console.error("FAIL", e.message);
  process.exit(1);
});
