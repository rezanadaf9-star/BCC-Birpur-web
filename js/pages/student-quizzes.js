import { mountShell } from "../shared/shell.js";
import {
  rows as qrows,
  col,
  query,
  where,
  orderBy,
  collectionGroup,
  getDocs,
  db,
} from "../core/db.js";
import { $, esc, empty, skeleton, fmtIST } from "../shared/ui.js";
const { me, content } = await mountShell({
  role: "student",
  active: "quizzes.html",
  title: "Quizzes",
  subtitle: "Learning Center",
});
content.innerHTML = `<section class="card" id="v">${skeleton(4)}</section>`;
const [qzAll, at] = await Promise.all([
  qrows(
    query(
      col("quizzes"),
      where("class_no", "==", me.student.class_no),
      where("is_active", "==", true),
      orderBy("created_at", "desc"),
    ),
  ),
  getDocs(
    query(collectionGroup(db, "attempts"), where("student_id", "==", me.id)),
  ).then((r) =>
    r.docs.map((d) => ({ id: d.ref.parent.parent.id, ...d.data() })),
  ),
]);
const qz = (qzAll || []).filter((q) => q.audience !== "public"); // public quizzes live on the public Study Notes page
const now = Date.now(),
  done = Object.fromEntries((at || []).map((a) => [a.quiz_id, a]));
const st = (q) =>
  done[q.id]
    ? "done"
    : q.start_at && new Date(q.start_at) > now
      ? "soon"
      : q.end_at && new Date(q.end_at) < now
        ? "ended"
        : "open";
const TYPE_ICON = {
  weekly: "fa-calendar-week",
  monthly: "fa-calendar-days",
  chapter: "fa-book",
  chapterwise: "fa-book",
};
const typeKey = (quiz) =>
  String(quiz.quiz_type || "quiz")
    .toLowerCase()
    .replace(/[^a-z]/g, "");
const typeLabel = (quiz) =>
  String(quiz.quiz_type || "Quiz")
    .replace(/[_-]/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
const statusLabel = {
  open: "Available",
  done: "Attempted",
  soon: "Upcoming",
  ended: "Ended",
};

const quizzes = qz || [];
const openNow = quizzes.find((q) => st(q) === "open");
const latestAttempt = (at || [])
  .slice()
  .sort((a, b) =>
    String(b.submitted_at || "").localeCompare(String(a.submitted_at || "")),
  )[0];
const CATS = [
  ["daily", "Daily", "fa-sun"],
  ["weekly", "Weekly", "fa-calendar-week"],
  ["monthly", "Monthly", "fa-calendar-days"],
];
const known = new Set(CATS.map((c) => c[0]));
if (quizzes.some((q) => !known.has(typeKey(q))))
  CATS.push(["other", "Other", "fa-book"]); // chapter-wise etc. stay reachable
const catOf = (q) => (known.has(typeKey(q)) ? typeKey(q) : "other");
const wanted = new URLSearchParams(location.search).get("type");
let selectedType = CATS.some((c) => c[0] === String(wanted).toLowerCase())
  ? String(wanted).toLowerCase()
  : (CATS.find((c) =>
      quizzes.some((x) => catOf(x) === c[0] && st(x) === "open"),
    ) ||
      CATS.find((c) => quizzes.some((x) => catOf(x) === c[0])) ||
      CATS[1])[0];

const quizCard = (q) => {
  const state = st(q),
    attempt = done[q.id];
  return `<div class="card quiz-item"><div class="quiz-item-top"><span class="tag">${esc(typeLabel(q))}</span><span class="tag ${state === "open" ? "g" : state === "done" ? "y" : "o"}">${statusLabel[state]}</span></div>
    <h4>${esc(q.title)}</h4>
    <small>${esc(q.subject_name || "All subjects")} · ${q.duration_minutes} min${q.start_at && state === "soon" ? " · starts " + fmtIST(q.start_at) : ""}</small>
    ${
      attempt
        ? `<b class="quiz-score">${attempt.score} / ${attempt.total_marks}</b><div class="quiz-actions"><a class="btn sm" href="quiz.html?attempt=${attempt.quiz_id}">View result</a><a class="btn ghost sm" href="leaderboard.html?quiz=${q.id}">Leaderboard</a></div>`
        : state === "open"
          ? `<div class="quiz-actions"><a class="btn y sm quiz-go" href="quiz.html?id=${q.id}">Start quiz</a></div>`
          : ""
    }</div>`;
};

const left = (q) => {
  const ms = new Date(q.end_at) - Date.now();
  if (!q.end_at || !(ms > 0)) return "";
  const h = Math.floor(ms / 3600000),
    m = Math.floor((ms % 3600000) / 60000);
  return h >= 48
    ? `Ends ${fmtIST(q.end_at)}`
    : `${h ? h + " h " : ""}${m} min left`;
};
const activeBlock = openNow
  ? `<section class="card quiz-active"><span class="tag g"><i class="fa-solid fa-circle"></i> Active now</span>
        <div class="quiz-active-main"><h3>${esc(openNow.title)}</h3><p>Class ${esc(openNow.class_no)} · ${esc(openNow.subject_name || "All subjects")} · ${openNow.duration_minutes} min${left(openNow) ? " · " + esc(left(openNow)) : ""}</p></div>
        <a class="btn y quiz-go" href="quiz.html?id=${openNow.id}">Attempt Now</a></section>`
  : `<section class="card quiz-idle"><span class="quiz-status-icon"><i class="fa-solid fa-bolt"></i></span>
        <div><h3>No active quiz</h3><p>Your next quiz will appear here when it opens.</p></div></section>`;
const list = quizzes.filter((q) => catOf(q) === selectedType);
const upcoming = list.filter((q) => st(q) === "soon").length;
$("#v").outerHTML = `${activeBlock}
  ${
    latestAttempt
      ? `<section class="card"><div class="card-head"><h3>Your record</h3><a class="btn ghost sm" href="leaderboard.html">Leaderboard</a></div>
    <div class="record-row"><b>${esc((quizzes.find((q) => q.id === latestAttempt.quiz_id) || {}).title || "Latest quiz")}</b><span class="tag y">${latestAttempt.score} / ${latestAttempt.total_marks}</span><a class="btn sm" href="quiz.html?attempt=${latestAttempt.quiz_id}">View result</a></div></section>`
      : ""
  }
  <div class="quiz-cats" role="tablist">${CATS.map(([k, label, icon]) => `<a class="quiz-cat${k === selectedType ? " on" : ""}" role="tab" aria-selected="${k === selectedType}" href="quizzes.html?type=${k}"><i class="fa-solid ${icon}"></i><b>${label}</b><small>${quizzes.filter((q) => catOf(q) === k).length}</small></a>`).join("")}</div>
  ${list.length ? `<div class="grid grid-cols-2">${list.map(quizCard).join("")}</div>` : `<section class="card">${empty("fa-list-check", `No ${esc((CATS.find((c) => c[0] === selectedType) || [])[1] || "").toLowerCase()} quizzes right now.`)}</section>`}`;
