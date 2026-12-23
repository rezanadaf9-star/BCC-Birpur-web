// Public quiz player (no login). Same screen and flow as the BCC student quiz (js/pages/quiz-player.js):
// header with timer, question card, right-hand question grid, review, result with answers and explanations.
// Differences, on purpose: no account, no session on the server and no leaderboard; the countdown runs in this browser and the answers are graded
// by the server (submitPublicQuiz) only when the visitor submits.
import { call } from "../core/firebase-client.js";
import { label as classLabel } from "../core/classes.js";
import {
  createTouchQuiz,
  leaveGuard,
  isTouchDevice,
} from "../shared/quiz-touch.js";
import {
  getAttempt,
  startAttempt,
  finishAttempt,
} from "../shared/public-attempts.js";
import { playCelebration } from "../shared/celebrate.js";
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const site = new URL("../../", import.meta.url);
const HOME = new URL("enotes.html", site).href;
const P = new URLSearchParams(location.search),
  root = document.body,
  quizId = P.get("id") || "";
const fmt = (s) =>
  `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
const num = (v) => Math.round(Number(v) * 100) / 100;
const head = (title, right = "") =>
  `<header class="qz-head"><div class="qz-brand"><img src="${new URL("bcc-assets/logo.png", site).href}" alt="BCC"><div><small>BRILLIANT COACHING CENTRE</small><h1>${esc(title)}</h1></div></div><div class="qz-chips">${right}</div></header>`;
const message = (title, text, button = true) => {
  root.innerHTML = `${head(title)}<div class="res"><div class="card" style="text-align:center"><h3>${esc(text)}</h3>${button ? `<p style="margin:12px 0"><a class="btn" href="${HOME}">Back to Study Notes</a></p>` : ""}</div></div>`;
};
const friendly = (e) => {
  const c = String((e && e.code) || "");
  if (c.includes("resource-exhausted"))
    return "Too many requests. Please wait a minute and try again.";
  if (c.includes("already-exists")) return "Quiz already attempted.";
  if (c.includes("not-found")) return "This quiz is not available any more.";
  if (c.includes("failed-precondition"))
    return (e && e.message) || "This quiz is not open right now.";
  if (e && e.noResponse) return "No Sufficient Internet, Try Again....";
  return "The quiz could not be loaded. Please try again.";
};

async function showResult(res, questions, keyToClear) {
  try {
    document.documentElement.dataset.theme =
      localStorage.getItem("bcc-theme") === "dark" ? "dark" : "light";
  } catch {}
  const a = res.result;
  root.innerHTML =
    head("Quiz result") +
    `<div class="res"><div class="card" style="text-align:center"><div class="res-emoji" style="font-size:44px">${a.score >= a.total_marks * 0.6 ? "🎉" : "📘"}</div><h2 style="margin:6px 0">${num(a.score)} / ${num(a.total_marks)}</h2><p style="color:var(--muted)">${a.correct_count} correct · ${a.wrong_count} wrong · ${a.unattempted_count} not attempted</p><div style="margin-top:14px;display:flex;gap:8px;justify-content:center;flex-wrap:wrap"><a class="btn ghost" href="${HOME}">Back to Study Notes</a></div></div>
    <div class="card"><h3 style="margin-bottom:6px">Answers and explanations</h3>${res.questions.map((q, i) => `<div class="rv"><b>${i + 1}. ${esc(q.question_text)}</b><div style="margin:6px 0">${q.selected_option ? `Your answer: <span class="${q.status === "correct" ? "ok" : "bad"}">${q.selected_option}. ${esc(q["option_" + q.selected_option.toLowerCase()] || "")} ${q.status === "correct" ? "✓" : "✕"}</span>` : '<span style="color:var(--muted)">Not attempted</span>'}</div>${q.status !== "correct" ? `<div>Correct answer: <span class="ok">${q.correct_option}. ${esc(q["option_" + q.correct_option.toLowerCase()] || "")}</span></div>` : ""}${q.explanation ? `<div style="color:var(--muted);margin-top:4px">${esc(q.explanation)}</div>` : ""}</div>`).join("")}</div></div>`;
  playCelebration(a.score >= a.total_marks * 0.6);
  try {
    sessionStorage.removeItem(keyToClear);
  } catch {}
}
async function toggleFullscreen() {
  if (document.fullscreenElement) return document.exitFullscreen();
  await document.documentElement.requestFullscreen().catch(() => {});
  try {
    screen.orientation?.lock?.("landscape").catch(() => {});
  } catch {}
}

if (!quizId) message("Quiz", "Choose a quiz from the Study Notes page.");
else if (getAttempt(quizId)?.done)
  message(
    "Quiz",
    `Quiz already attempted. Attempt ID: ${getAttempt(quizId).id.slice(0, 8)}`,
  );
else {
  let session;
  const attemptId = startAttempt(quizId);
  try {
    session = await call("startPublicQuiz", {
      quiz_id: quizId,
      attempt_id: attemptId,
    });
  } catch (e) {
    message("Quiz", friendly(e));
    await new Promise(() => {}); // the message stays on screen; nothing else runs
  }
  const quiz = session.quiz,
    Q = session.questions,
    KEY = "bcc-public-quiz-" + quizId;
  let saved = {};
  try {
    saved = JSON.parse(sessionStorage.getItem(KEY) || "{}");
  } catch {}
  // the deadline survives a page refresh (kept in this tab only)
  const expires =
    Number(saved.exp) > Date.now()
      ? Number(saved.exp)
      : Date.now() + quiz.duration_minutes * 60e3;
  let cur = 0,
    ans = saved.ans || {},
    vis = new Set(saved.vis || [0]),
    lang = quiz.language_mode === "hi" ? "hi" : "en",
    done = false;
  const persist = () => {
    try {
      sessionStorage.setItem(
        KEY,
        JSON.stringify({ ans, vis: [...vis], exp: expires }),
      );
    } catch {}
  };
  const canHi = quiz.language_mode !== "en",
    txt = (q, k) => (lang === "hi" && q[k + "_hi"] ? q[k + "_hi"] : q[k]);
  document.title = `${quiz.title} · Practice Quiz`;
  const touch = isTouchDevice();
  let view = null,
    guard = null;
  if (touch)
    view = createTouchQuiz({
      root,
      logo: new URL("bcc-assets/logo.png", site).href,
      title: quiz.title,
      quiz,
      questions: Q,
      ans,
      vis,
      onChange: () => persist(),
      onSubmit: () => submit("manual"),
    });
  else
    root.innerHTML =
      `<div class="rot">Rotate your phone to landscape for the best quiz view.</div>` +
      head(
        quiz.title,
        `<div class="qz-chip" id="tm"><i class="fa-regular fa-clock" style="font-size:24px"></i><div><b id="tv">--:--</b><small>TIME</small></div></div><div class="qz-chip"><b>${Q.length}</b><small>QUESTIONS</small></div>`,
      ) +
      `<div class="qz-wrap"><main class="qz-main"></main><aside class="qz-side"></aside></div>`;
  const main = root.querySelector(".qz-main"),
    side = root.querySelector(".qz-side");
  function draw() {
    if (view) return view.draw();
    vis.add(cur);
    const q = Q[cur],
      opts = ["a", "b", "c", "d"].filter((k) => q["option_" + k]);
    main.innerHTML = `<div class="qz-top"><b>Question ${cur + 1}</b><div class="qz-tools">${canHi && quiz.language_mode === "both" ? `<div class="lang"><button class="${lang === "en" ? "on" : ""}" data-l="en">English</button><button class="${lang === "hi" ? "on" : ""}" data-l="hi">हिंदी</button></div>` : ""}<div class="mk"><span class="p">+${num(quiz.correct_marks)}</span><span style="color:var(--grey-300)">|</span><span class="n">− ${num(quiz.wrong_marks)}</span></div></div></div>
      <div class="qz-card"><h2>${esc(txt(q, "question_text"))}</h2>${opts.map((k) => `<button class="opt ${ans[q.id] === k.toUpperCase() ? "sel" : ""}" data-o="${k.toUpperCase()}"><span class="l">${k.toUpperCase()}</span><span>${esc(txt(q, "option_" + k))}</span></button>`).join("")}</div>
      <div class="qz-nav"><button class="qz-btn" id="pv" ${cur === 0 ? 'disabled style="opacity:.5"' : ""}><i class="fa-solid fa-arrow-left"></i>Previous</button><button class="qz-btn pri" id="nx">${cur === Q.length - 1 ? "Review" : "Next"} <i class="fa-solid fa-arrow-right"></i></button></div>`;
    main.querySelectorAll("[data-o]").forEach(
      (b) =>
        (b.onclick = () => {
          ans[q.id] = ans[q.id] === b.dataset.o ? undefined : b.dataset.o;
          if (!ans[q.id]) delete ans[q.id];
          persist();
          draw();
        }),
    );
    main.querySelectorAll("[data-l]").forEach(
      (b) =>
        (b.onclick = () => {
          lang = b.dataset.l;
          draw();
        }),
    );
    main.querySelector("#pv").onclick = () => {
      if (cur > 0) {
        cur--;
        draw();
      }
    };
    main.querySelector("#nx").onclick = () => {
      if (cur < Q.length - 1) {
        cur++;
        draw();
      }
    };
    side.innerHTML = `<h3>Questions <small>${Object.keys(ans).length} / ${Q.length}</small></h3><div class="grid5">${Q.map((x, i) => `<button class="qn ${ans[x.id] ? "att" : vis.has(i) ? "vis" : ""} ${i === cur ? "cur" : ""}" data-i="${i}">${i + 1}</button>`).join("")}</div>
      <div class="legend"><span><i></i>Not Visited</span><span><i style="background:var(--yellow);border-color:var(--yellow)"></i>Visited</span><span><i style="background:#5fbf86;border-color:#5fbf86"></i>Attempted</span></div><button class="submit" id="sub">Submit Quiz</button>${document.documentElement.requestFullscreen ? '<button class="submit qz-fs" id="fs" type="button">Full Screen</button>' : ""}`;
    side.querySelector("#fs")?.addEventListener("click", toggleFullscreen);
    side.querySelectorAll("[data-i]").forEach(
      (b) =>
        (b.onclick = () => {
          cur = Number(b.dataset.i);
          draw();
        }),
    );
    side.querySelector("#sub").onclick = () => submit("manual");
    persist();
  }
  async function submit(reason) {
    if (done) return;
    if (reason === "manual") {
      const left = Q.length - Object.keys(ans).length;
      const text = left
        ? `${left} question(s) are not attempted. Submit the quiz now?`
        : "Submit the quiz now?";
      const okc = view
        ? await view.dialog(text, "Submit quiz", "Keep answering")
        : confirm(text);
      if (!okc || done) return;
    }
    done = true;
    clearInterval(timer);
    window.onbeforeunload = null;
    root.querySelector("#sub")?.setAttribute("disabled", "disabled");
    try {
      const r = await call("submitPublicQuiz", {
        quiz_id: quizId,
        answers: ans,
        attempt_id: attemptId,
      });
      finishAttempt(quizId);
      guard?.clear();
      if (view) view.destroy();
      else if (document.fullscreenElement)
        document.exitFullscreen().catch(() => {});
      await showResult(r, Q, KEY);
    } catch (e) {
      if (String(e?.code).includes("already-exists")) {
        finishAttempt(quizId);
        guard?.clear();
        view?.destroy();
        return message("Quiz", friendly(e));
      }
      done = false;
      if (guard?.hasLeft()) {
        if (!document.hidden)
          view
            .dialog(
              `You left the quiz, so it must be submitted. ${friendly(e)}`,
              "Try again",
            )
            .then(() => submit("tab-switch"));
        return;
      }
      if (view) await view.dialog(friendly(e), "OK");
      else alert(friendly(e));
      root.querySelector("#sub")?.removeAttribute("disabled");
    }
  }
  const tick = () => {
    const left = Math.max(0, Math.round((expires - Date.now()) / 1000));
    const tv = root.querySelector("#tv");
    if (tv) tv.textContent = fmt(left);
    root.querySelector("#tm")?.classList.toggle("low", left < 60);
    if (left <= 0) submit("time-up");
  };
  const timer = setInterval(tick, 1000);
  tick();
  window.onbeforeunload = (e) => {
    if (!done) {
      e.preventDefault();
      e.returnValue = "";
    }
  };
  if (touch)
    guard = leaveGuard({
      key: KEY + "-left",
      ans,
      expires,
      isDone: () => done,
      onRestore: draw,
      submit: () => submit("tab-switch"),
    });
  draw();
  guard?.resume();
}
