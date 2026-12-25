import { mountShell } from "../shared/shell.js";
import { requireRole } from "../core/auth.js";
import { rows, one, col, query, where, orderBy, limit } from "../core/db.js";
import { fn } from "../shared/api.js";
import { classify, openViewer } from "../shared/viewer.js";
import {
  esc,
  toast,
  empty,
  skeleton,
  fmtIST,
  bccDayRange,
  initials,
  whenNearViewport,
} from "../shared/ui.js";
import { subjectGrid, hubCard } from "../shared/subject-ui.js";

const params = new URLSearchParams(location.search);
const lectureId = params.get("lecture");
const subjectId = params.get("subject");
const view = params.get("view");
const savedKey = "bcc-saved-lectures";
const savedIds = () => {
  try {
    const list = JSON.parse(localStorage.getItem(savedKey) || "[]");
    return Array.isArray(list)
      ? list.filter((id) => typeof id === "string")
      : [];
  } catch {
    return [];
  }
};
const detailUrl = (id) => `?lecture=${encodeURIComponent(id)}`;
const isRecorded = (lecture) =>
  lecture.live_status === "recorded" ||
  (!lecture.live_status && !lecture.scheduled_at);
const dateText = (value) =>
  typeof value === "string" && Number.isFinite(Date.parse(value))
    ? fmtIST(value)
    : "";
const badge = (lecture) => {
  const status = {
    live: ["r", "LIVE"],
    scheduled: ["y", "Scheduled"],
    ended: ["", "Ended"],
    cancelled: ["", "Cancelled"],
  }[lecture.live_status];
  return status ? `<span class="tag ${status[0]}">${status[1]}</span>` : "";
};
const card = (
  lecture,
) => `<a class="card lecture-item" href="${detailUrl(lecture.id)}">${badge(lecture)}<h4>${esc(lecture.title)}</h4>
    <small>${esc(dateText(lecture.scheduled_at || lecture.created_at))}</small></a>`;
const backBar = (title) =>
  `<div class="card-head"><h3>${esc(title)}</h3><a class="btn ghost sm" href="lectures.html">Back</a></div>`;
const failure = (text) => empty("fa-wifi", text);
const byClass = (classNo, ...filters) =>
  query(col("lectures"), where("class_no", "==", classNo), ...filters);
const subjectsFor = (classNo) =>
  rows(
    query(col("subjects"), where("class_no", "==", classNo), orderBy("name")),
  );

