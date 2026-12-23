// Animates the clicked button while its real writes are running.
// Success is shown only when every write resolved and no error toast appeared.
const ACTION =
  /save|update|add|create|admit|submit|publish|send|post|announce|upload|delete|remove|assign|approve|generate|pay|paid|mark|record|reset|promote|turn|pause|activate|adjust|declare|import|enrol|go live|download|sign out/i;
const STYLES = [
  // [pattern, animation, busy label, done label]
  [/delete|remove/i, "ring", "Deleting…", "Deleted"],
  [/sign out/i, "ring", "Signing out…", "Signed out"],
  [/save/i, "ring", "Saving…", "Saved"],
  [/send|publish|post|announce|upload|go live/i, "fly", "Sending…", "Sent"],
  [/download|generate|import|export/i, "bar", "Preparing…", "Done"],
  [/create|admit|add|enrol/i, "dots", "Creating…", "Created"],
  [/pay|paid|record/i, "fill", "Processing…", "Paid"],
  [/submit|mark|declare|approve/i, "fill", "Processing…", "Submitted"],
  [
    /update|turn|pause|activate|reset|adjust|promote|assign/i,
    "ring",
    "Updating…",
    "Updated",
  ],
  [/./, "ring", "Saving…", "Saved"],
];
const EXACT_DONE = {
  upload: "Uploaded",
  publish: "Published",
  add: "Added",
  download: "Downloaded",
  generate: "Generated",
};

let clicked = null;
let session = null;

const inBrowser = typeof document !== "undefined";
if (inBrowser) setUp();

function setUp() {
  const sheet = document.createElement("link");
  sheet.rel = "stylesheet";
  sheet.href = new URL("../../css/feedback.css", import.meta.url).href;
  document.head.append(sheet);
  listenForClicks();
  listenForToasts();
  listenForStudentWaits();
  addMuteButton();
}

const isMuted = () => localStorage.getItem("bcc-muted") === "1";
let audio;

function chime(notes, wave = "sine") {
  if (isMuted() || !audio) return;
  notes.forEach((frequency, index) => {
    const start = audio.currentTime + index * 0.09;
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    tone.type = wave;
    tone.frequency.value = frequency;
    volume.gain.setValueAtTime(0.07, start);
    volume.gain.exponentialRampToValueAtTime(0.001, start + 0.22);
    tone.connect(volume).connect(audio.destination);
    tone.start(start);
    tone.stop(start + 0.23);
  });
}

const SOUNDS = {
  Paid: [988, 1319, 1976],
  Created: [523, 659, 784, 1047],
  Deleted: [392, 294],
};

function listenForClicks() {
  document.addEventListener(
    "click",
    (event) => {
      const button = event.target.closest("button, .btn");
      if (!button) return;
      audio ||= window.AudioContext && new AudioContext();
      audio?.resume();
      const name =
        `${button.textContent} ${button.getAttribute("aria-label") || ""} ${"wordDownload" in button.dataset ? "download" : ""}`.trim();
      clicked = ACTION.test(name) ? { button, name, at: Date.now() } : null;
    },
    true,
  );
}

function styleFor(name) {
  const [, animation, busy, done] = STYLES.find(([pattern]) =>
    pattern.test(name),
  );
  const word = Object.keys(EXACT_DONE).find((key) =>
    name.toLowerCase().includes(key),
  );
  return {
    animation,
    busy,
    done: EXACT_DONE[word] || done,
    danger: /delete|remove/i.test(name),
  };
}

function paint(button, state, label) {
  button.dataset.fx = state;
  button.dataset.fxLabel = label;
  button.setAttribute("aria-busy", state === "busy");
}

// Widen a text button so the busy or result label fits with a margin on both sides.
function widen(button) {
  if (button.matches("[data-word-download], .lp-poster")) return;
  const content = [...button.querySelectorAll(".fx-result > *")];
  if (!content.length) return;
  const needed = content.reduce((sum, item) => sum + item.getBoundingClientRect().width, 36);
  if (needed <= button.offsetWidth) return;
  button.dataset.fxWide = "";
  button.style.minWidth = button.style.width = `${Math.ceil(needed)}px`;
}

// Busy text stays in place while each letter or dot jumps in turn.
function showWave(button, kind, label) {
  if (!["fly", "fill", "dots"].includes(kind)) return;
  const wave = document.createElement("span");
  wave.className = "fx-result fx-wave";
  wave.setAttribute("role", "status");
  wave.setAttribute("aria-label", label);
  // Comment Post and chat send show the word alone: no arrow, no dots.
  const plain =
    button.matches(".chat-send") || /^post$/i.test(button.textContent.trim());
  const text = plain
    ? label.replace("…", "")
    : kind === "dots" ? "●●●" : label.replace("…", "...");
  const characters = kind === "fly" && !plain ? ["➤", "\u00a0", ...text] : [...text];
  wave.innerHTML = characters
    .map(
      (character, index) =>
        `<i aria-hidden="true" style="--i:${index}">${character}</i>`,
    )
    .join("");
  button.append(wave);
  widen(button);
}

