import { photo } from "../core/storage.js";

// Chat screen in the style of WhatsApp / Instagram direct messages, in the BCC colours: header with the group name, day separators,
// grouped bubbles (own messages on the right), avatars + names for others, role badge for teachers/admins, time inside each bubble,
// a growing message box (Enter sends, Shift+Enter = new line), a round send button and a "jump to latest" button. Text is always escaped.
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const dayKey = (d) =>
  d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const dayLabel = (d) => {
  const k = dayKey(d),
    now = new Date();
  if (k === dayKey(now)) return "Today";
  if (k === dayKey(new Date(now - 864e5))) return "Yesterday";
  return d.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
};
const time = (d) =>
  d
    .toLocaleTimeString("en-IN", {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
      timeZone: "Asia/Kolkata",
    })
    .toLowerCase();
const COLORS = [
  "#7b3fa0",
  "#0b7a8a",
  "#b25e09",
  "#2a6bb5",
  "#a0305f",
  "#3d7a2a",
];
const color = (id) =>
  COLORS[
    [...String(id)].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length
  ];
export function chatMarkup({ title, sub, icon = "fa-users" }) {
  return `<section class="chat" aria-label="${esc(title)}">
  <header class="chat-head"><span class="chat-ava"><i class="fa-solid ${icon}"></i></span><div><b>${esc(title)}</b><small>${esc(sub || "")}</small></div></header>
  <div class="chat-body" id="chatBody" role="log" aria-live="polite"></div>
  <button class="chat-jump" id="chatJump" type="button" aria-label="Jump to latest" hidden><i class="fa-solid fa-chevron-down"></i></button>
  <footer class="chat-input"><textarea id="chatBox" rows="1" maxlength="600" placeholder="Message" aria-label="Write a message"></textarea><button class="chat-send" id="chatSend" type="button" aria-label="Send" disabled><i class="fa-solid fa-paper-plane"></i></button></footer>
</section>`;
}
const avatarCaches = new WeakMap();

export function drawChat(root, rows, meId) {
  const body = root.querySelector("#chatBody"),
    atEnd = body.scrollHeight - body.scrollTop - body.clientHeight < 80;
  const avatars = avatarCaches.get(root) || new Map();
  avatarCaches.set(root, avatars);
  let html = "",
    lastDay = "",
    lastUser = "",
    lastTime = 0;
  rows.forEach((m, index) => {
    const d = new Date(m.created_at),
      k = dayKey(d),
      own = m.user_id === meId;
    if (k !== lastDay) {
      html += `<div class="chat-day"><span>${esc(dayLabel(d))}</span></div>`;
      lastDay = k;
      lastUser = "";
    }
    const first = m.user_id !== lastUser || d - lastTime > 5 * 60000;
    const staff = m.author_role && m.author_role !== "student";
    html += `<div class="chat-row ${own ? "own" : "them"}${first ? " first" : ""}">
          ${!own ? (first ? `<span class="chat-av" data-avatar-row="${index}" style="background:${color(m.user_id)}">${esc((m.author_name || "?").trim()[0] || "?")}</span>` : '<span class="chat-av ghost"></span>') : ""}
          <div class="chat-bub">${!own && first ? `<span class="chat-name" style="color:${color(m.user_id)}">${esc(m.author_name)}${staff ? ` <em>${esc(m.author_role)}</em>` : ""}</span>` : ""}<span class="chat-text">${esc(m.body)}</span><span class="chat-time">${esc(time(d))}</span></div></div>`;
    lastUser = m.user_id;
    lastTime = d;
  });
  body.innerHTML =
    html ||
    '<div class="chat-empty"><i class="fa-regular fa-comments"></i><p>No messages yet.<br>Say hello to start the conversation.</p></div>';
  body.querySelectorAll("[data-avatar-row]").forEach(async (avatar) => {
    const message = rows[Number(avatar.dataset.avatarRow)];
    const id = String(message.user_id || "");
    const candidates = [
      message.author_photo_path,
      /^[A-Za-z0-9_-]+$/.test(id) ? id + ".jpg" : null,
    ];
    const path = candidates.find(
      (value) => typeof value === "string" && value.length,
    );
    if (!path) return;
    if (!avatars.has(path))
      avatars.set(
        path,
        photo(path).catch(() => null),
      );
    const url = await avatars.get(path);
    if (!url || !avatar.isConnected) return;
    const picture = document.createElement("img");
    picture.alt = "";
    picture.src = url;
    avatar.replaceChildren(picture);
  });
  if (atEnd || !body.dataset.ready) {
    body.scrollTop = body.scrollHeight;
    body.dataset.ready = "1";
  }
}
export function wireChat(root, send) {
  const box = root.querySelector("#chatBox"),
    btn = root.querySelector("#chatSend"),
    body = root.querySelector("#chatBody"),
    jump = root.querySelector("#chatJump");
  const grow = () => {
    box.style.height = "auto";
    box.style.height = Math.min(box.scrollHeight, 130) + "px";
    btn.disabled = !box.value.trim();
  };
  const go = async () => {
    const text = box.value.trim();
    if (!text) return;
    box.value = "";
    grow();
    try {
      await send(text);
    } catch (e) {
      if (!box.value) box.value = text;
      grow();
      throw e;
    }
    body.scrollTop = body.scrollHeight;
  };
  box.addEventListener("input", grow);
  box.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      go().catch(() => {});
    }
  });
  btn.addEventListener("click", () => go().catch(() => {}));
  body.addEventListener("scroll", () => {
    jump.hidden = body.scrollHeight - body.scrollTop - body.clientHeight < 160;
  });
  jump.addEventListener("click", () => {
    body.scrollTo({
      top: body.scrollHeight,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
    });
  });
}
