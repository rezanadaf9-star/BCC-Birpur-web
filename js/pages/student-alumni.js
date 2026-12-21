import { mountShell } from "../shared/shell.js";
import { rows as qrows, col, query, where, orderBy } from "../core/db.js";
import { call } from "../core/firebase-client.js";
import { esc, empty, skeleton, whenNearViewport } from "../shared/ui.js";
import {
  ALUMNI_ORDER,
  ALUMNI_TYPES,
  typeKey,
  typeOf,
} from "../data/alumni-types.js";
const { content } = await mountShell({
  role: "student",
  active: "alumni.html",
  title: "Alumni Network",
  subtitle: "Where our students go next",
});
content.innerHTML = skeleton(4);
let data;
try {
  data = await qrows(
    query(
      col("alumni"),
      where("is_published", "==", true),
      orderBy("batch_year", "desc"),
      orderBy("name"),
    ),
  );
} catch (error) {
  content.innerHTML = `<section class="card">${empty("fa-triangle-exclamation", "Could not load alumni. Check your connection and refresh.")}</section>`;
  throw error;
}
// Fixed category priority (CA, IITian, AIIMS, NEET, NITian, UPSC, Legal, AMU, JMI, Founder, Engineer last). Within a category: newest batch first.
const rank = (a) => ALUMNI_ORDER.indexOf(typeKey(a));
const list = [...(data || [])].sort(
  (a, b) =>
    rank(a) - rank(b) ||
    String(b.batch_year || "").localeCompare(String(a.batch_year || "")) ||
    String(a.name).localeCompare(String(b.name)),
);
const card = (a) => {
  const t = typeOf(a);
  const photo = `<div class="photo-ph"${a.photo_path ? ` data-alumni-photo="${esc(a.id)}" data-photo-alt="${esc(a.name)}"` : ""}><span>${esc((a.name || "?").trim()[0] || "?")}</span></div>`;
  const spec = a.qualification || a.speciality || t.quals[0];
  const hasStory = a.story || a.journey || a.personal_message || a.message;
  return `<article class="alumni-card ${t.cls}">
        <div class="photo-wrap">${photo}<span class="photo-label">BCC ALUMNI</span>
            <div class="achievement-medal"><i class="fa-solid ${t.medalIcon}"></i><small>${esc(t.medalText)}</small></div></div>
        <div class="card-body">
            <div class="career-row"><span>${esc(t.career)}</span><b>${esc(t.badge)}</b></div>
            <h3>${esc(a.name)}</h3>
            <p class="batch">${a.batch_year ? "Batch " + esc(a.batch_year) : ""}</p>
            <div class="speciality"><div class="speciality-icon"><i class="fa-solid ${t.specIcon}"></i></div><div><small>SPECIALITY</small><strong>${esc(spec)}</strong></div></div>
            ${hasStory ? `<button class="story-btn" data-story="${esc(a.id)}"><span>Read Story</span><i class="fa-solid fa-arrow-right"></i></button>` : ""}
        </div></article>`;
};
content.innerHTML = `<div class="alumni-page">
  <section class="alumni-intro">
    <div class="intro-copy"><span class="section-label alumni-heading-badge">BCC Alumni</span>
      <h2>They came as students.<br><span>They left a story.</span></h2>
      <p>Every alumni has a different destination. Some become doctors, some engineers, some chartered accountant, some professionals, scholars and civil servants. Their achievement is the speciality of their story.</p></div>
    <div class="intro-orbit"><div class="orbit-ring ring-one"></div><div class="orbit-ring ring-two"></div>
      <div class="orbit-core"><i class="fa-solid fa-graduation-cap"></i></div>
      <span class="orbit-dot dot-one"><i class="fa-solid fa-flask"></i></span><span class="orbit-dot dot-two"><i class="fa-solid fa-laptop-code"></i></span>
      <span class="orbit-dot dot-three"><i class="fa-solid fa-scale-balanced"></i></span><span class="orbit-dot dot-four"><i class="fa-solid fa-stethoscope"></i></span></div>
  </section>
  <section class="section-heading"><div><span class="section-kicker">BEYOND THE CLASSROOM</span><h2>Our Alumni</h2>
    <p>Real faces. Real journeys. A speciality that makes every alumni different.</p></div>
    <div class="legend"><span><i></i> Achievement</span><span><i></i> Career</span></div></section>
  ${list.length ? `<section class="alumni-grid">${list.map(card).join("")}</section>` : `<section class="card">${empty("fa-user-graduate", "Alumni stories will appear here.")}</section>`}
  <section class="legacy-banner"><div class="legacy-icon"><i class="fa-solid fa-trophy"></i></div>
    <div><span class="section-kicker">THE BCC LEGACY</span><h2>Every achievement becomes someone else's inspiration.</h2>
    <p>Today’s alumni can become tomorrow’s motivation for the next BCCian.</p></div><div class="legacy-stars">★★★★★</div></section>
  <div class="story-modal" id="storyModal" aria-hidden="true" role="dialog" aria-modal="true" aria-labelledby="modalTitle">
    <div class="modal-backdrop" data-close-modal></div>
    <div class="modal-box"><button class="modal-close" data-close-modal aria-label="Close story"><i class="fa-solid fa-xmark"></i></button>
      <div class="modal-icon"><i id="modalIcon" class="fa-solid fa-user-graduate"></i></div>
      <span class="section-kicker">ALUMNI STORY</span><h2 id="modalTitle">Alumni Story</h2>
      <div class="modal-story-content" id="modalStoryContent"></div></div></div>
</div>`;

