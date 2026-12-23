"use strict";
// Public quizzes: quizzes whose audience is 'public' (chosen when the quiz is created) are taken from the public Study Notes page without a login.
//   listPublicQuizzes()                         -> cards: class, subject, title, time, number of questions
//   startPublicQuiz({quiz_id})                  -> the questions WITHOUT correct answers
//   submitPublicQuiz({quiz_id, answers})        -> the score and the answers with explanations (graded here, never in the browser)
// Nothing is stored per attempt (no account, no leaderboard), so an unlimited number of visitors costs no writes.
// The countdown runs in the visitor's browser. That is acceptable here because the answers are shown after submitting anyway and no marks are recorded.
// Quizzes for enrolled students (audience 'bcc') are never returned by these functions.
const { onCall } = require("./safe-call");
const { db, HttpsError, callOpts, throttle, bad } = require("./common");
const { _loadPack, _loadQuiz } = require("./quizzes");

const r2 = (x) => Math.round(x * 100) / 100;
let listCache = { at: 0, value: null };
const ipOf = (request) =>
  String(
    (request.rawRequest &&
      (request.rawRequest.ip ||
        request.rawRequest.headers?.["x-forwarded-for"])) ||
      "unknown",
  )
    .split(",")[0]
    .trim();
const open = (q, now) =>
  q.audience === "public" &&
  q.is_active === true &&
  !(q.end_at && Date.parse(q.end_at) < now);

async function publicQuiz(id) {
  const q = await _loadQuiz(id);
  if (q.audience !== "public" || q.is_active !== true)
    throw new HttpsError("not-found", "This quiz is not available.");
  const now = Date.now();
  if (q.start_at && Date.parse(q.start_at) > now)
    throw new HttpsError(
      "failed-precondition",
      "This quiz has not started yet.",
    );
  if (q.end_at && Date.parse(q.end_at) < now)
    throw new HttpsError("failed-precondition", "This quiz has ended.");
  return q;
}

exports.listPublicQuizzes = onCall(
  { ...callOpts, memory: "256MiB" },
  async (request) => {
    throttle(ipOf(request), "pquiz-list", 40, 60000);
    if (listCache.value && Date.now() - listCache.at < 30000)
      return listCache.value;
    const snap = await db
      .collection("quizzes")
      .where("audience", "==", "public")
      .where("is_active", "==", true)
      .get();
    const now = Date.now();
    const quizzes = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .filter((q) => open(q, now) && (q.question_count || 0) > 0)
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
      .slice(0, 60)
      .map((q) => ({
        id: q.id,
        class_no: q.class_no,
        subject_name: q.subject_name || null,
        title: q.title,
        quiz_type: q.quiz_type,
        duration_minutes: q.duration_minutes,
        question_count: q.question_count || 0,
        language_mode: q.language_mode,
        starts_at:
          q.start_at && Date.parse(q.start_at) > now ? q.start_at : null,
        end_at: q.end_at || null,
      }));
    listCache = { at: Date.now(), value: { quizzes } };
    return listCache.value;
  },
);

// One submission for each attempt ID.
function attemptRef(quizId, attemptId) {
  if (typeof attemptId !== "string" || !/^[0-9a-f-]{36}$/.test(attemptId))
    throw bad("Please refresh the page and try again.");
  return db.doc(`quizzes/${quizId}/public_attempts/${attemptId}`);
}

exports.startPublicQuiz = onCall(
  { ...callOpts, memory: "256MiB" },
  async (request) => {
    throttle(ipOf(request), "pquiz-start", 30, 60000);
    const q = await publicQuiz(request.data && request.data.quiz_id);
    if ((await attemptRef(q.id, request.data.attempt_id).get()).exists)
      throw new HttpsError("already-exists", "Quiz already attempted.");
    const pack = await _loadPack(q.id);
    const questions = pack.full.map(
      ({ correct_option, explanation, ...x }) => ({ quiz_id: q.id, ...x }),
    );
    if (!questions.length)
      throw new HttpsError(
        "failed-precondition",
        "This quiz has no questions yet.",
      );
    const end = q.end_at ? Date.parse(q.end_at) : Infinity;
    const minutes = Math.min(
      q.duration_minutes,
      Math.max(1, Math.floor((end - Date.now()) / 60000)),
    );
    return {
      ok: true,
      quiz: {
        id: q.id,
        title: q.title,
        class_no: q.class_no,
        subject_name: q.subject_name || null,
        language_mode: q.language_mode,
        correct_marks: q.correct_marks,
        wrong_marks: q.wrong_marks,
        duration_minutes: minutes,
      },
      questions,
    };
  },
);

exports.submitPublicQuiz = onCall(
  { ...callOpts, memory: "256MiB" },
  async (request) => {
    throttle(ipOf(request), "pquiz-submit", 30, 60000);
    const q = await _loadQuiz(request.data && request.data.quiz_id);
    if (q.audience !== "public")
      throw new HttpsError("not-found", "This quiz is not available.");
    const given = request.data.answers;
    if (
      !given ||
      typeof given !== "object" ||
      Array.isArray(given) ||
      Object.keys(given).length > 200
    )
      throw bad("Your answers could not be read.");
    const pack = await _loadPack(q.id);
    const cm = Number.isFinite(Number(q.correct_marks))
      ? Number(q.correct_marks)
      : 1;
    const wm = Number.isFinite(Number(q.wrong_marks))
      ? Number(q.wrong_marks)
      : 0;
    let correct = 0,
      wrong = 0,
      unattempted = 0;
    const questions = pack.full.map((x) => {
      const choice =
        typeof given[x.id] === "string" ? given[x.id].toUpperCase() : "";
      const picked =
        ["A", "B", "C", "D"].includes(choice) &&
        x["option_" + choice.toLowerCase()]
          ? choice
          : null;
      const status = !picked
        ? "unattempted"
        : picked === x.correct_option
          ? "correct"
          : "wrong";
      if (status === "correct") correct++;
      else if (status === "wrong") wrong++;
      else unattempted++;
      return { ...x, selected_option: picked, status };
    });
    try {
      await attemptRef(q.id, request.data.attempt_id).create({
        submitted_at: new Date().toISOString(),
      });
    } catch (error) {
      if (error.code === 6)
        throw new HttpsError("already-exists", "Quiz already attempted.");
      throw error;
    }
    return {
      ok: true,
      result: {
        quiz_id: q.id,
        title: q.title,
        score: r2(correct * cm - wrong * wm),
        total_marks: r2(cm * questions.length),
        correct_count: correct,
        wrong_count: wrong,
        unattempted_count: unattempted,
      },
      questions,
    };
  },
);
