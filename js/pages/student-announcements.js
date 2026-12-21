import { mountShell } from "../shared/shell.js";
import {
  db,
  doc,
  setDoc,
  rows as qrows,
  col,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
} from "../core/db.js";
import { fn } from "../shared/api.js";
import { audienceFor } from "../core/notifications.js";
import { $, $$, esc, empty, skeleton, toast } from "../shared/ui.js";
import { ROOT } from "../core/auth.js";
const { me, content } = await mountShell({
  role: "student",
  active: "announcements.html",
  title: "Announcements",
  subtitle: "Notices and notifications",
});
let tab = "ann";
content.classList.add("notices-reference");
content.innerHTML = `<div class="notice-switcher"><button class="btn sm" data-t="ann">Announcements</button><button class="btn sm ghost" data-t="not">Notifications</button></div><section id="v">${skeleton(4)}</section>`;
const ICON = {
  lecture: "fa-circle-play",
  note: "fa-book-open",
  homework: "fa-pen-to-square",
  quiz: "fa-list-check",
  result: "fa-chart-column",
  announcement: "fa-bullhorn",
  ptm: "fa-video",
  live: "fa-tower-broadcast",
  general: "fa-bell",
  meeting: "fa-video",
};
// ---- unseen count: what the person has looked at is marked as seen -------------------------------------------------------------
// Announcement-type notifications are cleared by opening the Announcements tab; every other notification by opening the Notifications tab.
// Opening both brings the header count to 0; opening one leaves the other tab's items counted.
async function loadNotifications() {
  const seen = me.last_notif_seen_at || "1970-01-01T00:00:00.000Z";
  const [n, rd] = await Promise.all([
    qrows(
      query(
        col("notifications"),
        where("audience", "array-contains-any", audienceFor(me)),
        orderBy("created_at", "desc"),
        limit(60),
      ),
    ),
    qrows(
      query(
        col("users", me.id, "notif_reads"),
        where("notif_created_at", ">", seen),
      ),
    ),
  ]);
  const read = new Set(rd.map((x) => x.id));
  n.forEach((x) => {
    if (x.created_at <= seen) read.add(x.id);
  });
  return { n, read };
}
const isAnnouncement = (x) => x.kind === "announcement";
async function markGroupSeen(group, loaded) {
  try {
    const { n, read } = loaded || (await loadNotifications());
    const items = n.filter(
      (x) =>
        !read.has(x.id) &&
        (group === "announcement" ? isAnnouncement(x) : !isAnnouncement(x)),
    );
    if (!items.length) return;
    const at = new Date().toISOString();
    await Promise.all(
      items.map((x) =>
        setDoc(doc(db, "users", me.id, "notif_reads", x.id), {
          notif_created_at: x.created_at,
          read_at: at,
        }),
      ),
    );
    sessionStorage.removeItem(`bcc:${me.id}:unread`);
    window.dispatchEvent(new Event("bcc:unread-changed"));
  } catch {} // a failed "seen" write must never break the page; the count simply stays until the next visit
}
async function ann() {
  const nowIso = new Date().toISOString();
  const parts = await Promise.all(
    [null, me.student.class_no].map((t) =>
      qrows(
        query(
          col("announcements"),
          where("is_active", "==", true),
          where("target_class", "==", t),
          orderBy("publish_at", "desc"),
          limit(30),
        ),
      ),
    ),
  );
  if (tab !== "ann") return;
  const data = parts
    .flat()
    .filter((a) => a.publish_at <= nowIso)
    .sort((a, b) => b.publish_at.localeCompare(a.publish_at));
  $("#v").innerHTML = (data || []).length
    ? data
        .map(
          (
            a,
          ) => `<article class="notice-card${["yellow", "red", "orange"].includes(a.accent) ? " important" : ""}">
                <div class="notice-icon" aria-hidden="true"><i class="fa-solid fa-bullhorn"></i></div>
                <div class="notice-content"><h2>${esc(a.title)}</h2>
                    ${a.headline ? `<p><strong>${esc(a.headline)}</strong></p>` : ""}
                    <p class="notice-message">${esc(a.body)}</p>
                    <time class="date" datetime="${esc(a.publish_at)}"><i class="fa-regular fa-calendar" aria-hidden="true"></i>
                        ${new Date(a.publish_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
                    </time>
                </div>
            </article>`,
        )
        .join("")
    : empty("fa-bullhorn", "No announcements right now.");
  markGroupSeen("announcement");
}
async function notes() {
  const loaded = await loadNotifications();
  if (tab !== "not") return;
  const n = loaded.n.filter((x) => !isAnnouncement(x)); // announcements are listed under the Announcements tab
  const read = loaded.read;
  const unread = (n || []).filter((x) => !read.has(x.id)).length;
  $("#v").innerHTML =
    `<div class="notif-bar"><b>${unread ? `${unread} unread` : "All caught up"}</b><button class="btn ghost sm" id="all" ${unread ? "" : "disabled"}>Mark all as read</button></div>` +
    ((n || []).length
      ? n
          .map(
            (x) =>
              `<a href="#" class="notif-item${read.has(x.id) ? "" : " is-new"}" data-i="${esc(x.id)}"><span class="notif-ico" aria-hidden="true"><i class="fa-solid ${ICON[x.kind] || "fa-bell"}"></i></span><div class="notif-main"><b>${esc(x.title)}</b>${x.body ? `<p>${esc(x.body)}</p>` : ""}<time datetime="${esc(x.created_at)}">${new Date(x.created_at).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })}</time></div></a>`,
          )
          .join("")
      : empty("fa-bell", "No notifications yet."));
  // the unread highlight above shows what is new; now that they have been shown, count them as seen
  markGroupSeen("other", loaded);
  const mark = async (ids) => {
    if (!ids.length) return;
    sessionStorage.removeItem(`bcc:${me.id}:unread`);
    await Promise.all(
      ids.map((id) => {
        const x = n.find((y) => y.id === id);
        return setDoc(doc(db, "users", me.id, "notif_reads", id), {
          notif_created_at: x.created_at,
          read_at: new Date().toISOString(),
        });
      }),
    );
    window.dispatchEvent(new Event("bcc:unread-changed"));
  };
  $("#all")?.addEventListener("click", async () => {
    sessionStorage.removeItem(`bcc:${me.id}:unread`);
    await fn("markNotificationsSeen", {});
    me.last_notif_seen_at = new Date().toISOString();
    sessionStorage.removeItem("bcc:me");
    window.dispatchEvent(new Event("bcc:unread-changed"));
    notes();
    toast("All marked as read.", "ok");
  });
  $$("[data-i]").forEach(
    (a) =>
      (a.onclick = async (e) => {
        e.preventDefault();
        const x = n.find((y) => y.id === a.dataset.i);
        await mark([x.id]);
        if (x.link) location.href = ROOT.replace(/\/$/, "") + x.link;
        else notes();
      }),
  );
}
const showTab = async (t) => {
  try {
    await (t === "ann" ? ann() : notes());
  } catch {
    if (tab === t)
      $("#v").innerHTML = empty(
        "fa-wifi",
        "Could not load this section. Switch tabs or refresh to try again.",
      );
  }
};
const go = (t) => {
  tab = t;
  $$("[data-t]").forEach((b) => b.classList.toggle("ghost", b.dataset.t !== t));
  $("#v").innerHTML = skeleton(3);
  showTab(t);
};
$$("[data-t]").forEach((b) => (b.onclick = () => go(b.dataset.t)));
go(
  new URLSearchParams(location.search).get("tab") === "notifications"
    ? "not"
    : "ann",
);
let first = true;
onSnapshot(
  query(
    col("notifications"),
    where("audience", "array-contains-any", audienceFor(me)),
    orderBy("created_at", "desc"),
    limit(1),
  ),
  () => {
    if (first) {
      first = false;
      return;
    }
    if (tab === "not") showTab("not");
  },
  () => {},
);
