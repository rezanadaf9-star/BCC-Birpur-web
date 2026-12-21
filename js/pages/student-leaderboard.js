import { mountShell } from "../shared/shell.js";
import {
  rows as queryRows,
  one,
  col,
  query,
  where,
  orderBy,
} from "../core/db.js";
import {
  $,
  $$,
  esc,
  empty,
  skeleton,
  initials,
  whenNearViewport,
} from "../shared/ui.js";
import { podium } from "../shared/podium.js";
import { lineChart } from "../shared/perf-chart.js";

const { me, content } = await mountShell({
  role: "student",
  active: "leaderboard.html",
  title: "Quiz Leaderboard",
  subtitle: "Learning Center",
});

const params = new URLSearchParams(location.search);
let mode = params.get("quiz") ? "quiz" : "cum";

const quizzes = (
  await queryRows(
    query(
      col("quizzes"),
      where("class_no", "==", me.student.class_no),
      where("is_active", "==", true),
      orderBy("created_at", "desc"),
    ),
  )
)?.filter((q) => q.audience !== "public");
let selectedQuiz = params.get("quiz") || quizzes?.[0]?.id;

const round = (value) => Math.round(Number(value) * 100) / 100;

content.innerHTML = `
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <button class="btn sm" data-m="quiz">Latest quiz</button>
        <button class="btn sm ghost" data-m="cum">Cumulative</button>
        <select class="input" id="qs" style="width:auto;min-height:38px">
            ${(quizzes || []).map((q) => `<option value="${q.id}" ${q.id === selectedQuiz ? "selected" : ""}>${esc(q.title)}</option>`).join("")}
        </select>
    </div>
    <div class="split">
        <section class="card" id="v">${skeleton(4)}</section>
        <section class="card" id="perf" style="min-height:12rem"><div class="card-head"><h3>Quiz performance</h3></div></section>
    </div>`;

const quizBoards = new Map();
function quizBoard(id) {
  if (!quizBoards.has(id))
    quizBoards.set(
      id,
      one("quiz_boards", id).catch((error) => {
        quizBoards.delete(id);
        throw error;
      }),
    );
  return quizBoards.get(id);
}
let currentRank;
let performanceVisible = false;
let pointRequest;
let boardRequest = 0;

/** The student's own percentage in each of the last eight quizzes, oldest first. */
async function loadPerformance() {
  const recent = (quizzes || []).slice(0, 8).reverse();
  const boards = await Promise.all(
    recent.map((quiz) => quizBoard(quiz.id).catch(() => null)),
  );
  const points = [];
  boards.forEach((board, index) => {
    const row = board?.rows?.find((r) => r.student_id === me.id);
    if (row)
      points.push({
        label: recent[index].title,
        pct: row.total_marks ? (row.score * 100) / row.total_marks : 0,
      });
  });
  return points;
}

async function drawPerformance() {
  if (!performanceVisible) return;
  pointRequest ||= loadPerformance();
  const points = await pointRequest;
  const average = points.length
    ? points.reduce((sum, p) => sum + p.pct, 0) / points.length
    : 0;
  $("#perf").innerHTML = `
        <div class="perf-head">
            <span class="avatar">${esc(initials(me.full_name))}</span>
            <div><b>${esc(me.full_name)}</b><small>Class ${me.student.class_no}</small></div>
        </div>
        <div class="perf-stats">
            <div><b>${currentRank ? "#" + currentRank : "–"}</b><small>Rank</small></div>
            <div><b>${points.length ? Math.round(average) + "%" : "–"}</b><small>Average</small></div>
            <div><b>${points.length}</b><small>Quizzes</small></div>
        </div>
        <div class="card-head"><h3>Quiz performance</h3></div>
        ${points.length ? lineChart(points) : empty("fa-chart-line", "Take a quiz to see your trend.")}`;
}

whenNearViewport($("#perf"), () => {
  performanceVisible = true;
  drawPerformance();
});

async function draw() {
  const request = ++boardRequest;
  $$("[data-m]").forEach((button) =>
    button.classList.toggle("ghost", button.dataset.m !== mode),
  );
  $("#qs").classList.toggle("hidden", mode !== "quiz");

  let rowsData = [];
  let error = null;
  try {
    const board =
      mode === "quiz"
        ? selectedQuiz
          ? await quizBoard(selectedQuiz)
          : null
        : await one("class_boards", String(me.student.class_no));
    rowsData = board?.rows || [];
  } catch (e) {
    error = e;
  }

  if (request !== boardRequest) return;
  const list = rowsData.map((x) => ({
    id: x.student_id,
    name: x.full_name,
    rank: Number(x.rank),
    score:
      mode === "quiz"
        ? `${round(x.score)} / ${round(x.total_marks)}`
        : `${round(x.total_score)} / ${round(x.total_marks)}`,
    pct:
      mode === "quiz"
        ? x.total_marks
          ? (x.score * 100) / x.total_marks
          : 0
        : x.percentage,
    me: x.student_id === me.id,
  }));

  const mine = list.find((x) => x.me);
  currentRank = mine?.rank;
  drawPerformance();

  if (error || !list.length) {
    $("#v").innerHTML = empty(
      "fa-trophy",
      "No results yet for this selection.",
    );
    return;
  }

  const top = list.slice(0, 10);
  const showMineBelow = mine && !top.includes(mine);
  const tableRows = [...top, ...(showMineBelow ? [mine] : [])]
    .map(
      (x) => `
        ${x === mine && showMineBelow ? '<tr><td colspan="4" style="text-align:center;color:var(--muted)">⋮</td></tr>' : ""}
        <tr style="${x.me ? "background:var(--yellow-wash);font-weight:600" : ""}">
            <td>#${x.rank}</td>
            <td>${esc(x.name)} ${x.me ? '<span class="tag y">YOU</span>' : ""}</td>
            <td>${x.score}</td>
            <td>${round(x.pct)}%</td>
        </tr>`,
    )
    .join("");

  $("#v").innerHTML = `
        ${podium(list.slice(0, 3))}
        <div class="table-wrap">
            <table class="t"><thead><tr><th>Rank</th><th>Student</th><th>Score</th><th>%</th></tr></thead>
            <tbody>${tableRows}</tbody></table>
        </div>`;
}

$$("[data-m]").forEach(
  (button) =>
    (button.onclick = () => {
      mode = button.dataset.m;
      draw();
    }),
);
$("#qs").onchange = (event) => {
  selectedQuiz = event.target.value;
  draw();
};
draw();
