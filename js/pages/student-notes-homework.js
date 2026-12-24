import { mountShell } from "../shared/shell.js";
import { rows as qrows, col, query, where, orderBy } from "../core/db.js";
import { openViewer, sourceLabel } from "../shared/viewer.js";
import {
  $,
  esc,
  empty,
  skeleton,
  fmtIST,
  bccDay,
  bccDayRange,
} from "../shared/ui.js";
import { subjectGrid } from "../shared/subject-ui.js";

const type = document.documentElement.dataset.type;
const isNotes = type === "notes";
const title = isNotes ? "Notes" : "Homework";
const { me, content } = await mountShell({
  role: "student",
  active: type + ".html",
  title,
  subtitle: "Learning Center",
});
const classNo = me.student.class_no;
const subject = new URLSearchParams(location.search).get("subject");
const [start, end] = bccDayRange();
const today = bccDay();
const dateText = (value) =>
  typeof value === "string" && Number.isFinite(Date.parse(value))
    ? fmtIST(value)
    : "";
const subjects = qrows(
  query(col("subjects"), where("class_no", "==", classNo), orderBy("name")),
);
const fileList = query(
  col(type),
  where("class_no", "==", classNo),
  ...(subject
    ? [where("subject_id", "==", subject)]
    : [where("created_at", ">=", start), where("created_at", "<", end)]),
  orderBy("created_at", "desc"),
);

content.innerHTML = `<section class="card"><div class="card-head"><h3 id="materialTitle">${subject ? esc(title) : "Today's " + esc(title)}</h3>
    ${subject ? `<a class="btn ghost sm" href="${type}.html">All subjects</a>` : ""}</div><div id="materialList">${skeleton(2)}</div></section>
    ${subject ? "" : '<div id="materialSubjects"></div>'}`;
const items = new Map();
content.addEventListener("click", (event) => {
  const button = event.target.closest("[data-material]");
  const item = button && items.get(button.dataset.material);
  if (item) openViewer(item, { bare: true });
});
const names = new Map();
subjects
  .then((rows) => {
    rows.forEach((row) => names.set(row.id, row.name));
    if (subject && names.has(subject))
      $("#materialTitle").textContent = names.get(subject);
    else if (!subject)
      $("#materialSubjects").innerHTML = rows.length
        ? subjectGrid(
            rows,
            (row) => `?subject=${encodeURIComponent(row.id)}`,
            title,
          )
        : `<section class="card">${empty("fa-book", "No subjects yet.")}</section>`;
  })
  .catch(() => {
    if (!subject)
      $("#materialSubjects").innerHTML = empty(
        "fa-wifi",
        "Could not load the subject list.",
      );
  });

function paint(rows) {
  $("#materialList").innerHTML = rows.length
    ? rows
        .map((item, index) => {
          items.set(item.id, item);
          const details = [
            !subject && (names.get(item.subject_id) || item.subject_name),
            dateText(item.created_at),
            !isNotes && item.due_date && `Due ${item.due_date}`,
          ].filter(Boolean);
          return `<div class="upcoming-row"><div>${subject && isNotes && index === 0 ? '<span class="tag y">Latest</span> ' : ""}<b>${esc(item.title)}</b>
            <p style="color:var(--muted)">${details.map(esc).join(" · ")}
            ${!isNotes && item.due_date ? (item.due_date < today ? '<span class="tag r">Past due</span>' : '<span class="tag g">Open</span>') : ""}</p>
            ${!isNotes && item.instructions ? `<p style="white-space:pre-wrap">${esc(item.instructions)}</p>` : ""}</div>
            ${item.file_path || item.link_url || item.youtube_url ? `<div><span class="tag">${esc(sourceLabel[item.source_type] || "")}</span> <button class="btn sm" type="button" data-material="${esc(item.id)}">Open</button></div>` : ""}</div>`;
        })
        .join("")
    : empty(
        "fa-folder-open",
        subject ? "Nothing here yet." : `No ${title.toLowerCase()} for today.`,
      );
}

try {
  const rows = await qrows(fileList);
  paint(rows);
  subjects.then(() => paint(rows)).catch(() => {});
} catch {
  $("#materialList").innerHTML = empty(
    "fa-wifi",
    `Could not load ${title.toLowerCase()}. Refresh to try again.`,
  );
}
