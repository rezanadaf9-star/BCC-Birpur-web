import { mountShell } from "../shared/shell.js";
import { photo } from "../core/storage.js";
import {
  rows as qrows,
  col,
  query,
  where,
  orderBy,
  limit,
} from "../core/db.js";
import { fn } from "../shared/api.js";
import { swr } from "../core/cache.js";
import {
  $,
  $$,
  esc,
  empty,
  retry,
  toast,
  fmtIST,
  whenNearViewport,
} from "../shared/ui.js";
import { ROOT } from "../core/auth.js";
let attendanceSummary = null; // attendance summary promise (loaded once for the dashboard card)

const QUOTES = [
  [
    "You don’t have to be great to start, but you have to start to be great.",
    "Your hard work today will lead to a better tomorrow.",
  ],
  [
    "Small steps every day add up to big results.",
    "Open one chapter today. That is enough to begin.",
  ],
  [
    "Mistakes are proof that you are trying.",
    "Check your wrong answers and learn from each one.",
  ],
];
const q = QUOTES[new Date().getDate() % QUOTES.length];
const ACCENT = {
  navy: "tag",
  yellow: "tag y",
  green: "tag g",
  red: "tag r",
  blue: "tag",
  orange: "tag o",
};

const { me, content, features } = await mountShell({
  role: "student",
  active: "dashboard.html",
  title: "Dashboard",
});
const has = (k) => features.has(k);
const libraryLinks = [
  ["Lectures", "lectures.html", "lectures"],
  ["Notes", "notes.html", "notes"],
  ["Homework", "homework.html", "homework"],
].filter(([, , feature]) => has(feature));
const hasLearning = has("quizzes") || libraryLinks.length > 0;

content.innerHTML = `
  <section class="hero dashboard-welcome">
    <div class="dashboard-welcome-quote"><h2>${esc(q[0])}</h2></div>
    <div class="dashboard-welcome-art"><img src="${ROOT}bcc-assets/student-illustration.png" width="467" height="700" alt=""></div>
  </section>
  <p id="dashboardLoading" role="status" hidden>Loading dashboard…</p>
  <div class="dashboard-cards">
  <section class="grid grid-cols-3 dashboard-metrics" id="stats"></section>
  ${
    hasLearning
      ? `<section id="learn"><div class="grid grid-cols-3 dashboard-learning">
    ${has("lectures") ? '<a class="card dashboard-link" id="latestLecture" aria-busy="true" href="lectures.html"><span class="dash-icon"><i class="fa-solid fa-circle-play" aria-hidden="true"></i></span><h3>Latest lecture</h3><p>View lectures</p><small></small></a>' : ""}
    ${has("quizzes") ? '<a class="card dashboard-link" id="nextQuiz" aria-busy="true" href="quizzes.html"><span class="dash-icon"><i class="fa-solid fa-clipboard-question" aria-hidden="true"></i></span><h3>Next quiz</h3><p>View quizzes</p><small></small></a>' : ""}
    ${libraryLinks.length ? `<article class="card" id="dashboardLibrary" aria-busy="true"><span class="dash-icon"><i class="fa-solid fa-book-open" aria-hidden="true"></i></span><h3>Library</h3><div class="dashboard-library">${libraryLinks.map(([label, href, key]) => `<a href="${href}"><b id="library-${key}">—</b><small>${label}</small></a>`).join("")}</div></article>` : ""}
  </div></section>`
      : ""
  }
  </div>
  <section class="split">
    ${has("marks") ? `<div class="card"><div class="card-head"><h3>Subject-wise marks</h3><small id="examName"></small></div><div id="marksTbl"></div></div>` : "<div></div>"}
    <div style="display:flex;flex-direction:column;gap:16px">
      ${has("attendance") ? `<div class="card att-card"><div class="att-head"><h3>Today’s Attendance</h3><a class="btn sm att-btn" href="attendance.html">View Attendance</a></div><div class="att-row"><b id="attPct" class="att-pct">—</b><div id="today" class="att-today"></div></div><div class="att-bar" role="progressbar" aria-label="Attendance percentage" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i id="attFill"></i></div><small id="attMeta" class="att-meta"></small></div>` : ""}
      <div class="card"><div class="card-head"><h3>Quick links</h3></div><div class="grid grid-cols-2" id="quick"></div></div>
    </div></section>
  <section class="split">
    ${has("marks") ? `<div class="card"><div class="card-head"><h3>Class top performers</h3><a class="btn ghost sm" href="class-students.html">View full list</a></div><div id="top" class="dashboard-deferred"></div></div>` : "<div></div>"}
    ${has("announcements") ? `<div class="card"><div class="card-head"><h3>Recent announcements</h3><a class="tag" href="announcements.html">View all</a></div><div id="notices" class="dashboard-deferred"></div></div>` : ""}
  </section>`;

