import { mountShell } from "../shared/shell.js";
import { fn } from "../shared/api.js";
import { safeWebUrl } from "../shared/safe-url.js";
import { CONFIG } from "../config.js";
import { esc, empty, initials, skeleton } from "../shared/ui.js";
const { content } = await mountShell({
  role: "student",
  active: "board-results.html",
  title: "Board Results",
  subtitle: "Results that speak for themselves",
});
content.innerHTML = skeleton(4);
let data;
try {
  data = await fn("boardResults", {});
} catch {
  content.innerHTML = `<section class="card">${empty("fa-wifi", "Could not load Board Results. Refresh to try again.")}</section>`;
}
const url = (path) => {
  if (typeof path !== "string" || !path) return "";
  if (/^https?:/i.test(path)) return safeWebUrl(path)?.href || "";
  if (/^(assets|images)\//.test(path)) return "../" + path;
  return `https://firebasestorage.googleapis.com/v0/b/${CONFIG.FIREBASE.storageBucket}/o/${encodeURIComponent("site-public/" + path)}?alt=media`;
};
const percentage = (marks, fullMarks) => {
  const total = Number(fullMarks);
  const score = Number(marks);
  return total > 0 && Number.isFinite(score)
    ? `${Number(((score / total) * 100).toFixed(1))}%`
    : "";
};
const topper = (row, index) => {
  const src = url(row.photo_path);
  const pct = percentage(row.marks, row.full_marks);
  return `<article class="topper-card${index === 0 ? " first" : ""}">
        <span class="rank-badge">#${index + 1}</span>
        <div class="topper-image">${src ? `<img src="${esc(src)}" alt="" loading="lazy">` : `<span>${esc(initials(row.name))}</span>`}</div>
        <div class="topper-info"><h3>${esc(row.name)}</h3>
            <div class="marks"><i class="fa-solid fa-star" aria-hidden="true"></i> ${esc(row.marks)} / ${esc(row.full_marks)}</div>
            ${pct ? `<p>${esc(pct)}</p>` : ""}
            ${row.school_note ? `<p>${esc(row.school_note)}</p>` : ""}
            ${row.batch_year ? `<p class="batch">Batch <strong class="batch-year">${esc(row.batch_year)}</strong></p>` : ""}
        </div></article>`;
};
const block = (level, name) => {
  const rows = data.filter((row) => row.level === level);
  const years = [...new Set(rows.map((row) => row.batch_year))]
    .sort()
    .reverse();
  return `<section class="board-results-section">
        <div class="section-heading"><div><span class="section-label">Our Achievers</span><h2>${name}</h2></div>
            <div class="trophy-heading-icon" aria-hidden="true"><i class="fa-solid fa-medal"></i></div></div>
        ${
          years
            .map(
              (
                year,
              ) => `<h3 class="results-batch">${year ? "Batch " + esc(year) : "Batch not recorded"}</h3>
        <div class="topper-grid">${rows
          .filter((row) => row.batch_year === year)
          .map(topper)
          .join("")}</div>`,
            )
            .join("") || empty("fa-trophy", "No results yet.")
        }
    </section>`;
};
if (data) {
  content.classList.add("board-results");
  content.innerHTML =
    block("matric", "Top performers of 10th (Matric)") +
    block("intermediate", "Top performers of 12th (Intermediate)");
}
