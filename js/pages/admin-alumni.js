import { fn } from "../shared/api.js";
import { mountShell } from "../shared/shell.js";
import {
  db,
  doc,
  addDoc,
  setDoc,
  deleteDoc,
  rows as qrows,
  col,
  query,
  orderBy,
} from "../core/db.js";
import {
  compressImage,
  encodePhoto,
  removeFile,
  signed,
} from "../core/storage.js";
import { formModal } from "../shared/forms.js";
import { ALUMNI_TYPES, ALUMNI_ORDER, typeKey } from "../data/alumni-types.js";
import {
  $,
  $$,
  esc,
  toast,
  empty,
  skeleton,
  whenNearViewport,
} from "../shared/ui.js";
const { content } = await mountShell({
  role: "admin",
  active: "alumni.html",
  title: "Alumni",
  subtitle: "Pick a type, enter the details",
});
content.innerHTML = `<section class="card"><div class="card-head"><h3>Alumni</h3><button class="btn y" id="add"><i class="fa-solid fa-plus"></i>Add alumnus</button></div><div id="list">${skeleton(3)}</div></section>`;
let stopPhotos = [];
let loadVersion = 0;
async function load() {
  const version = ++loadVersion;
  let data;
  try {
    data = (
      await qrows(
        query(col("alumni"), orderBy("batch_year", "desc"), orderBy("name")),
      )
    ).sort(
      (x, y) =>
        ALUMNI_ORDER.indexOf(typeKey(x)) - ALUMNI_ORDER.indexOf(typeKey(y)),
    );
  } catch {
    if (version === loadVersion) {
      stopPhotos.forEach((stop) => stop());
      $("#list").innerHTML =
        `${empty("fa-wifi", "Could not load alumni.")}<button class="btn ghost" id="retryAlumni">Try again</button>`;
      $("#retryAlumni").onclick = load;
    }
    return;
  }
  if (version !== loadVersion) return;
  stopPhotos.forEach((stop) => stop());
  $("#list").innerHTML = (data || []).length
    ? `<div class="table-wrap"><table class="t"><thead><tr><th>Name</th><th>Category</th><th>Batch</th><th>Qualification</th><th>Shown</th><th></th></tr></thead><tbody>${data.map((a) => `<tr><td><div style="display:flex;gap:10px;align-items:center"><span class="avatar"${a.photo_path ? ` data-alumni-avatar="${esc(a.photo_path)}"` : ""}>${esc(a.name?.[0] || "?")}</span>${esc(a.name)}</div></td><td><i class="fa-solid ${esc(a.icon || "fa-graduation-cap")}"></i> ${esc(a.category)}</td><td>${esc(a.batch_year || "")}</td><td>${esc(a.qualification || a.achievement || "")}</td><td><span class="tag ${a.is_published ? "g" : "o"}">${a.is_published ? "Yes" : "No"}</span></td><td style="white-space:nowrap"><button class="btn sm ${a.is_published ? "ghost" : "green"}" data-pb="${a.id}">${a.is_published ? "Unpublish" : "Publish"}</button> <button class="btn ghost sm" data-e="${a.id}">Edit</button> <button class="btn red sm" data-d="${a.id}">Delete</button></td></tr>`).join("")}</tbody></table></div>`
    : empty("fa-user-graduate", "No alumni yet.");
  stopPhotos = $$("#list [data-alumni-avatar]").map((avatar) =>
    whenNearViewport(avatar, async () => {
      const url = await signed(
        avatar.dataset.alumniAvatar,
        3600,
        "alumni-photos",
      ).catch(() => null);
      if (!url || !avatar.isConnected) return;
      const image = new Image();
      image.className = "avatar";
      image.alt = "";
      image.src = url;
      avatar.replaceWith(image);
    }),
  );
  $$("[data-pb]").forEach(
    (b) =>
      (b.onclick = async () => {
        const a = data.find((x) => x.id === b.dataset.pb);
        try {
          await setDoc(
            doc(db, "alumni", a.id),
            { is_published: !a.is_published },
            { merge: true },
          );
          toast(
            a.is_published
              ? "Hidden from students."
              : "Now visible to students.",
            "ok",
          );
          load();
        } catch (error) {
          toast(error.message, "err");
        }
      }),
  );
  $$("[data-d]").forEach(
    (b) =>
      (b.onclick = async () => {
        if (confirm("Delete?")) {
          const a = data.find((x) => x.id === b.dataset.d);
          await deleteDoc(doc(db, "alumni", b.dataset.d));
          if (a?.photo_path) removeFile("alumni-photos", a.photo_path);
          load();
        }
      }),
  );
  $$("[data-e]").forEach(
    (b) => (b.onclick = () => form(data.find((x) => x.id === b.dataset.e))),
  );
}
const TYPE_OPTS = ALUMNI_ORDER.map((k) => [k, ALUMNI_TYPES[k].label]);
const form = (a = {}) => {
  const t0 = typeKey(a.alumni_type || a.category ? a : { alumni_type: "ca" });
  const T = (k) => ALUMNI_TYPES[k] || ALUMNI_TYPES.engineer;
  const m = formModal({
    title: a.id ? "Edit alumnus" : "Add alumnus",
    intro:
      "Choose the type. The card style, icon, title and qualification list fill in automatically.",
    fields: [
      {
        id: "type",
        label: "Alumni type",
        type: "select",
        value: a.id ? t0 : "ca",
        options: TYPE_OPTS,
        required: true,
      },
      {
        id: "name",
        label: "Full name",
        placeholder: "e.g. Khursheed K",
        value: a.name,
        required: true,
      },
      {
        id: "by",
        label: "Batch year",
        placeholder: "e.g. 2019",
        value: a.batch_year,
        half: true,
        required: true,
      },
      {
        id: "qual",
        label: "Qualification / specialty",
        type: "select",
        value: a.qualification || a.speciality,
        options: T(t0).quals.map((q) => [q, q]),
        half: true,
      },
      {
        id: "story",
        label: "Story 1: alumnus story",
        type: "textarea",
        value: a.story,
        placeholder: T(t0).story1,
      },
      {
        id: "journey",
        label: "Story 2: personal message and advice",
        type: "textarea",
        value: a.journey,
        placeholder: T(t0).story2,
      },
      {
        id: "pmsg",
        label: "Story 3: additional achievement or message",
        type: "textarea",
        value: a.personal_message || a.message,
        placeholder: T(t0).story3,
      },
      { id: "ph", label: "Profile photo", type: "file", accept: "image/*" },
      {
        id: "pub",
        label: "Show to students",
        type: "checkbox",
        value: a.is_published ?? true,
      },
    ],
    onSubmit: async (v, mm) => {
      const t = T(v.type);
      let path = a.photo_path || null;
      if (v.ph) {
        const old = path;
        path = (
          await fn("uploadAlumniPhoto", {
            image_b64: await encodePhoto(await compressImage(v.ph, 600)),
          })
        ).path;
        if (old) removeFile("alumni-photos", old);
      }
      const row = {
        name: v.name,
        alumni_type: v.type,
        category: t.label, // derived from the type, never typed by hand
        icon: t.medalIcon,
        batch_year: v.by || null,
        qualification: v.qual || t.quals[0],
        story: v.story || null,
        journey: v.journey || null,
        personal_message: v.pmsg || null,
        message: v.pmsg || null,
        photo_path: path,
        is_published: v.pub,
      };
      if (a.id) await setDoc(doc(db, "alumni", a.id), row, { merge: true });
      else
        await addDoc(col("alumni"), {
          ...row,
          created_at: new Date().toISOString(),
        });
      mm.remove();
      load();
    },
  });
  // Changing the type swaps the qualification choices and the guide text inside the three story fields.
  m.querySelector("#f_type").onchange = (e) => {
    const t = T(e.target.value);
    m.querySelector("#f_qual").innerHTML = t.quals
      .map((q) => `<option>${esc(q)}</option>`)
      .join("");
    m.querySelector("#f_story").placeholder = t.story1;
    m.querySelector("#f_journey").placeholder = t.story2;
    m.querySelector("#f_pmsg").placeholder = t.story3;
  };
  return m;
};
$("#add").onclick = () => form();
load();