const quick = [
  ["marks.html", "Marks", "marks", "fa-chart-column"],
  ["timetable.html", "Time table", "timetable", "fa-clock"],
  ["homework.html", "Homework", "homework", "fa-pen-to-square"],
  ["fees.html", "Fees", "fees", "fa-indian-rupee-sign"],
].filter(([, , k]) => has(k));
$("#quick").innerHTML = quick.length
  ? quick
      .map(
        ([h, l, , i]) =>
          `<a class="btn ghost" href="${h}"><i class="fa-solid ${i}"></i>${l}</a>`,
      )
      .join("")
  : empty("fa-link", "Nothing to show yet.");

const dashboardLoading = $("#dashboardLoading");
const hasDashboardData = ["marks", "attendance", "announcements"].some(has);
const loadingTimer = hasDashboardData
  ? setTimeout(() => {
      dashboardLoading.hidden = false;
    }, 350)
  : undefined;
function hideDashboardLoading() {
  clearTimeout(loadingTimer);
  dashboardLoading.hidden = true;
}

let dashboardData;
const visiblePanels = new Set();
const performerPhotos = new Map();
let performerObservers = [];
function paintTop(d) {
  performerObservers.forEach((stop) => stop());
  $("#top").innerHTML = d.top.length
    ? `<div class="grid grid-cols-3 performers">${d.top.map((t) => `<div class="performer"><span class="avatar performer-photo" data-photo="${esc(t.photo_path || "")}">${esc(t.name[0])}</span><b>${esc(t.name)}</b><small>${t.pct}%</small></div>`).join("")}</div>`
    : empty("fa-trophy", "Top performers appear after the first result.");
  performerObservers = $$(".performer-photo[data-photo]", $("#top")).map(
    (el) => {
      const path = el.dataset.photo;
      if (!path) return () => {};
      return whenNearViewport(el, async () => {
        if (!performerPhotos.has(path))
          performerPhotos.set(
            path,
            photo(path).catch(() => null),
          );
        const url = await performerPhotos.get(path);
        if (url && el.isConnected) el.innerHTML = `<img src="${url}" alt="">`;
      });
    },
  );
}

function paintNotices(d) {
  $("#notices").innerHTML = d.notices.length
    ? d.notices
        .map(
          (n) =>
            `<a href="announcements.html" style="display:block;padding:10px 12px;border-radius:12px;background:var(--yellow-wash);margin-bottom:8px"><span class="${ACCENT[n.accent] || "tag"}" style="float:right">${new Date(n.publish_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</span><b style="font-size:13.5px">${esc(n.title)}</b><div style="font-size:12.5px;color:var(--muted)">${esc(n.headline || "")}</div></a>`,
        )
        .join("")
    : empty("fa-bullhorn", "No announcements right now.");
}

for (const [selector, paintPanel] of [
  ["#top", paintTop],
  ["#notices", paintNotices],
]) {
  const panel = $(selector);
  if (!panel) continue;
  whenNearViewport(panel, () => {
    visiblePanels.add(paintPanel);
    if (dashboardData) paintPanel(dashboardData);
  });
}

