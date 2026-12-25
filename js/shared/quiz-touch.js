// Phone and tablet quiz screen, shared by the BCC student quiz and the public quiz.
// Desktop browsers never load this layout. It is always landscape: while the device is held
// upright the whole screen is drawn rotated, so no rotation permission or setting is needed.

export const isTouchDevice = () =>
  /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
  (navigator.maxTouchPoints > 1 && matchMedia("(pointer:coarse)").matches);

const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const num = (v) => Math.round(Number(v) * 100) / 100;
const fsElement = () =>
  document.fullscreenElement || document.webkitFullscreenElement;

export function createTouchQuiz({
  root,
  logo,
  title,
  quiz,
  questions: Q,
  ans,
  vis,
  onChange,
  onSubmit,
}) {
  const de = document.documentElement,
    canFull = !!(de.requestFullscreen || de.webkitRequestFullscreen),
    off = new AbortController(),
    on = (target, type, f) =>
      target?.addEventListener(type, f, { signal: off.signal });
  let cur = 0,
    lang = quiz.language_mode === "hi" ? "hi" : "en";

  de.classList.add("qt-on");
  root.innerHTML = `<div class="qt">
    <header class="qt-head"><img src="${esc(logo)}" alt="BCC">
      <div class="qt-title"><small>BRILLIANT COACHING CENTRE</small><h1>${esc(title)}</h1></div>
      <div class="qt-chip" id="tm"><i class="fa-regular fa-clock" aria-hidden="true"></i><b id="tv">--:--</b></div>
      <div class="qt-chip"><b>${Q.length}</b><span>Questions</span></div>
    </header>
    <main class="qt-main">
      <div class="qt-top"><b class="qt-no"></b>
        ${quiz.language_mode === "both" ? '<div class="qt-lang"><button type="button" data-l="en">English</button><button type="button" data-l="hi">हिंदी</button></div>' : ""}
        <div class="qt-mk"><span class="p">+${num(quiz.correct_marks)}</span><span class="n">−${num(quiz.wrong_marks)}</span></div>
      </div>
      <section class="qt-card"><div class="qt-fit"></div></section>
      <div class="qt-nav"><button type="button" class="qt-prev"><i class="fa-solid fa-arrow-left"></i>Previous</button><button type="button" class="qt-next"></button></div>
    </main>
    <aside class="qt-side">
      <h3>Questions <small></small></h3>
      <div class="qt-scroll"><div class="qt-grid">${Q.map((_, i) => `<button type="button" data-i="${i}">${i + 1}</button>`).join("")}</div></div>
      <div class="qt-foot">
        <div class="qt-legend"><span><i class="att"></i>Attempted</span><span><i></i>Not attempted</span><span><i class="vis"></i>Viewed</span></div>
        <div class="qt-actions"><button type="button" class="qt-submit" id="sub">Submit Quiz</button>${canFull ? '<button type="button" class="qt-full" aria-label="Full screen"><i class="fa-solid fa-expand"></i></button>' : ""}</div>
      </div>
    </aside>
  </div>`;

  const app = root.querySelector(".qt"),
    $ = (s) => app.querySelector(s),
    card = $(".qt-card"),
    fit = $(".qt-fit"),
    scroll = $(".qt-scroll"),
    grid = $(".qt-grid"),
    cells = [...grid.children];

  // Largest text size at which the question and all options fit inside the card.
  // If even the smallest size is too big, the card scrolls.
  function fitText() {
    const s = getComputedStyle(card),
      room =
        card.clientHeight -
        parseFloat(s.paddingTop) -
        parseFloat(s.paddingBottom),
      fits = (px) => {
        fit.style.fontSize = px + "px";
        return fit.offsetHeight <= room;
      };
    fit.classList.remove("two");
    fit.style.minHeight = "0";
    if (!fits(12.5)) {
      fit.classList.add("two"); // very short screen: options in two columns
      if (!fits(12)) fit.classList.remove("two"); // still too long: one column, and the card scrolls
    }
    let lo = 12,
      hi = Math.max(14, Math.min(26, app.clientHeight / 22));
    for (let i = 0; i < 8; i++) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) lo = mid;
      else hi = mid;
    }
    fit.style.fontSize = lo + "px";
    fit.style.minHeight = "";
  }

  // Five rows of numbers in view (fewer only on very short screens); the rest scroll.
  function sizeGrid() {
    // the extra landscape width must not change the number of columns
    const extra =
        parseFloat(getComputedStyle(app).getPropertyValue("--side-extra")) || 0,
      cols = $(".qt-side").clientWidth - extra < 205 ? 4 : 5,
      gap = 6,
      h = scroll.clientHeight - 8;
    const rows = Math.max(3, Math.min(5, Math.floor((h + gap) / (25 + gap))));
    const width = (grid.clientWidth - gap * (cols - 1)) / cols;
    grid.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
    grid.style.gridAutoRows =
      Math.max(25, Math.min((h - gap * (rows - 1)) / rows, width)) + "px";
  }

  function layout() {
    const w = window.innerWidth,
      h = window.innerHeight,
      turned = h > w;
    app.style.width = (turned ? h : w) + "px";
    app.style.height = (turned ? w : h) + "px";
    app.style.transform = turned ? `translateX(${w}px) rotate(90deg)` : "none";
    sizeGrid();
    fitText();
  }

  function draw() {
    vis.add(cur);
    const q = Q[cur],
      txt = (k) => (lang === "hi" && q[k + "_hi"] ? q[k + "_hi"] : q[k]),
      opts = ["a", "b", "c", "d"].filter((k) => q["option_" + k]);
    $(".qt-no").textContent = `Question ${cur + 1}`;
    fit.innerHTML = `<h2>${esc(txt("question_text"))}</h2><div class="qt-opts">${opts.map((k) => `<button type="button" class="qt-opt ${ans[q.id] === k.toUpperCase() ? "sel" : ""}" data-o="${k.toUpperCase()}"><span class="l">${k.toUpperCase()}</span><span>${esc(txt("option_" + k))}</span></button>`).join("")}</div>`;
    app
      .querySelectorAll("[data-l]")
      .forEach((b) => b.classList.toggle("on", b.dataset.l === lang));
    $(".qt-prev").disabled = cur === 0;
    $(".qt-next").innerHTML =
      `${cur === Q.length - 1 ? "Review" : "Next"} <i class="fa-solid fa-arrow-right"></i>`;
    $(".qt-side h3 small").textContent =
      `${Object.keys(ans).length} / ${Q.length}`;
    cells.forEach((c, i) => {
      c.className = `${ans[Q[i].id] ? "att" : vis.has(i) ? "vis" : ""}${i === cur ? " cur" : ""}`;
    });
    fitText();
    card.scrollTop = 0;
    onChange();
  }

  function go(i) {
    cur = Math.max(0, Math.min(Q.length - 1, i));
    draw();
    // keep the current number in view without moving the page
    const c = cells[cur],
      top = c.offsetTop - grid.offsetTop;
    if (top < scroll.scrollTop) scroll.scrollTop = top;
    else if (top + c.offsetHeight > scroll.scrollTop + scroll.clientHeight)
      scroll.scrollTop = top + c.offsetHeight - scroll.clientHeight + 8;
  }

  // In-page dialog: the browser's own confirm() leaves full screen on many phones.
  function dialog(text, yes, no) {
    app.querySelector(".qt-dialog")?.remove();
    return new Promise((done) => {
      const d = document.createElement("div");
      d.className = "qt-dialog";
      d.innerHTML = `<div role="alertdialog" aria-modal="true"><p>${esc(text)}</p><div>${no ? `<button type="button" data-a="0">${esc(no)}</button>` : ""}<button type="button" data-a="1" class="pri">${esc(yes)}</button></div></div>`;
      d.onclick = (e) => {
        const a = e.target.closest("[data-a]");
        if (!a) return;
        d.remove();
        done(a.dataset.a === "1");
      };
      app.append(d);
    });
  }

  app.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b || b.closest(".qt-dialog")) return;
    if (b.dataset.o) {
      const id = Q[cur].id;
      if (ans[id] === b.dataset.o) delete ans[id];
      else ans[id] = b.dataset.o;
      draw();
    } else if (b.dataset.i) go(Number(b.dataset.i));
    else if (b.dataset.l) {
      lang = b.dataset.l;
      draw();
    } else if (b.matches(".qt-prev")) go(cur - 1);
    else if (b.matches(".qt-next")) {
      if (cur < Q.length - 1) return go(cur + 1);
      const left = Q.findIndex((q) => !ans[q.id]);
      if (left >= 0) go(left);
      else onSubmit();
    } else if (b.matches(".qt-submit")) onSubmit();
    else if (b.matches(".qt-full")) {
      if (fsElement())
        return (document.exitFullscreen || document.webkitExitFullscreen).call(
          document,
        );
      try {
        await (de.requestFullscreen || de.webkitRequestFullscreen).call(de, {
          navigationUI: "hide",
        });
        await screen.orientation?.lock?.("landscape");
      } catch {
        /* not allowed here: the rotated layout still works */
      }
    }
  });

  const full = () => {
    const i = $(".qt-full i");
    if (i)
      i.className = `fa-solid ${fsElement() ? "fa-compress" : "fa-expand"}`;
    layout();
  };
  on(window, "resize", layout);
  on(window.visualViewport, "resize", layout);
  on(document, "fullscreenchange", full);
  on(document, "webkitfullscreenchange", full);
  document.fonts?.ready.then(() => app.isConnected && layout());
  // the stylesheet may still be arriving on a slow connection
  const watch = new ResizeObserver(() => {
    sizeGrid();
    fitText();
  });
  watch.observe(card);
  watch.observe(scroll);

  return {
    draw: () => {
      draw();
      layout();
    },
    dialog,
    destroy() {
      off.abort();
      watch.disconnect();
      de.classList.remove("qt-on");
      try {
        screen.orientation?.unlock?.();
        if (fsElement())
          (document.exitFullscreen || document.webkitExitFullscreen)
            .call(document)
            ?.catch?.(() => {});
      } catch {
        /* nothing to undo */
      }
    },
  };
}

