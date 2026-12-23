import { showPhotoReminder } from "../shared/photo-reminder.js";
import { mountShell } from "../shared/shell.js";
import { listTeachers } from "../data/people.js";
import { admin, genPassword, activeClasses } from "../shared/api.js";
import { formModal } from "../shared/forms.js";
import { showCredentials } from "../shared/credentials.js";
import { $, $$, esc, modal, toast, empty, skeleton } from "../shared/ui.js";
const { content } = await mountShell({
  role: "admin",
  active: "teachers.html",
  title: "Teachers",
  subtitle: "Accounts, classes and permissions",
});
content.innerHTML = `<section class="card"><div class="card-head"><h3>Teacher accounts (logins)</h3><button class="btn y" id="add"><i class="fa-solid fa-plus"></i>Add teacher</button></div><div id="list">${skeleton(3)}</div></section>`;
const classes = await activeClasses();
/** Per-class assignment editor: assigned / class teacher / may declare results */
const assignHtml = (cur) =>
  `<div style="display:grid;gap:6px">${classes
    .map((c) => {
      const a = cur.find((x) => x.class_no === c.class_no);
      return `<div style="display:grid;grid-template-columns:1.2fr 1fr 1fr 1fr;gap:6px;align-items:center;font-size:13.5px"><b>${esc(c.label)}</b>
  <label><input type="checkbox" data-a="${c.class_no}" ${a ? "checked" : ""}> Assigned</label><label><input type="checkbox" data-ct="${c.class_no}" ${a?.is_class_teacher ? "checked" : ""}> Class teacher</label><label><input type="checkbox" data-d="${c.class_no}" ${a?.can_declare_results ? "checked" : ""}> Declare results</label></div>`;
    })
    .join("")}</div>`;
const readAssign = (root) =>
  classes
    .filter((c) => root.querySelector(`[data-a="${c.class_no}"]`).checked)
    .map((c) => ({
      class_no: c.class_no,
      is_class_teacher: root.querySelector(`[data-ct="${c.class_no}"]`).checked,
      can_declare_results: root.querySelector(`[data-d="${c.class_no}"]`)
        .checked,
    }));
