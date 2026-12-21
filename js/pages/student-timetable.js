import { mountShell } from "../shared/shell.js";
import { rows, col, query, where } from "../core/db.js";
import { fn } from "../shared/api.js";
import { label } from "../core/classes.js";
import { esc, empty, initials, skeleton, bccDay } from "../shared/ui.js";

const { me, content, studentAvatar } = await mountShell({
  role: "student",
  active: "timetable.html",
  title: "Class Schedule",
  subtitle: "Your weekly timetable",
});
const days = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];
const today = bccDay();
const dayMs = 86400000;
const timestamp = Date.parse(today + "T00:00:00Z");
const active = (new Date(timestamp).getUTCDay() + 6) % 7;
const dates = days.map((_, i) =>
  new Date(timestamp + (i - active) * dayMs).toISOString().slice(0, 10),
);
const student = me.student;

content.classList.add("timetable-reference");
content.innerHTML = `
  <section class="student-card">
    <span id="studentPageAvatar" class="schedule-avatar">${esc(initials(me.full_name))}</span>
    <div class="student-info"><h2>${esc(me.full_name)}</h2>
      <p><strong>Class</strong> ${esc(label(student.class_no))}</p>
      ${student.roll_number ? `<p><strong>Roll No.</strong> ${esc(student.roll_number)}</p>` : ""}
    </div>
  </section>
  <nav class="schedule-days" aria-label="Jump to a timetable day">${days
    .map(
      (day, i) =>
        `<a class="btn ghost sm" href="#schedule-${i}" ${i === active ? 'aria-current="date"' : ""}>${day}</a>`,
    )
    .join("")}</nav>
  <div id="scheduleCalendarNotice" role="status"></div>
  ${days
    .map(
      (
        day,
        i,
      ) => `<section class="day-card${i === active ? " is-today" : ""}" id="schedule-${i}">
    <h2><i class="fa-solid fa-calendar-day" aria-hidden="true"></i> ${day}
    ${i === active ? '<span class="tag y">Today</span>' : ""}</h2>
    <div data-schedule-day>${skeleton(1)}</div></section>`,
    )
    .join("")}`;

studentAvatar.then((url) => {
  if (!url) return;
  const image = new Image();
  image.alt = "";
  image.src = url;
  content.querySelector("#studentPageAvatar")?.replaceWith(image);
});

const calendar = {};
let schedule;
const cards = [...content.querySelectorAll("[data-schedule-day]")];
function paint() {
  if (schedule === undefined) return;
  for (const [i, card] of cards.entries()) {
    const date = calendar[dates[i]];
    if (date?.status === "holiday") {
      card.innerHTML = `<p class="schedule-empty"><span class="tag y">Holiday</span> ${esc(date.title || "")}</p>`;
      continue;
    }
    if (schedule === null) {
      card.textContent = "Schedule unavailable.";
      continue;
    }
    const periods = schedule.filter((row) => Number(row.day_of_week) === i + 1);
    card.innerHTML = periods.length
      ? periods
          .map(
            (
              period,
            ) => `<div class="period${/^break$/i.test(period.subject_name || "") ? " break" : ""}">
            <span>${esc(String(period.start_time || "").slice(0, 5))} – ${esc(String(period.end_time || "").slice(0, 5))}</span>
            <div><strong>${esc(period.subject_name)}</strong>${
              [period.teacher_name, period.room].filter(Boolean).length
                ? `<small>${[period.teacher_name, period.room].filter(Boolean).map(esc).join(" · ")}</small>`
                : ""
            }</div></div>`,
          )
          .join("")
      : '<p class="schedule-empty">No periods scheduled.</p>';
  }
}
const notice = content.querySelector("#scheduleCalendarNotice");
rows(query(col("class_timetable"), where("class_no", "==", student.class_no)))
  .then((data) => {
    schedule = data.sort((a, b) =>
      String(a.start_time).localeCompare(String(b.start_time)),
    );
    paint();
  })
  .catch(() => {
    schedule = null;
    paint();
    notice.insertAdjacentHTML(
      "beforeend",
      empty("fa-wifi", "Could not load the schedule. Refresh to try again."),
    );
  });
Promise.allSettled(
  [...new Set(dates.map((date) => date.slice(0, 7)))].map((month) =>
    fn("attendanceMonth", { month }),
  ),
).then((results) => {
  for (const result of results) {
    if (result.status === "fulfilled")
      Object.assign(calendar, result.value.calendar);
  }
  if (results.some((result) => result.status === "rejected"))
    notice.insertAdjacentHTML(
      "beforeend",
      empty(
        "fa-calendar",
        "Holiday information could not be verified for this week.",
      ),
    );
  paint();
});