async function lectureHub(content, classNo) {
  if (view === "recorded" || subjectId) {
    content.innerHTML = skeleton(3);
    const subjects = subjectsFor(classNo);
    if (!subjectId) {
      const data = await subjects;
      content.innerHTML = data.length
        ? subjectGrid(
            data,
            (subject) =>
              `?view=recorded&subject=${encodeURIComponent(subject.id)}`,
            "Recorded lectures",
          )
        : empty("fa-circle-play", "No subjects yet.");
      return;
    }
    const [allSubjects, lectures] = await Promise.all([
      subjects,
      rows(
        byClass(
          classNo,
          where("subject_id", "==", subjectId),
          orderBy("created_at", "desc"),
        ),
      ),
    ]);
    const filtered = lectures.filter((lecture) =>
      view === "recorded"
        ? isRecorded(lecture)
        : lecture.live_status !== "cancelled",
    );
    content.innerHTML = `<section class="card">${backBar(allSubjects.find((subject) => subject.id === subjectId)?.name || "Lectures")}
            ${filtered.length ? `<div class="grid grid-cols-3">${filtered.map(card).join("")}</div>` : empty("fa-circle-play", "No lectures in this subject yet.")}</section>`;
    return;
  }
  if (view === "saved" || view === "live") {
    const saved = view === "saved";
    content.innerHTML = `<section class="card">${backBar(saved ? "Saved Lectures" : "Live Lectures")}<div id="lectureList">${skeleton(2)}</div></section>`;
    const data = saved
      ? await Promise.all(
          [...new Set(savedIds())].map((id) =>
            one("lectures", id).catch(() => null),
          ),
        )
      : await rows(byClass(classNo, where("live_status", "==", "live")));
    const available = data.filter((lecture) => lecture?.class_no === classNo);
    content.querySelector("#lectureList").innerHTML = available.length
      ? `<div class="grid grid-cols-3">${available.map(card).join("")}</div>`
      : empty(
          saved ? "fa-bookmark" : "fa-video",
          saved
            ? "Nothing saved yet. Open a lecture and tap Save."
            : "No live lectures right now.",
        );
    return;
  }
  const open = (href, yellow = false) =>
    `<a class="btn ${yellow ? "y " : ""}hub-action" href="${href}">Open</a>`;
  content.innerHTML = `<section class="card"><div class="card-head"><h3>Today's Lectures</h3></div><div id="todayLectures">${skeleton(1)}</div></section>
    <div class="hub-grid lecture-hub">
        ${hubCard({ badge: "STATUS", icon: "fa-video", kicker: "Live class", title: "Live Lectures", action: open("?view=live") })}
        ${hubCard({ tone: "rec", badge: "RECORDED", icon: "fa-film", kicker: "Lecture library", title: "Recorded Lectures", action: open("?view=recorded", true) })}
        ${hubCard({ tone: "sav", badge: "SAVED", icon: "fa-bookmark", kicker: "My library", title: "Saved Lectures", action: open("?view=saved") })}
    </div>
    <section class="card"><div class="card-head"><h3>Upcoming Lectures</h3></div><div id="upcomingLectures">${skeleton(1)}</div></section>`;

  const liveCard = content.querySelector(".lecture-hub .hub-card");
  const showLive = (lecture) => {
    liveCard.querySelector(".hub-badge").textContent = lecture
      ? "LIVE"
      : "OFFLINE";
    liveCard.querySelector(".hub-top").classList.toggle("live", !!lecture);
    liveCard.querySelector(".hub-title").textContent =
      lecture?.title || "No live lecture right now";
  };
  rows(byClass(classNo, where("live_status", "==", "live"), limit(1)))
    .then(([lecture]) => showLive(lecture))
    .catch(() => {
      liveCard.querySelector(".hub-title").textContent =
        "Live status unavailable";
    });

  const [start, end] = bccDayRange();
  const dates = (field, from, to) => [
    where(field, ">=", from),
    where(field, "<", to),
  ];
  const published = rows(
    byClass(
      classNo,
      ...dates("created_at", start, end),
      orderBy("created_at", "desc"),
    ),
  );
  const scheduled = rows(
    byClass(
      classNo,
      where("live_status", "in", ["scheduled", "live", "ended"]),
      ...dates("scheduled_at", start, end),
      orderBy("scheduled_at"),
    ),
  );
  const subjectNames = subjectsFor(classNo)
    .then((list) => new Map(list.map((subject) => [subject.id, subject.name])))
    .catch(() => new Map());
  const todayPanel = content.querySelector("#todayLectures");
  Promise.all([published, scheduled])
    .then(async ([posted, timed]) => {
      const names = await subjectNames;
      const list = [
        ...new Map(
          [...posted.filter(isRecorded), ...timed].map((lecture) => [
            lecture.id,
            lecture,
          ]),
        ).values(),
      ].sort((a, b) =>
        (a.scheduled_at || a.created_at).localeCompare(
          b.scheduled_at || b.created_at,
        ),
      );
      todayPanel.innerHTML = list.length
        ? list
            .map(
              (
                lecture,
              ) => `<div class="upcoming-row"><div><b>${esc(lecture.title)}</b>
            <p>${[names.get(lecture.subject_id) || lecture.subject_name, lecture.teacher_name, dateText(lecture.scheduled_at || lecture.created_at)].filter(Boolean).map(esc).join(" · ")}</p></div>
            ${open(detailUrl(lecture.id))}</div>`,
            )
            .join("")
        : empty("fa-calendar-day", "No lectures today.");
    })
    .catch(() => {
      todayPanel.innerHTML = failure("Could not load today’s lectures.");
    });

  const upcomingPanel = content.querySelector("#upcomingLectures");
  rows(
    byClass(
      classNo,
      where("live_status", "==", "scheduled"),
      where("scheduled_at", ">=", new Date().toISOString()),
      orderBy("scheduled_at"),
      limit(5),
    ),
  )
    .then((list) => {
      upcomingPanel.innerHTML = list.length
        ? list
            .map(
              (
                lecture,
              ) => `<a href="${detailUrl(lecture.id)}" class="upcoming-row"><b>${esc(lecture.title)}</b>
                <span class="tag y">${esc(dateText(lecture.scheduled_at))}</span></a>`,
            )
            .join("")
        : empty("fa-calendar-xmark", "No upcoming classes.");
    })
    .catch(() => {
      upcomingPanel.innerHTML = failure("Could not load upcoming lectures.");
    });
}