async function load() {
  const t = await listTeachers(),
    a = t.flatMap((x) =>
      (x.teacher?.assignments || []).map((y) => ({ ...y, teacher_id: x.id })),
    );
  $("#list").innerHTML = (t || []).length
    ? `<div class="table-wrap"><table class="t"><thead><tr><th>Name</th><th>Email (login)</th><th>Classes</th><th>Status</th><th></th></tr></thead><tbody>${t
        .map((x) => {
          const mine = (a || []).filter((y) => y.teacher_id === x.id);
          return `<tr><td>${esc(x.full_name)}</td><td>${esc(x.login_id)}</td><td>${mine.map((y) => `<span class="tag ${y.is_class_teacher ? "y" : ""}">${y.class_no > 0 ? y.class_no : { "-3": "Nursery", "-2": "LKG", "-1": "UKG" }[y.class_no]}${y.can_declare_results ? " ✓" : ""}</span>`).join(" ") || "—"}</td>
    <td><span class="tag ${x.is_active ? "g" : "o"}">${x.is_active ? "Active" : "Paused"}</span></td><td style="white-space:nowrap"><button class="btn ghost sm" data-c="${x.id}">Classes</button> <button class="btn ghost sm" data-s15="${x.id}">BCC 15</button> <button class="btn ghost sm" data-r="${x.id}">Reset password</button> <button class="btn sm ${x.is_active ? "red" : "green"}" data-s="${x.id}">${x.is_active ? "Deactivate" : "Activate"}</button></td></tr>`;
        })
        .join("")}</tbody></table></div>`
    : empty("fa-chalkboard-user", "No teachers yet.");
  $$("[data-c]").forEach(
    (b) =>
      (b.onclick = () => {
        const x = t.find((y) => y.id === b.dataset.c),
          m = modal(
            `<h3>Classes for ${esc(x.full_name)}</h3>${assignHtml((a || []).filter((y) => y.teacher_id === x.id))}<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px"><button class="btn ghost" data-x>Cancel</button><button class="btn y" data-ok>Save</button></div>`,
          );
        m.querySelector("[data-x]").onclick = () => m.remove();
        m.querySelector("[data-ok]").onclick = async () => {
          try {
            await admin({
              action: "set-teacher-classes",
              user_id: x.id,
              assignments: readAssign(m),
            });
            m.remove();
            toast(
              "Saved. This teacher will need to sign in again for the new classes to apply.",
              "ok",
            );
            load();
          } catch (e) {
            toast(e.message, "err");
          }
        };
      }),
  );
  $$("[data-s15]").forEach(
    (button) =>
      (button.onclick = () => {
        const teacher = t.find((row) => row.id === button.dataset.s15);
        const permissions = [
          ["roster", "View programme roster"],
          ["read_chat", "Read chat"],
          ["post_chat", "Post to chat"],
          ["read_materials", "View materials"],
          ["publish", "Upload and publish materials"],
          ["meetings", "Join programme meetings"],
          ["manage_meetings", "Manage explicitly delegated meetings"],
        ];
        const dialog =
          modal(`<h3>BCC 15 permissions for ${esc(teacher.full_name)}</h3>
            ${permissions.map(([key, label]) => `<p><label><input type="checkbox" data-permission="${key}" ${teacher.teacher?.super15?.[key] === true ? "checked" : ""}> ${label}</label></p>`).join("")}
            <button class="btn ghost" data-cancel>Cancel</button> <button class="btn y" data-save>Save</button>`);
        dialog.querySelector("[data-cancel]").onclick = () => dialog.remove();
        dialog.querySelector("[data-save]").onclick = async () => {
          const grants = Object.fromEntries(
            permissions.map(([key]) => [
              key,
              dialog.querySelector(`[data-permission="${key}"]`).checked,
            ]),
          );
          try {
            await admin({
              action: "set-super15-grants",
              user_id: teacher.id,
              grants,
            });
            dialog.remove();
            toast("Programme permissions saved.", "ok");
            load();
          } catch (e) {
            toast(e.message, "err");
          }
        };
      }),
  );
  $$("[data-r]").forEach(
    (b) =>
      (b.onclick = async () => {
        const x = t.find((y) => y.id === b.dataset.r);
        if (!confirm(`Reset password for ${x.full_name}?`)) return;
        try {
          const r = await admin({ action: "reset-password", user_id: x.id });
          showCredentials("Password reset", [
            ["Name", x.full_name],
            ["Login (email)", r.login_id],
            ["New password", r.password],
          ]);
        } catch (e) {
          toast(e.message, "err");
        }
      }),
  );
  $$("[data-s]").forEach(
    (b) =>
      (b.onclick = async () => {
        const x = t.find((y) => y.id === b.dataset.s);
        try {
          await admin({
            action: "set-status",
            user_id: x.id,
            is_active: !x.is_active,
          });
          toast("Updated.", "ok");
          load();
        } catch (e) {
          toast(e.message, "err");
        }
      }),
  );
}
$("#add").onclick = () => {
  if (!classes.length)
    return toast("Activate at least one class first.", "err");
  const m = formModal({
    title: "Add teacher",
    submitLabel: "Create account",
    fields: [
      {
        id: "full_name",
        label: "Full name",
        placeholder: "e.g. Zaki Quasmi",
        required: true,
      },
      {
        id: "email",
        label: "Email (this is their login)",
        type: "email",
        required: true,
        half: true,
      },
      {
        id: "password",
        label: "Password",
        value: genPassword(),
        required: true,
        half: true,
        hint: "At least 8 characters",
      },
      { id: "phone", label: "Phone", half: true },
      { id: "qualification", label: "Qualification", half: true },
      { id: "subjects", label: "Subjects they teach" },
    ],
    onSubmit: async (v, mm) => {
      const assignments = readAssign(mm);
      if (!assignments.length) throw new Error("Select at least one class.");
      const r = await admin({
        type: "teacher",
        full_name: v.full_name,
        email: v.email,
        password: v.password,
        phone: v.phone,
        qualification: v.qualification,
        subjects: v.subjects,
        assignments,
      });
      mm.remove();
      load();
      showPhotoReminder("teacher");
      showCredentials("Teacher created", [
        ["Name", r.full_name],
        ["Login (email)", r.email],
        ["Password", r.password],
      ]);
    },
  });
  m.querySelector(".ferr").insertAdjacentHTML(
    "beforebegin",
    `<div style="grid-column:1/-1;margin-top:12px"><label class="f">Classes</label>${assignHtml([])}</div>`,
  );
};
load();
