import { mountShell } from "../shared/shell.js";
import { fn } from "../shared/api.js";
import { label } from "../core/classes.js";
import { $, esc, empty, initials, skeleton } from "../shared/ui.js";
const { me, content, studentAvatar } = await mountShell({
  role: "student",
  active: "attendance.html",
  title: "Attendance",
  subtitle: "Your attendance record",
});
let ym = new Date().toISOString().slice(0, 7);
const student = me.student;
content.classList.add("attendance-reference");
content.innerHTML = `<section class="attendance-card">
    <div class="student-info"><span id="studentPageAvatar" class="attendance-avatar">${esc(initials(me.full_name))}</span>
        <div><h2>${esc(me.full_name)}</h2><p>${esc(label(student.class_no))}</p>
        ${student.roll_number ? `<p>Roll No. ${esc(student.roll_number)}</p>` : ""}</div></div>
    <div class="attendance-percentage"><div class="circle"><h2 id="attendanceValue">—</h2></div><p>Overall Attendance</p></div>
    </section><section class="summary-section" id="sum"></section>
    <section class="calendar-section"><div class="calendar-toolbar"><h2>Monthly calendar</h2><input aria-label="Attendance month" type="month" class="input" id="m" value="${ym}"></div><div id="cal"></div></section>
    <section class="legend-section"><h2>Attendance legend</h2><div class="legend">
        ${[
          ["green", "Present"],
          ["red", "Absent"],
          ["yellow", "Leave"],
          ["grey", "Holiday"],
        ]
          .map(
            ([color, text]) =>
              `<div class="legend-item"><span class="box ${color}"></span><p>${text}</p></div>`,
          )
          .join("")}
    </div></section>`;
async function load() {
  const month = ym;
  const [y, m] = month.split("-").map(Number);
  $("#cal").innerHTML = skeleton(2);
  const [summary, calendarResult] = await Promise.allSettled([
    fn("attendanceSummary", {}),
    fn("attendanceMonth", { month }),
  ]);
  if (month !== ym) return;
  const s = summary.value;
  const percentage = Math.max(0, Math.min(100, Number(s?.percentage) || 0));
  $("#attendanceValue").textContent = s ? percentage + "%" : "—";
  $(".attendance-percentage .circle").style.setProperty(
    "--progress",
    percentage + "%",
  );
  const tile = ([icon, title, value]) =>
    `<div class="summary-card"><i class="fa-solid ${icon}" aria-hidden="true"></i><h3>${title}</h3><p>${esc(value ?? "—")} days</p></div>`;
  $("#sum").innerHTML = s
    ? [
        ["fa-circle-check", "Present", s.present],
        ["fa-circle-xmark", "Absent", s.absent],
        ["fa-user-clock", "Leave", s.leave],
        ["fa-calendar-days", "Working Days", s.working_days],
      ]
        .map(tile)
        .join("")
    : empty("fa-wifi", "Could not load the attendance summary.");
  if (calendarResult.status === "rejected") {
    $("#cal").innerHTML = empty(
      "fa-wifi",
      "Could not load this month. Change the month or reload to try again.",
    );
    return;
  }
  const rec = calendarResult.value;
  const by = rec.by_date || {},
    lead = (new Date(y, m - 1, 1).getDay() + 6) % 7,
    days = new Date(y, m, 0).getDate();
  const calendar = rec.calendar || {};
  const cells = Array.from(
    { length: Math.ceil((lead + days) / 7) * 7 },
    (_, index) => {
      const d = index - lead + 1;
      if (d < 1 || d > days) return "<td></td>";
      const key = `${month}-${String(d).padStart(2, "0")}`;
      const day = calendar[key];
      const state = day?.status === "holiday" ? "holiday" : by[key];
      const status = ["present", "absent", "leave", "holiday"].includes(state)
        ? state
        : "";
      return `<td class="${status}" title="${esc(day?.title || status || "Not marked")}">${d}${status ? `<small>${status[0].toUpperCase()}</small>` : ""}</td>`;
    },
  );
  const weeks = Array.from(
    { length: cells.length / 7 },
    (_, week) => `<tr>${cells.slice(week * 7, week * 7 + 7).join("")}</tr>`,
  );
  $("#cal").innerHTML =
    `<table aria-label="Monthly attendance calendar"><thead><tr>
        ${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => `<th scope="col">${day}</th>`).join("")}
        </tr></thead><tbody>${weeks.join("")}</tbody></table>`;
}
$("#m").onchange = (e) => {
  ym = e.target.value || ym;
  load();
};
load();

studentAvatar.then((url) => {
  if (!url) return;
  const image = new Image();
  image.alt = "";
  image.src = url;
  content.querySelector("#studentPageAvatar")?.replaceWith(image);
});