/* ---------- Lecture player (rebuilt) ----------
   One 16:9 stage (.lp-stage) that fills the full width of the page. States inside it:
   message (cancelled / scheduled / no video), poster (thumbnail + centre play button), live player (iframe). */
function stageMessage(stage, icon, text, action) {
  stage.innerHTML = `<div class="lp-msg"><i class="fa-solid ${esc(icon)}" aria-hidden="true"></i><p>${esc(text)}</p>${action ? '<button class="btn y sm" type="button">Open lecture</button>' : ""}</div>`;
  return stage.querySelector("button");
}

function mountFrame(stage, src, title, allow, sandbox) {
  const frame = document.createElement("iframe");
  frame.className = "lp-frame";
  // The sandbox must be set BEFORE src / insertion: changing it after the frame has started loading does not apply to that first load.
  if (sandbox) frame.setAttribute("sandbox", sandbox);
  frame.src = src;
  frame.title = title;
  frame.allow = allow;
  frame.allowFullscreen = true;
  frame.referrerPolicy = "strict-origin-when-cross-origin";
  // Give the embedded player a definite pixel size from the first paint, and keep it in sync with the stage.
  const fit = () => {
    const { clientWidth: w, clientHeight: h } = stage;
    if (!w || !h) return;
    frame.setAttribute("width", String(w));
    frame.setAttribute("height", String(h));
  };
  fit();
  stage.replaceChildren(frame);
  if ("ResizeObserver" in window) new ResizeObserver(fit).observe(stage);
  else addEventListener("resize", fit);
  // Some mobile embeds keep their first (smaller) measurement; a brief 1px nudge makes them re-measure.
  frame.addEventListener(
    "load",
    () => {
      for (const delay of [250, 1200])
        setTimeout(() => {
          frame.style.setProperty("height", "calc(100% - 1px)", "important");
          requestAnimationFrame(() =>
            requestAnimationFrame(() => frame.style.removeProperty("height")),
          );
        }, delay);
    },
    { once: true },
  );
  return frame;
}

