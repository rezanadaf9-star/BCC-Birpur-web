import { attendanceEnabled } from "../core/flags.js";
import { start, esc, ROOT, fn, rows, col, P, scope } from "./common.js";
import { examinationGrade } from "./grade-results.js";

const COND = [
  ["conduct", "Conduct"],
  ["public_speaking", "Public Speaking"],
  ["homework_completion", "Homework Completion"],
  ["effort", "Effort for Improvement"],
  ["art", "Art Study"],
];
const num = (v) => (v == null ? "" : (Math.round(v * 100) / 100).toString());
await start(
  "Report card · grade sheets",
  async (me) => {
    const ATT = await attendanceEnabled(); // attendance rows on the report card are hidden while attendance is switched off
    const { classNo, student } = scope(me);
    const [report, rules] = await Promise.all([
      fn("getGradesheets", {
        class_no: me.role === "parent" ? null : classNo,
        session_id: P.get("session") || undefined,
        student_id: student || undefined,
        include_signature: true,
      }),
      rows(col("grade_rules")),
    ]);
    const signature =
      typeof report.principalSignature === "string" &&
      /^[A-Za-z0-9+/]+={0,2}$/.test(report.principalSignature)
        ? `<img src="data:image/png;base64,${report.principalSignature}" alt="" aria-hidden="true">`
        : "";
    return (report.sheets || [])
      .map((s, index) => {
        const ex = s.exams;
        const row = (cb) => ex.map(cb).join("");
        const subjectRows = s.subjects
          .map(
            (sub) =>
              `<tr><td class="lb sbj">${esc(sub.name)}</td>${row((e) => {
                const c = sub.cells.find((c) => c.n === e.n);
                return `<td class="v">${c ? num(c.fm) : ""}</td><td class="v">${c ? num(c.om) : ""}</td>`;
              })}</tr>`,
          )
          .join("");
        const d = (e) =>
          e.declared &&
          Number.isFinite(e.om) &&
          Number.isFinite(e.fm) &&
          e.fm > 0;
        const cond = s.conduct || {};
        const fin = s.final;
        const rh = Math.min(6, 94 / (s.subjects.length + 8)).toFixed(2);
        // shown only when attendance is switched on AND something was actually recorded
        const showAtt = ATT && ex.some((e) => d(e) && (e.present || e.absent));
        const longest = Math.max(
          17,
          ...s.subjects.map((x) => String(x.name).length),
        );
        const labelWidth = Math.min(28, Math.max(17, longest * 1.1)).toFixed(1);
        const gradeCell = (e) => {
          const result = examinationGrade(e, rules);
          return `<td colspan="2" class="gr-rm">${result ? `<b>${esc(result.grade)}</b><span>${esc(result.remark)}</span>` : ""}</td>`;
        };
        const editor =
          me.role === "admin"
            ? `<details class="gs-editor"><summary>Edit yearly evaluation for ${esc(s.student.name)}</summary>
          <form data-evaluation-editor data-index="${index}" data-student="${esc(s.student.id)}" data-session="${esc(s.session_id)}">
            ${COND.map(
              ([key, label]) => `<label>${label}<select name="${key}">
              ${[
                ["", "Blank"],
                ["O", "O — Outstanding"],
                ["S", "S — Satisfactory"],
                ["N", "N — Need Improvement"],
              ]
                .map(
                  ([value, caption]) =>
                    `<option value="${value}" ${cond[key] === value ? "selected" : ""}>${caption}</option>`,
                )
                .join("")}
            </select></label>`,
            ).join("")}
            <button type="submit">Save evaluation</button><span role="status"></span>
          </form>
        </details>`
            : "";
        return `${editor}<section class="page gs" data-sheet-index="${index}" style="--rh:${rh}mm">
      <div class="frame"></div>
      <img class="wm" src="${ROOT}bcc-assets/logo.png" alt="" aria-hidden="true">
      <div class="inner"><div class="title">BRILLIANT COACHING CENTRE</div>
      <div class="cols">
        <div class="tw"><table>
          <colgroup><col style="width:${labelWidth}%">${row(() => "<col><col>")}</colgroup>
          <tr><th class="nv">Exams</th>${row((e) => `<th class="nv exn" colspan="2">${esc(e.name)}</th>`)}</tr>
          <tr><th class="gr">Subjects</th>${row(() => '<th class="gr">F.M</th><th class="gr">O.M</th>')}</tr>
          ${subjectRows}
          <tr><td class="tt">Total</td>${row((e) => `<td class="pl v">${d(e) ? num(e.fm) : ""}</td><td class="pl v">${d(e) ? num(e.om) : ""}</td>`)}</tr>
          <tr><td class="tt">Percentage</td>${row((e) => `<td colspan="2" class="pl v">${d(e) ? num(e.pct) + "%" : ""}</td>`)}</tr>
          <tr><td class="tt">Rank</td>${row((e) => `<td colspan="2" class="pl v">${d(e) ? e.rank : ""}</td>`)}</tr>
          ${
            showAtt
              ? `<tr><td class="tt" rowspan="2">Attendance</td>${row(() => '<td class="gr">Present</td><td class="gr">Absent</td>')}</tr>
          <tr>${row((e) => `<td class="v">${d(e) ? e.present : ""}</td><td class="v">${d(e) ? e.absent : ""}</td>`)}</tr>`
              : ""
          }
          <tr><td class="lb">Grade &amp; Remarks</td>${row(gradeCell)}</tr>
          <tr><td class="lb" style="height:calc(var(--rh) * 1.8)">Guardian Signature</td>${row(() => '<td colspan="2"></td>')}</tr>
        </table></div>
      <div class="side">
        ${`<table><tr><th class="nv" colspan="2" style="height:9mm">Yearly Result</th></tr><tr><th class="gr" style="text-align:left">Attitude &amp; Engagement</th><th class="gr" style="width:22%">Grade</th></tr>
          ${COND.map(([k, l]) => `<tr><td class="lb" style="height:7mm">${l}</td><td class="val" data-evaluation="${k}">${esc(["O", "S", "N"].includes(cond[k]) ? cond[k] : "")}</td></tr>`).join("")}</table>
        <div class="legend"><b>Legend:</b><br>(O - Outstanding),<br>(S - Satisfactory),<br>(N - Need Improvement)</div>`}
        <table><tr><th class="nv" style="height:9mm">Final Result</th></tr>
          <tr><th class="gr">Final Total Marks</th></tr><tr><td class="val big">${fin ? `${num(fin.total_om)} / ${num(fin.total_fm)}` : ""}</td></tr>
          <tr><th class="gr">Final Total Percentage</th></tr><tr><td class="val big">${fin ? num(fin.pct) + "%" : ""}</td></tr>
          <tr><th class="gr">Final Rank</th></tr><tr><td class="val big">${fin ? fin.rank : ""}</td></tr></table>
      </div>
        <div class="pol"><h4>GRADING SCALE &amp; POLICY</h4><p>Grades are awarded on the overall percentage obtained in each examination. &nbsp;F.M = Full Marks, &nbsp;O.M = Obtained Marks.</p>
          <table class="scale"><tr><td class="g" rowspan="2" style="width:17%">Grades</td><td>A+ = 90 - 100%</td><td>B = 70 - Below 80%</td><td>D = 45 - Below 60%</td><td class="g" style="background:#fff59d;color:#1b1464" rowspan="2">F = Below 30%</td></tr>
          <tr><td>A &nbsp;= 80 - Below 90%</td><td>C = 60 - Below 70%</td><td>E = 30 - Below 45%</td></tr></table></div>
        <div class="sign"><div class="principal-signature"><div class="signature-space">${signature}</div><div class="signature-label">Signature of Principal</div></div></div>
        <div class="stu"><span>Student</span><span>–</span><span>${esc(s.student.name)}</span><span>Roll Number</span><span>–</span><span>${esc(s.student.roll || "–")}</span><span>Session</span><span>–</span><span>${esc(s.session)}</span></div>
      </div></div>
    </section>`;
      })
      .join("");
  },
  ["student", "teacher", "admin", "parent"],
);

for (const form of document.querySelectorAll("[data-evaluation-editor]")) {
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = form.querySelector("button");
    const status = form.querySelector('[role="status"]');
    const fields = new FormData(form);
    const evaluations = Object.fromEntries(
      COND.map(([key]) => [key, fields.get(key) || null]),
    );
    button.disabled = true;
    status.textContent = "Saving…";
    try {
      const saved = await fn("saveYearlyEvaluation", {
        student_id: form.dataset.student,
        session_id: form.dataset.session,
        evaluations,
      });
      const sheet = document.querySelector(
        `[data-sheet-index="${form.dataset.index}"]`,
      );
      for (const [key] of COND) {
        sheet.querySelector(`[data-evaluation="${key}"]`).textContent =
          saved.evaluations[key] || "";
      }
      status.textContent = "Saved.";
    } catch (error) {
      status.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
}

for (const img of document.querySelectorAll(".signature-space img")) {
  const removeImage = () => img.remove();
  if (img.complete && img.naturalWidth === 0) removeImage();
  else img.addEventListener("error", removeImage, { once: true });
}