function paint(d) {
  hideDashboardLoading();
  const m = d.marks;
  const cards = [];
  if (has("marks"))
    cards.push(
      ["fa-percent", "y", m ? m.pct + "%" : "—", "Overall percentage"],
      [
        "fa-ranking-star",
        "b",
        m ? `${m.rank} / ${d.class_size || m.rank}` : "—",
        "Class rank",
      ],
    );
  if (has("marks"))
    cards.push([
      "fa-star",
      "",
      m ? `${m.total_om} / ${m.total_fm}` : "—",
      "Total marks",
    ]);
  $("#stats").innerHTML = cards
    .map(
      ([i, c, v, l]) =>
        `<a class="card stat dashboard-link" href="${l === "Class rank" ? "class-students.html" : "marks.html"}"><div class="ico ${c}" aria-hidden="true"><i class="fa-solid ${i}"></i></div><div><b>${esc(v)}</b><span>${esc(l)}</span></div></a>`,
    )
    .join("");
  if (has("marks")) {
    $("#examName").textContent = m?.exam_name || "";
    $("#marksTbl").innerHTML = d.subjects.length
      ? `<div class="table-wrap"><table class="t"><thead><tr><th>Subject</th><th>Full marks</th><th>Obtained</th><th>%</th></tr></thead><tbody>${d.subjects.map((s) => `<tr><td>${esc(s.name)}</td><td>${s.fm}</td><td>${s.om}</td><td>${s.fm ? Math.round((s.om * 100) / s.fm) : 0}%</td></tr>`).join("")}</tbody></table></div>`
      : empty(
          "fa-chart-column",
          "Marks will appear here once a result is declared.",
        );
  }
  if (has("attendance")) {
    const s = d.today;
    $("#today").innerHTML = s
      ? `<span class="att-chip ${s === "present" ? "ok" : "bad"}"><i class="fa-solid ${s === "present" ? "fa-circle-check" : "fa-circle-xmark"}" aria-hidden="true"></i>${s === "present" ? "Present" : "Absent"} today</span>`
      : '<span class="att-chip none">Not marked yet</span>';
    // the percentage and bar come from the same summary the Attendance page uses; loaded once, never blocks the dashboard
    (attendanceSummary ||= fn("attendanceSummary", {}).catch(() => null)).then(
      (sum) => {
        const pctEl = $("#attPct");
        if (!pctEl) return;
        if (!sum) {
          pctEl.textContent = "—";
          return;
        }
        const pct = Math.max(0, Math.min(100, Number(sum.percentage) || 0));
        pctEl.textContent = `${pct}%`;
        $("#attFill").style.width = `${pct}%`;
        $(".att-bar")?.setAttribute("aria-valuenow", String(pct));
        const meta = $("#attMeta");
        if (
          meta &&
          Number.isFinite(Number(sum.present)) &&
          Number.isFinite(Number(sum.working_days))
        )
          meta.textContent = `${sum.present} present of ${sum.working_days} working days`;
      },
    );
  }
  dashboardData = d;
  for (const paintPanel of visiblePanels) paintPanel(d);
}
async function loadDashboard() {
  try {
    await swr(
      "student-dashboard",
      () =>
        retry(async () => {
          return fn("studentDashboard", {});
        }),
      paint,
    );
  } catch (e) {
    const denied = [
      "functions/unauthenticated",
      "functions/permission-denied",
    ].includes(e.code);
    if (dashboardData && !denied) {
      toast("Could not refresh. Showing the last loaded dashboard.", "err");
      return;
    }
    $("#stats").innerHTML =
      `<div class="card" style="grid-column:1/-1">${empty("fa-wifi", "We could not load your dashboard. Check your connection and try again.")}<div style="text-align:center"><button class="btn" onclick="location.reload()">Try again</button></div></div>`;
    toast(e.message, "err");
  } finally {
    hideDashboardLoading();
  }
}

if (hasDashboardData) loadDashboard();

const classNo = me.student.class_no;
const lecture = $("#latestLecture");
if (lecture)
  whenNearViewport(lecture, async () => {
    try {
      const rows = await qrows(
        query(
          col("lectures"),
          where("class_no", "==", classNo),
          orderBy("created_at", "desc"),
          limit(3),
        ),
      );
      const latest = rows.find((row) => row.live_status !== "cancelled");
      if (latest)
        lecture.href = "lectures.html?lecture=" + encodeURIComponent(latest.id);
      lecture.querySelector("p").textContent =
        latest?.title || "No lecture posted yet";
      lecture.querySelector("small").textContent =
        latest?.live_status === "live"
          ? "Live now"
          : latest?.scheduled_at
            ? fmtIST(latest.scheduled_at)
            : "";
    } catch {
      lecture.querySelector("p").textContent = "Could not load lectures";
    } finally {
      lecture.setAttribute("aria-busy", "false");
    }
  });

const quiz = $("#nextQuiz");
if (quiz)
  whenNearViewport(quiz, async () => {
    try {
      const rows = await qrows(
        query(
          col("quizzes"),
          where("class_no", "==", classNo),
          where("is_active", "==", true),
          orderBy("created_at", "desc"),
          limit(3),
        ),
      );
      const now = new Date().toISOString();
      const next = rows.find(
        (row) => row.audience !== "public" && (!row.end_at || row.end_at > now),
      );
      quiz.querySelector("p").textContent = next?.title || "No quiz scheduled";
      quiz.querySelector("small").textContent = next?.duration_minutes
        ? `${next.duration_minutes} minutes`
        : "";
    } catch {
      quiz.querySelector("p").textContent = "Could not load quizzes";
    } finally {
      quiz.setAttribute("aria-busy", "false");
    }
  });

const library = $("#dashboardLibrary");
if (library)
  whenNearViewport(library, async () => {
    const counts = await fn("studentPortalCounts", { kind: "library" }).catch(
      () => ({}),
    );
    for (const [, , key] of libraryLinks) {
      $("#library-" + key).textContent = counts[key] ?? "Unavailable";
    }
    library.setAttribute("aria-busy", "false");
  });