function attachPlayback(stage, info, lecture) {
  if (["cancelled", "scheduled"].includes(lecture.live_status)) {
    stageMessage(
      stage,
      "fa-circle-play",
      lecture.live_status === "cancelled"
        ? "This class was cancelled."
        : "This live class has not started yet.",
    );
    return;
  }
  if (info.kind === "youtube") {
    const source = new URL(info.url);
    const id = source.pathname.split("/").at(-1);
    stage.innerHTML = `<button type="button" class="lp-poster" aria-label="Play lecture">
            <img src="https://i.ytimg.com/vi/${esc(id)}/maxresdefault.jpg" alt="">
            <span class="lp-play" aria-hidden="true"><i class="fa-solid fa-play"></i></span></button>`;
    const thumb = stage.querySelector("img");
    const fallback = () => {
      thumb.onload = thumb.onerror = null;
      thumb.src = `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
    };
    thumb.onerror = fallback;
    thumb.onload = () => {
      if (thumb.naturalWidth <= 120) fallback();
    };
    stage.querySelector("button").addEventListener(
      "click",
      () => {
        source.searchParams.set("controls", "1");
        source.searchParams.set("fs", "1");
        for (const key of ["autoplay", "playsinline"])
          source.searchParams.set(key, "1");
        source.searchParams.set("rel", "0");
        const frame = mountFrame(
          stage,
          source.href,
          lecture.title || "Lecture video",
          "autoplay; fullscreen; picture-in-picture; encrypted-media",
          "allow-scripts allow-same-origin allow-presentation",
        );
        frame.focus();
      },
      { once: true },
    );
  } else if (info.kind === "embed") {
    mountFrame(
      stage,
      info.url,
      lecture.title || "Lecture",
      "fullscreen; picture-in-picture",
    );
  } else {
    const button = stageMessage(
      stage,
      "fa-circle-play",
      info.message || info.note || "This lecture has no embedded video.",
      !!info.open,
    );
    button?.addEventListener("click", () =>
      openViewer(lecture, { allowDownload: !!lecture.downloadable }),
    );
  }
}

function wireDiscussion(root, me, lecture) {
  const list = root.querySelector("#lectureComments");
  const form = root.querySelector("form");
  const input = form.elements.comment;
  const count = root.querySelector("#lectureCommentCount");
  const replyLabel = root.querySelector("#lectureReply");
  const replyText = replyLabel.querySelector("span");
  const comments = new Map();
  let replyTo = null;
  let generation = 0;
  const collapsed = new Set();
  function reply(comment) {
    replyTo = comment?.id || null;
    replyLabel.hidden = !comment;
    replyText.textContent = comment ? "Replying to " + comment.author_name : "";
    if (comment) input.focus();
  }
  async function load() {
    const version = ++generation;
    try {
      const data = await rows(
        query(
          col("lectures", lecture.id, "comments"),
          where("class_no", "==", me.student.class_no),
          orderBy("created_at"),
        ),
      );
      if (version !== generation) return;
      comments.clear();
      data.forEach((comment) => comments.set(comment.id, comment));
      const children = new Map();
      for (const comment of data) {
        const key = comments.has(comment.parent_id) ? comment.parent_id : null;
        if (!children.has(key)) children.set(key, []);
        children.get(key).push(comment);
      }
      const placed = new Set();
      function entry(comment, depth = 0) {
        if (placed.has(comment.id)) return "";
        placed.add(comment.id);
        const replies = depth < 40 ? children.get(comment.id) || [] : [];
        const isCollapsed = collapsed.has(comment.id);
        const parent = comments.get(comment.parent_id);
        return `<article class="lecture-comment"><div class="lecture-comment-body">
                  <span class="avatar" aria-hidden="true">${esc(initials(comment.author_name))}</span><div class="lecture-comment-copy">
                  <div class="lecture-comment-meta"><b>${esc(comment.author_name)}</b>
                  ${["teacher", "admin"].includes(comment.author_role) ? `<span class="tag y">${comment.author_role === "admin" ? "Admin" : "Teacher"}</span>` : ""}
                  <small>${esc(dateText(comment.created_at))}</small></div>
                  <p>${parent ? `<mark>@${esc(parent.author_name)}</mark> ` : ""}${esc(comment.body)}</p>
                  <button class="lecture-comment-action" type="button" data-reply="${esc(comment.id)}">Reply</button>
                  </div></div>
                  ${
                    replies.length
                      ? `<button class="lecture-comment-action lecture-thread-toggle" type="button" data-thread="${esc(comment.id)}" aria-expanded="${!isCollapsed}">${isCollapsed ? "Show replies" : "Hide replies"}</button>
                    <div class="lecture-thread${depth >= 2 ? " compact" : ""}" ${isCollapsed ? "hidden" : ""}>${replies.map((item) => entry(item, depth + 1)).join("")}</div>`
                      : ""
                  }
                  </article>`;
      }
      let html = (children.get(null) || [])
        .map((comment) => entry(comment))
        .join("");
      html += data
        .filter((comment) => !placed.has(comment.id))
        .map((comment) => entry(comment))
        .join("");
      list.innerHTML =
        html || empty("fa-comments", "No comments yet. Be the first to ask.");
      count.textContent = String(data.length);
    } catch {
      if (version === generation)
        list.innerHTML = failure(
          "Could not load comments. Refresh to try again.",
        );
    }
  }
  const stop = whenNearViewport(root, load);
  replyLabel.querySelector("button").onclick = () => reply(null);
  list.addEventListener("click", (event) => {
    const button = event.target.closest("[data-reply], [data-thread]");
    if (!button) return;
    if (button.dataset.reply) reply(comments.get(button.dataset.reply));
    else {
      const id = button.dataset.thread;
      const thread = button.nextElementSibling;
      thread.hidden = !thread.hidden;
      if (thread.hidden) collapsed.add(id);
      else collapsed.delete(id);
      button.setAttribute("aria-expanded", String(!thread.hidden));
      button.textContent = thread.hidden ? "Show replies" : "Hide replies";
    }
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const body = input.value.trim();
    if (!body) return;
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      await fn("postLectureComment", {
        lecture_id: lecture.id,
        body,
        parent_id: replyTo,
      });
      input.value = "";
      reply(null);
      stop();
      await load();
    } catch (error) {
      toast(error.message, "err");
    } finally {
      submit.disabled = false;
    }
  });
}

async function immersive() {
  let me, content;

  if (matchMedia("(min-width: 861px)").matches) {
    const shell = await mountShell({
      role: "student",
      active: "lectures.html",
      title: "Lectures",
      subtitle: "Learning Center",
    });
    me = shell.me;
    content = shell.content;
    content.classList.add("lecture-detail");
  } else {
    me = await requireRole(["student"]);
    document.body.classList.add("lecture-immersive");
    document.body.innerHTML =
      '<main class="lecture-detail" id="lectureDetail"></main>';
    content = document.querySelector("#lectureDetail");
  }
  const back =
    '<a class="btn ghost sm" href="lectures.html">Back to lectures</a>';
  let lecture;
  try {
    lecture = await one("lectures", lectureId);
  } catch {}
  if (!lecture || lecture.class_no !== me.student.class_no) {
    content.innerHTML = `<section class="lecture-details">${back}${empty("fa-circle-play", "This lecture is not available.")}</section>`;
    return;
  }
  document.title = lecture.title + " · Brilliant Coaching Centre";
  const date = dateText(lecture.scheduled_at || lecture.created_at);
  content.innerHTML = `<div class="lecture-top">
      <a class="btn ghost sm lecture-back-desk" href="lectures.html"><i class="fa-solid fa-arrow-left" aria-hidden="true"></i> Back to Lectures</a>
      <section class="lp" aria-label="Lecture video"><div class="lp-stage" id="lecturePlayer"><div class="lp-msg"><i class="fa-solid fa-circle-play" aria-hidden="true"></i><p>Preparing lecture…</p></div></div></section>
      <section class="lecture-details lecture-info"><h1>${esc(lecture.title)}</h1>
      <div class="lecture-meta"><span class="tag y lecture-meta-start" id="lectureSubject" ${lecture.subject_name ? "" : "hidden"}>${esc(lecture.subject_name || "")}</span>
      ${isRecorded(lecture) ? '<span class="tag y lecture-meta-mid">Recorded lecture</span>' : badge(lecture).replace('class="tag', 'class="lecture-meta-mid tag')}
      <button class="tag y lecture-save lecture-meta-end" id="saveLecture" type="button" aria-pressed="false">Save</button></div>
      <p class="lecture-date">${esc(date)}</p></section></div>
      <div class="lecture-scroll">
      <div class="lecture-details lecture-ask"><div class="card-head">
      <h2><i class="fa-regular fa-message" aria-hidden="true"></i> Ask Your Doubt</h2><span class="tag y" id="lectureCommentCount" aria-label="Comment count">—</span>
      <a class="lecture-back-mob" href="lectures.html" aria-label="Back to lectures">Back</a></div></div>
      <form class="lecture-comment-form lecture-details"><div id="lectureReply" hidden><span></span> <button class="lecture-comment-action" type="button">Cancel reply</button></div>
      <div class="lecture-composer"><span class="avatar" aria-hidden="true">${esc(initials(me.full_name))}</span>
      <input class="input" name="comment" aria-label="Write a comment" maxlength="500" placeholder="Write a comment…" required>
      <button class="btn y sm" type="submit">Post</button></div></form>
      <div id="lectureComments" class="lecture-details lecture-comments" aria-live="polite"></div></div>`;
  const save = content.querySelector("#saveLecture");
  const paintSaved = () => {
    const on = savedIds().includes(lecture.id);
    save.textContent = on ? "Saved" : "Save";
    save.setAttribute("aria-pressed", String(on));
  };
  paintSaved();
  save.onclick = () => {
    const list = savedIds();
    try {
      localStorage.setItem(
        savedKey,
        JSON.stringify(
          list.includes(lecture.id)
            ? list.filter((id) => id !== lecture.id)
            : [...list, lecture.id],
        ),
      );
      paintSaved();
    } catch {
      toast("Could not save this lecture on this device.", "err");
    }
  };
  if (!lecture.subject_name && lecture.subject_id)
    one("subjects", lecture.subject_id)
      .then((subject) => {
        if (!subject?.name) return;
        const tag = content.querySelector("#lectureSubject");
        tag.textContent = subject.name;
        tag.hidden = false;
      })
      .catch(() => {});
  const target = content.querySelector("#lecturePlayer");
  if (["cancelled", "scheduled"].includes(lecture.live_status))
    attachPlayback(target, {}, lecture);
  else
    classify(lecture)
      .then((info) => attachPlayback(target, info, lecture))
      .catch(() => {
        target.innerHTML = failure("Could not load the lecture video.");
      });
  wireDiscussion(content, me, lecture);

  const orientation = screen.orientation;
  document.addEventListener("fullscreenchange", () => {
    if (
      document.fullscreenElement &&
      target.contains(document.fullscreenElement)
    ) {
      if (matchMedia("(pointer: coarse)").matches)
        Promise.resolve()
          .then(() => orientation?.lock?.("landscape"))
          .catch(() => {});
    } else if (!document.fullscreenElement) {
      try {
        orientation?.unlock?.();
      } catch {}
    }
  });
}

if (lectureId) {
  await immersive();
} else {
  const { me, content } = await mountShell({
    role: "student",
    active: "lectures.html",
    title: "Lectures",
    subtitle: "Learning Center",
  });
  try {
    await lectureHub(content, me.student.class_no);
  } catch {
    content.innerHTML = `<section class="card">${backBar("Lectures")}${failure("Could not load lectures. Refresh to try again.")}</section>`;
  }
}

document.addEventListener("fullscreenchange", () => {
  if (document.fullscreenElement)
    screen.orientation?.lock?.("landscape").catch(() => {});
  else screen.orientation?.unlock?.();
});

// Ask the browser to use the camera-cutout area while the player is full screen.
document.addEventListener("fullscreenchange", () => {
  const viewport = document.querySelector('meta[name="viewport"]');
  const base = viewport.content.replace(", viewport-fit=cover", "");
  viewport.content = document.fullscreenElement
    ? `${base}, viewport-fit=cover`
    : base;
});
