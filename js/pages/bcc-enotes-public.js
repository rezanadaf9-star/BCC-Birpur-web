import { getAttempt } from "../shared/public-attempts.js";
// Public eNotes site (no login): library + reader. Only articles whose visibility is "public" can be read (Firestore rules enforce it).
import { rows as qrows, one, col, query, where } from "../core/db.js";
import { mountLibrary } from "../shared/bcc-enotes-library.js";
import {
  articleHtml,
  hydrateEnoteImages,
  wireVideos,
} from "../shared/bcc-enotes-render.js";
import { call } from "../core/firebase-client.js";
import { label as classLabel } from "../core/classes.js";
const site = new URL("../../", import.meta.url);
const root = document.getElementById("app"),
  page = document.body.dataset.page;
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const sunMoon = () => {
  const dark = document.documentElement.dataset.theme === "dark";
  document.getElementById("themeBtn").innerHTML =
    `<i class="fa-solid ${dark ? "fa-sun" : "fa-moon"}"></i>`;
};
document.getElementById("themeBtn").onclick = () => {
  const t =
    document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = t;
  try {
    localStorage.setItem("bcc-theme", t);
  } catch (e) {
    /* ignore */
  }
  sunMoon();
};
sunMoon();

// ---- Practice quizzes (open to everyone, no login): cards shown above the library -------------------------------------------------
async function showQuizzes() {
  const box = document.getElementById("publicQuizzes");
  if (!box) return;
  let list = [];
  try {
    list = (await call("listPublicQuizzes", {})).quizzes || [];
  } catch (e) {
    return;
  } // quizzes are a bonus: the notes below keep working
  if (!list.length) return;
  const fmtDate = (iso) =>
    new Date(iso).toLocaleString("en-IN", {
      day: "numeric",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
    });
  const lang = (m) =>
    m === "hi" ? "हिंदी" : m === "en" ? "English" : "English + हिंदी";
  box.hidden = false;
  box.innerHTML = `<div class="pq-head"><span class="pq-badge"><i class="fa-solid fa-bolt"></i></span><div><h2 id="pqTitle">Practice Quizzes</h2><p>Free for everyone. No login needed. Pick a quiz and test yourself.</p></div></div>
        <div class="pq-grid">${list
          .map((q) => {
            const soon = q.starts_at;
            const attempt = getAttempt(q.id);
            const open = `<span class="pq-cta"><span>Start quiz</span><i class="fa-solid fa-arrow-right" aria-hidden="true"></i></span>`;
            const inner = `<div class="pq-chips"><span class="pq-chip"><i class="fa-solid fa-graduation-cap" aria-hidden="true"></i>${esc(classLabel(q.class_no))}</span>${q.subject_name ? `<span class="pq-chip pq-chip-alt"><i class="fa-solid fa-book" aria-hidden="true"></i>${esc(q.subject_name)}</span>` : ""}</div>
            <h3>${esc(q.title)}</h3>
            <ul class="pq-meta"><li><i class="fa-regular fa-clock" aria-hidden="true"></i>${q.duration_minutes} min</li><li><i class="fa-regular fa-circle-question" aria-hidden="true"></i>${q.question_count} questions</li><li><i class="fa-solid fa-language" aria-hidden="true"></i>${lang(q.language_mode)}</li></ul>
            ${attempt?.done ? `<span class="pq-cta pq-soon"><span>Quiz attempted</span></span><small>Attempt ID: ${esc(attempt.id.slice(0, 8))}</small>` : soon ? `<span class="pq-cta pq-soon"><span>Opens ${esc(fmtDate(q.starts_at))}</span></span>` : open}`;
            return soon || attempt?.done
              ? `<div class="pq-card is-soon">${inner}</div>`
              : `<a class="pq-card" href="${new URL(`quiz-public.html?id=${encodeURIComponent(q.id)}`, site).href}">${inner}</a>`;
          })
          .join("")}</div>`;
}
const fail = (msg) => {
  root.innerHTML = `<div class="empty"><i class="fa-solid fa-triangle-exclamation"></i>${esc(msg)}</div>`;
};
try {
  if (page === "library") {
    showQuizzes();
    // Coming back from a quiz must show its new status.
    addEventListener("pageshow", (event) => event.persisted && showQuizzes());
    const rows = await qrows(
      query(col("bcc_enotes_articles"), where("visibility", "==", "public")),
    );
    mountLibrary(
      root,
      rows,
      (r) =>
        new URL(`bcc-enotes/article.html?id=${encodeURIComponent(r.id)}`, site)
          .href,
    );
  } else {
    const id = new URLSearchParams(location.search).get("id") || "";
    let a, body;
    try {
      [a, body] = await Promise.all([
        one("bcc_enotes_articles", id),
        one("bcc_enotes_articles", id, "content", "body"),
      ]);
    } catch (e) {
      a = null;
    }
    if (!a || !body)
      fail(
        "This study note is not available. It may have been removed or is only for enrolled students.",
      );
    else {
      document.title = `${a.title} · BCC Study Notes`;
      root.innerHTML =
        articleHtml({ ...a, blocks: body.blocks }) +
        `<p style="text-align:center;margin-top:10px"><a class="btn ghost" href="${new URL("enotes.html", site).href}"><i class="fa-solid fa-arrow-left"></i> All Study Notes</a></p>`;
      hydrateEnoteImages(root, id);
      wireVideos(root);
      const more = (
        await qrows(
          query(
            col("bcc_enotes_articles"),
            where("visibility", "==", "public"),
          ),
        )
      )
        .filter(
          (r) =>
            r.id !== id &&
            r.class_no === a.class_no &&
            r.subject_id === a.subject_id,
        )
        .slice(0, 4);
      if (more.length)
        root.insertAdjacentHTML(
          "beforeend",
          `<section class="bcc-en-article" style="padding-top:0"><h2 class="bcc-en-h2">More from ${esc(a.subject_name)}</h2><div class="bcc-en-grid">${more.map((r) => `<a class="bcc-en-card" href="article.html?id=${encodeURIComponent(r.id)}"><h3>${esc(r.title)}</h3></a>`).join("")}</div></section>`,
        );
    }
  }
} catch (e) {
  fail(
    "Could not load Study Notes. Check your internet connection and refresh.",
  );
}
