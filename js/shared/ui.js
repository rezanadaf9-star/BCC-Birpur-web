export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
export function toast(msg, type = "") {
  let h = $(".toast-host");
  if (!h) {
    h = document.createElement("div");
    h.className = "toast-host";
    document.body.append(h);
  }
  const t = document.createElement("div");
  t.className = "toast " + type;
  t.textContent = msg;
  h.append(t);
  document.dispatchEvent(new CustomEvent("bcc:toast", { detail: type }));
  setTimeout(() => t.remove(), 3800);
}
export function modal(html) {
  const bg = document.createElement("div");
  bg.className = "modal-bg";
  bg.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${html}</div>`;
  // Clicking or tapping outside must not close the popup (typed details would be lost).
  // Each popup closes from its own Close / Cancel button, or after a successful save.
  document.body.append(bg);
  return bg;
}
export const initials = (n) =>
  (n || "?")
    .split(/\s+/)
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
export const greet = () => {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
};
export const fmtDate = (d = new Date()) =>
  new Date(d).toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
export const inr = (n) => {
  const amount = Number(n);
  return "₹" + (Number.isFinite(amount) ? amount : 0).toLocaleString("en-IN");
};
export const skeleton = (n = 3) =>
  Array.from(
    { length: n },
    () => '<div class="skeleton" style="height:44px;margin:8px 0"></div>',
  ).join("");
export const empty = (icon, msg) =>
  `<div class="empty"><i class="fa-solid ${icon}"></i>${esc(msg)}</div>`;
/** Retry with backoff for flaky networks. */
export async function retry(fn, tries = 3) {
  let d = 400;
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= tries - 1) throw e;
      await new Promise((r) => setTimeout(r, d));
      d *= 2;
    }
  }
}

// ---- India Standard Time (Asia/Kolkata, UTC+05:30, no daylight saving). Times are stored in UTC and always shown/entered in IST.
export const IST = "Asia/Kolkata";
export const fmtIST = (iso) => {
  if (!iso) return "";
  const when = new Date(iso);
  const day = when.toLocaleDateString("en-IN", {
    timeZone: IST,
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const time = when
    .toLocaleTimeString("en-IN", {
      timeZone: IST,
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    })
    .toUpperCase();
  return `${day}, ${time}`; // e.g. 28 November 2026, 2:20 PM
};
export const istInputToIso = (v) =>
  v ? new Date(v + ":00+05:30").toISOString() : null; // value of <input type="datetime-local"> read as IST
export const isoToIstInput = (iso) =>
  iso
    ? new Date(new Date(iso).getTime() + 330 * 60000).toISOString().slice(0, 16)
    : "";

// Run viewport work once per element. Call the returned cleanup before replacing an observed list.
const viewportJobs = new WeakMap();
let viewportObserver;
export function whenNearViewport(element, load) {
  if (typeof IntersectionObserver !== "function") {
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled && element.isConnected) load();
    });
    return () => {
      cancelled = true;
    };
  }
  viewportObserver ||= new IntersectionObserver(
    (entries) => {
      entries.forEach(({ target, isIntersecting }) => {
        if (!isIntersecting) return;
        const run = viewportJobs.get(target);
        viewportObserver.unobserve(target);
        viewportJobs.delete(target);
        if (target.isConnected) run?.();
      });
    },
    { rootMargin: "160px 0px" },
  );
  viewportJobs.set(element, load);
  viewportObserver.observe(element);
  return () => {
    viewportObserver.unobserve(element);
    viewportJobs.delete(element);
  };
}

/** Calendar-day boundaries for BCC's Asia/Kolkata schedule. */
export function bccDay(value = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: IST,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const part = (type) => parts.find((entry) => entry.type === type).value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function bccDayRange(value = new Date()) {
  const start = Date.parse(bccDay(value) + "T00:00:00+05:30");
  return [
    new Date(start).toISOString(),
    new Date(start + 86400000).toISOString(),
  ];
}