// Tick (or cross) with its label. Narrow buttons show the icon alone.
function showResult(button, label, failed) {
  button.querySelector(".fx-result")?.remove();
  const result = document.createElement("span");
  result.className = "fx-result";
  result.setAttribute("role", "status");
  result.setAttribute("aria-label", label);
  const path = failed ? "M6 6l12 12M18 6L6 18" : "M4 12.5l5 5L20 7";
  result.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path pathLength="1" d="${path}"/></svg><b>${label}</b>`;
  button.append(result);
  widen(button);
  const [icon, text] = result.children;
  const needed = icon.getBoundingClientRect().width + text.offsetWidth + 6;
  if (needed > button.clientWidth - 8) text.remove();
}

function clear(button) {
  button.querySelector(".fx-result")?.remove();
  if ("fxWide" in button.dataset) {
    button.style.minWidth = button.style.width = "";
    delete button.dataset.fxWide;
  }
  [
    "data-fx",
    "data-fx-label",
    "data-fx-kind",
    "data-fx-danger",
    "aria-busy",
  ].forEach((name) => button.removeAttribute(name));
}

function begin() {
  if (!clicked || Date.now() - clicked.at > 20000) return null;
  const { button, name } = clicked;
  clicked = null;
  const dialog = button.closest(".modal-bg");
  const next = {
    button,
    dialog,
    pending: 0,
    failed: false,
    closing: false,
    ...styleFor(name),
  };
  if (dialog) {
    next.close = dialog.remove.bind(dialog);
    dialog.remove = () => (next.closing = true);
  }
  button.dataset.fxKind = next.animation;
  if (next.danger) button.dataset.fxDanger = "";
  paint(button, "busy", next.busy);
  showWave(button, next.animation, next.busy);
  return next;
}

function confetti(button) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const box = button.getBoundingClientRect();
  for (let i = 0; i < 18; i++) {
    const piece = document.createElement("i");
    piece.className = "fx-confetti";
    piece.style.cssText = `left:${box.left + box.width / 2}px;top:${box.top}px;--x:${(Math.random() - 0.5) * 160}px;--y:${-20 - Math.random() * 70}px`;
    document.body.append(piece);
    setTimeout(() => piece.remove(), 900);
  }
}

function finish(current) {
  if (current.pending || session !== current) return;
  session = null;
  // Partly saved (the form closed, then an error): let the error message explain, with no "try again".
  if (current.failed && current.closing) {
    clear(current.button);
    current.close();
    return;
  }
  const { button, failed } = current;
  const label = failed ? "Failed. Try again" : current.done;
  let shown = button;
  // The page may have redrawn the button: report the result in a floating pill instead.
  if (!button.isConnected) {
    shown = document.createElement("div");
    shown.className = "btn fx-pill";
    shown.setAttribute("role", "status");
    document.body.append(shown);
  }
  paint(shown, failed ? "failed" : "done", label);
  showResult(shown, label, failed);
  // Errors buzz, and phones that support it also vibrate (muting turns off both).
  if (failed) {
    chime([150, 120], "square");
    if (!isMuted()) navigator.vibrate?.([90, 60, 90]);
  }
  if (!failed) chime(SOUNDS[current.done] || [784, 1175]);
  if (!failed && current.animation === "dots") confetti(shown);
  setTimeout(() => {
    if (shown === button) clear(button);
    else shown.remove();
    if (current.dialog) current.dialog.remove = current.close;
    if (current.closing) current.close();
  }, 1400);
}

export function tracked(write, isWrite = () => true) {
  return async (...args) => {
    if (!isWrite(...args)) return write(...args);
    const current = (session ||= begin());
    if (current) current.pending++;
    try {
      return await write(...args);
    } catch (error) {
      if (current) current.failed = true;
      throw error;
    } finally {
      if (current) {
        current.pending--;
        setTimeout(() => finish(current), 300);
      }
    }
  };
}

// Student portal: waits that do not save anything (opening a quiz, signing out, opening a file).
function listenForStudentWaits() {
  document.addEventListener(
    "click",
    (event) => {
      if (document.documentElement.dataset.role !== "student") return;
      if (event.button || event.metaKey || event.ctrlKey || event.shiftKey)
        return;
      event.target.closest("button.btn, a.btn")?.focus({ preventScroll: true });
      const link = event.target.closest("a.quiz-go, #logoutBtn, #acctOut");
      if (link)
        showLoading(
          link,
          link.matches(".quiz-go") ? "Starting…" : "Signing out…",
        );
    },
    true,
  );
  // Coming back with the Back button must not leave a button spinning.
  window.addEventListener("pageshow", () =>
    document.querySelectorAll('[data-fx="busy"]').forEach(clear),
  );
}

export function showLoading(button, label) {
  if (button.dataset.fx) return;
  button.dataset.fxKind = "ring";
  paint(button, "busy", label);
}

export function clearLoading(button) {
  clear(button);
}

function listenForToasts() {
  document.addEventListener("bcc:toast", (event) => {
    if (session && event.detail === "err") session.failed = true;
  });
}

// Mute control beside the theme button.
function addMuteButton() {
  const watcher = new MutationObserver(() => {
    const theme = document.querySelector("#themeBtn");
    if (!theme) return;
    watcher.disconnect();
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = theme.className;
    toggle.id = "soundBtn";
    const draw = () => {
      toggle.textContent = isMuted() ? "🔇" : "🔊";
      toggle.setAttribute(
        "aria-label",
        isMuted() ? "Turn sounds on" : "Mute sounds",
      );
    };
    toggle.onclick = () => {
      localStorage.setItem("bcc-muted", isMuted() ? "0" : "1");
      draw();
    };
    draw();
    theme.before(toggle);
  });
  watcher.observe(document.documentElement, { childList: true, subtree: true });
}