// Anti-cheating on phones and tablets. A quiz page that is hidden (another tab or app, home screen,
// screen lock, a full-screen call) for 20 seconds or less is ignored and not counted. Hidden for longer,
// the quiz is submitted. Only real hiding counts: pulling down the notification shade or a call banner
// only takes focus, which is deliberately not watched. The time of leaving is saved on the device, so a
// browser that pauses or closes the page cannot skip the check.
export const GRACE_MS = 20000;

export function leaveGuard({ key, ans, expires, isDone, submit, onRestore }) {
  let leftAt = 0,
    due = false, // away too long: the quiz must be submitted
    timer = 0;
  const read = () => {
    try {
      return JSON.parse(localStorage.getItem(key));
    } catch {
      return null;
    }
  };
  const forget = () => {
    try {
      localStorage.removeItem(key);
    } catch {}
  };
  const send = () => {
    if (!isDone()) submit(Date.now() - leftAt);
  };
  const expire = () => {
    due = true;
    send();
  };
  const leave = () => {
    if (isDone() || leftAt) return;
    leftAt = Date.now();
    try {
      localStorage.setItem(
        key,
        JSON.stringify({ ans, exp: expires, at: leftAt }),
      );
    } catch {
      /* private mode: the timer and the check on return still work */
    }
    timer = setTimeout(expire, GRACE_MS + 500);
  };
  const back = () => {
    if (isDone() || !leftAt) return;
    clearTimeout(timer);
    if (due || Date.now() - leftAt > GRACE_MS) return expire();
    leftAt = 0;
    forget();
  };
  document.addEventListener("visibilitychange", () =>
    document.hidden ? leave() : back(),
  );
  window.addEventListener("pagehide", leave);
  window.addEventListener("pageshow", () => document.hidden || back());
  window.addEventListener("online", () => due && send());
  return {
    hasLeft: () => due,
    clear() {
      clearTimeout(timer);
      leftAt = 0;
      due = false;
      forget();
    },
    // call once the quiz is on screen: applies the same rule to an earlier visit that was closed or reloaded
    resume() {
      const note = read();
      if (!note) return;
      if (note.exp < Date.now() - 86400e3) return forget();
      Object.assign(ans, note.ans);
      onRestore?.();
      if (Date.now() - note.at > GRACE_MS) {
        leftAt = note.at;
        expire();
      } else forget();
    },
  };
}
