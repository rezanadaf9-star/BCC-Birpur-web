import { esc, initials } from "./ui.js";

const num = (value) => Math.round(Number(value) * 100) / 100;

// Left to right: 2nd, 1st, 3rd. Each entry is [index in the sorted list, rank].
const SLOTS = [
  [1, 2],
  [0, 1],
  [2, 3],
];

/**
 * Top-three podium. items: [{ name, pct, score, me, avatar (html, optional) }] sorted by rank.
 * The look (flat steps, ring around the photo, crown for first place) lives in css/components.css (.podium).
 */
export const podium = (items) =>
  `<div class="podium">${SLOTS.map(([index, rank]) => {
    const student = items[index];
    if (!student) return "<div></div>";
    const avatar =
      student.avatar ||
      `<span class="avatar">${esc(initials(student.name))}</span>`;
    const crown =
      rank === 1
        ? '<i class="fa-solid fa-crown pod-crown" aria-hidden="true"></i>'
        : "";
    const youTag = student.me ? ' <span class="tag y">YOU</span>' : "";
    return `<div class="pod pod-r${rank}">
        <div class="pod-who">
            <span class="pod-avatar">${crown}${avatar}</span>
            <b class="pod-name">${esc(student.name)}${youTag}</b>
            <span class="pod-score">${esc(student.score || "")} · ${num(student.pct)}%</span>
        </div>
        <div class="pod-step">${rank}</div>
    </div>`;
  }).join("")}</div>`;
