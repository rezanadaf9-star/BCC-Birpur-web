import { mountShell } from "../shared/shell.js";
import { rows as qrows, col, query, where, orderBy } from "../core/db.js";
import { openViewer } from "../shared/viewer.js";
import { $, esc, empty, skeleton, fmtDate } from "../shared/ui.js";
const { me, content } = await mountShell({
  role: "student",
  active: "answer-sheets.html",
  title: "Answer Sheets",
  subtitle: "Your checked exam copies",
});
content.classList.add("answer-reference");
content.innerHTML = `<section class="answer-intro"><h2><i class="fa-solid fa-file-circle-check" aria-hidden="true"></i> My Examination Answer Sheets</h2>
    <p>View the answer sheets your teachers uploaded for your exams.</p></section>
    <section id="v">${skeleton(3)}</section>`;

const data = await qrows(
  query(
    col("answer_sheets"),
    where("student_id", "==", me.id),
    orderBy("created_at", "desc"),
  ),
).catch(() => null);
const view = $("#v");
if (data === null || !data.length) {
  view.innerHTML =
    data === null
      ? empty(
          "fa-wifi",
          "Could not load your answer sheets. Refresh to try again.",
        )
      : empty(
          "fa-file-pen",
          "No answer sheets have been uploaded for you yet.",
        );
} else {
  const subjects = [
    ...new Set(data.map((sheet) => sheet.subject_name).filter(Boolean)),
  ].sort();
  view.innerHTML = `<div class="filter-section"><label for="subjectFilter">Filter Subject</label>
        <select id="subjectFilter"><option value="">All Subjects</option>
        ${subjects.map((subject) => `<option value="${esc(subject)}">${esc(subject)}</option>`).join("")}</select></div>
        <div class="answer-sheet-grid" id="answerSheetGrid"></div>`;

  const filter = $("#subjectFilter");
  const grid = $("#answerSheetGrid");
  const render = () => {
    grid.innerHTML = data
      .map((sheet, index) => {
        if (filter.value && sheet.subject_name !== filter.value) return "";
        return `<article class="answer-card">
                <div class="answer-card-top"><div class="subject-icon" aria-hidden="true"><i class="fa-solid fa-file-lines"></i></div>
                    <div><h3>${esc(sheet.subject_name || "Answer sheet")}</h3><p>${esc(sheet.exam_name || "")}</p></div></div>
                <div class="answer-details">
                    <div class="detail-row"><span>Exam</span><span>${esc(sheet.exam_name || "—")}</span></div>
                    ${sheet.created_at ? `<div class="detail-row"><span>Uploaded</span><span>${esc(fmtDate(sheet.created_at))}</span></div>` : ""}
                    <div class="detail-row"><span>File</span><span>${esc(String(sheet.file_type || "File").toUpperCase())}</span></div>
                </div>
                <button class="sheet-preview" type="button" data-index="${index}" aria-label="Preview ${esc(sheet.subject_name || "answer sheet")}">
                    <i class="fa-solid fa-file-lines" aria-hidden="true"></i>
                    <span class="preview-overlay"><span>Click to Preview</span></span>
                </button>
                <button class="view-btn" type="button" data-index="${index}"><i class="fa-solid fa-eye" aria-hidden="true"></i> View Answer Sheet</button>
            </article>`;
      })
      .join("");
  };
  filter.addEventListener("change", render);
  grid.addEventListener("click", (event) => {
    const button = event.target.closest("[data-index]");
    if (!button) return;
    const sheet = data[Number(button.dataset.index)];
    openViewer(
      {
        title: sheet.subject_name || "Answer sheet",
        file_path: sheet.file_path,
        file_type: sheet.file_type,
      },
      { storageBucket: "answer-sheets" },
    );
  });
  render();
}
