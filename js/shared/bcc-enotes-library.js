// eNotes library list: class chips, subject chips, search and cards. Used by the public site and the student portal (same content system).
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const clsName = (n) =>
  n < 0 ? ["Nursery", "LKG", "UKG"][n + 3] : `Class ${n}`;
export function mountLibrary(root, rows, href) {
  const st = { cls: "all", sub: "all", q: "" };
  const classes = [...new Set(rows.map((r) => r.class_no))].sort(
    (a, b) => a - b,
  );
  root.innerHTML = `<div class="bcc-en-lib-top"><input class="input" id="enQ" type="search" placeholder="Search title, chapter or subject" aria-label="Search Study Notes" autocomplete="off"></div>
        <div class="bcc-en-chips" id="enCls"></div><div class="bcc-en-chips" id="enSub"></div><div id="enList"></div>`;
  const q = (s) => root.querySelector(s);
  function draw() {
    q("#enCls").innerHTML =
      classes.length > 1
        ? [
            ["all", "All classes"],
            ...classes.map((c) => [String(c), clsName(c)]),
          ]
            .map(
              ([v, l]) =>
                `<button type="button" class="bcc-en-chip${st.cls === v ? " on" : ""}" data-cls="${v}">${esc(l)}</button>`,
            )
            .join("")
        : "";
    const inCls = rows.filter(
      (r) => st.cls === "all" || String(r.class_no) === st.cls,
    );
    const subs = [
      ...new Set(inCls.map((r) => r.subject_name).filter(Boolean)),
    ].sort();
    q("#enSub").innerHTML =
      subs.length > 1
        ? [["all", "All subjects"], ...subs.map((s) => [s, s])]
            .map(
              ([v, l]) =>
                `<button type="button" class="bcc-en-chip${st.sub === v ? " on" : ""}" data-sub="${esc(v)}">${esc(l)}</button>`,
            )
            .join("")
        : "";
    const term = st.q.trim().toLowerCase();
    const list = inCls
      .filter(
        (r) =>
          (st.sub === "all" || r.subject_name === st.sub) &&
          (!term ||
            (
              r.search ||
              `${r.title} ${r.chapter || ""} ${r.subject_name}`.toLowerCase()
            ).includes(term)),
      )
      .sort(
        (a, b) =>
          a.class_no - b.class_no ||
          String(a.subject_name).localeCompare(b.subject_name) ||
          String(a.chapter || "").localeCompare(
            String(b.chapter || ""),
            undefined,
            { numeric: true },
          ) ||
          String(a.title).localeCompare(b.title),
      );
    q("#enList").innerHTML = list.length
      ? `<div class="bcc-en-grid">${list.map((r) => `<a class="bcc-en-card" href="${esc(href(r))}"><small>${esc(clsName(r.class_no))} · ${esc(r.subject_name || "")}${r.chapter ? " · " + esc(r.chapter) : ""}</small><h3>${esc(r.title)}</h3>${r.intro ? `<p>${esc(r.intro)}</p>` : ""}</a>`).join("")}</div>`
      : `<div class="empty"><i class="fa-solid fa-book-open-reader"></i>${rows.length ? "No study notes match your search." : "No study notes have been published yet."}</div>`;
  }
  root.addEventListener("click", (e) => {
    const c = e.target.closest("[data-cls]"),
      s = e.target.closest("[data-sub]");
    if (c) {
      st.cls = c.dataset.cls;
      st.sub = "all";
      draw();
    }
    if (s) {
      st.sub = s.dataset.sub;
      draw();
    }
  });
  q("#enQ").addEventListener("input", (e) => {
    st.q = e.target.value;
    draw();
  });
  draw();
}