for (const placeholder of content.querySelectorAll("[data-alumni-photo]")) {
  whenNearViewport(placeholder, async () => {
    try {
      const image = await call("readAlumniPhoto", {
        id: placeholder.dataset.alumniPhoto,
      });
      if (
        !placeholder.isConnected ||
        ![
          "image/png",
          "image/jpeg",
          "image/gif",
          "image/webp",
          "image/avif",
        ].includes(image?.contentType) ||
        !/^[A-Za-z0-9+/=]+$/.test(image.base64 || "")
      )
        return;
      const img = new Image();
      img.alt = placeholder.dataset.photoAlt;
      img.decoding = "async";
      img.src = `data:${image.contentType};base64,${image.base64}`;
      placeholder.replaceWith(img);
    } catch {
      /* Keep the initials when an image is unavailable. */
    }
  });
}

// Read Story popup (original zip1 behaviour): story paragraphs, then the highlighted personal message. Text only, always escaped.
const modal = content.querySelector("#storyModal");
const modalLayer = document.createElement("div");
modalLayer.className = "alumni-page";
modalLayer.append(modal);
document.body.append(modalLayer);
const close = () => {
  modal.classList.remove("open");
  modal.setAttribute("aria-hidden", "true");
  document.body.classList.remove("modal-open");
};
content.querySelectorAll("[data-story]").forEach(
  (b) =>
    (b.onclick = () => {
      const a = list.find((x) => x.id === b.dataset.story);
      if (!a) return;
      const t = typeOf(a);
      const para = (txt) =>
        txt ? `<p>${esc(txt).replace(/\n/g, "<br>")}</p>` : "";
      modal.querySelector("#modalTitle").textContent = `${a.name}`;
      modal.querySelector("#modalIcon").className = `fa-solid ${t.medalIcon}`;
      modal.querySelector("#modalStoryContent").innerHTML =
        para(a.story) +
        para(a.journey) +
        (a.personal_message || a.message
          ? `<p class="story-highlight">${esc(a.personal_message || a.message).replace(/\n/g, "<br>")}</p>`
          : "");
      modal.classList.add("open");
      modal.setAttribute("aria-hidden", "false");
      document.body.classList.add("modal-open");
    }),
);
modal
  .querySelectorAll("[data-close-modal]")
  .forEach((el) => el.addEventListener("click", close));
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") close();
});
