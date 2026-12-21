import { esc } from "./ui.js";

// Icon for a subject card, chosen from the subject name.
const SUBJECT_ICONS = [
  [/math/i, "fa-calculator"],
  [/physic/i, "fa-atom"],
  [/chem/i, "fa-vial"],
  [/bio/i, "fa-dna"],
  [/sci/i, "fa-flask"],
  [/social|history|geograph|civic|econom/i, "fa-landmark"],
  [/english/i, "fa-pen-nib"],
  [/hindi/i, "fa-language"],
  [/urdu|arabic|islam/i, "fa-book-quran"],
  [/comput/i, "fa-laptop-code"],
];
export const subjectIcon = (name) =>
  (SUBJECT_ICONS.find(([pattern]) => pattern.test(name)) || [
    null,
    "fa-book",
  ])[1];

/** Grid of subject cards: dark top with the icon, white bottom with the name and an arrow. */
export const subjectGrid = (subjects, hrefFor, kicker) =>
  `<div class="subject-grid">${subjects
    .map(
      (subject, index) => `
    <a class="subject-card" href="${hrefFor(subject)}">
        <div class="subject-top">
            <span class="subject-ico"><i class="fa-solid ${subjectIcon(subject.name)}"></i></span>
            <span class="subject-no">SUBJECT ${String(index + 1).padStart(2, "0")}</span>
        </div>
        <div class="subject-body">
            <span><small>${esc(kicker)}</small><b>${esc(subject.name)}</b></span>
            <i class="fa-solid fa-arrow-right"></i>
        </div>
    </a>`,
    )
    .join("")}</div>`;

/** One big hub card (lectures page): gradient top with a badge and icon, body with a title and a button. */
export const hubCard = ({ tone = "", badge, icon, kicker, title, action }) => `
    <div class="hub-card">
        <div class="hub-top ${tone}"><span class="hub-badge">${esc(badge)}</span><i class="fa-solid ${icon}"></i></div>
        <div class="hub-body">
            <span class="hub-kicker">${esc(kicker)}</span>
            <b class="hub-title">${esc(title)}</b>
            ${action || ""}
        </div>
    </div>`;
