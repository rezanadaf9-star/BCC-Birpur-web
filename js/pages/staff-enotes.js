// Admin / teacher eNotes manager: library of articles + a block editor (headings, paragraphs, lists, tables, images, YouTube videos, notes, dividers)
// with DOCX import and a live preview. Everything is saved through the bccEnotes* Cloud Functions (validated and sanitised on the server).
import { mountShell } from "../shared/shell.js";
import { rows as qrows, one, col, query, where, orderBy } from "../core/db.js";
import { fn } from "../shared/api.js";
import { myClasses, classCards, label } from "../shared/classes-ui.js";
import {
  $,
  $$,
  esc,
  toast,
  empty,
  skeleton,
  modal,
  fmtDate,
} from "../shared/ui.js";
import { parseYouTube } from "../shared/bcc-enotes-youtube.js";
import {
  articleHtml,
  renderBlocks,
  hydrateEnoteImages,
  wireVideos,
} from "../shared/bcc-enotes-render.js";
const role = document.documentElement.dataset.role,
  isAdmin = role === "admin";
const { me, content } = await mountShell({
  role,
  active: "enotes.html",
  title: "eNotes",
  subtitle: "Learning Center",
});
const classNo = new URLSearchParams(location.search).get("class");
const A = "bcc_enotes_articles";
if (!classNo) {
  content.innerHTML = `<section class="card"><div class="card-head"><h3>Select a class</h3></div>${classCards(await myClasses(me), (c) => `?class=${c.class_no}`)}</section>`;
} else {
  const cno = Number(classNo);
  const subs = await qrows(
    query(col("subjects"), where("class_no", "==", cno), orderBy("name")),
  );
  content.innerHTML = `<section class="card"><div class="card-head"><div><a class="tag" href="enotes.html">← Classes</a> <h3 style="display:inline;margin-left:8px">${esc(label(classNo))} · eNotes</h3></div><button class="btn y sm" id="add"><i class="fa-solid fa-plus"></i> New eNote</button></div><div id="list">${skeleton(3)}</div></section>`;
  const VIS = {
    public: ["Public", "g"],
    students: ["Students only", "y"],
    draft: ["Draft", ""],
  };
  async function load() {
    let data;
    try {
      data = await qrows(query(col(A), where("class_no", "==", cno)));
    } catch (e) {
      $("#list").innerHTML = empty(
        "fa-triangle-exclamation",
        "Could not load eNotes.",
      );
      return;
    }
    data.sort((a, b) =>
      String(b.updated_at).localeCompare(String(a.updated_at)),
    );
    $("#list").innerHTML = data.length
      ? `<div class="table-wrap"><table class="t"><thead><tr><th>Title</th><th>Subject</th><th>Who can read</th><th>Updated</th><th></th></tr></thead><tbody>${data.map((r) => `<tr><td>${esc(r.title)}${r.chapter ? `<div style="font-size:12px;color:var(--muted)">${esc(r.chapter)}</div>` : ""}</td><td>${esc(r.subject_name)}</td><td><span class="tag ${(VIS[r.visibility] || [])[1] || ""}">${esc((VIS[r.visibility] || ["?"])[0])}</span></td><td>${fmtDate(r.updated_at)}</td><td style="white-space:nowrap"><button class="btn ghost sm" data-e="${r.id}">Edit</button> <a class="btn ghost sm" target="_blank" rel="noopener" href="../bcc-enotes/article.html?id=${r.id}">Open</a>${isAdmin ? ` <button class="btn red sm" data-d="${r.id}">Delete</button>` : ""}</td></tr>`).join("")}</tbody></table></div>`
      : empty("fa-book-open-reader", "No eNotes for this class yet.");
    $$("[data-e]").forEach(
      (b) => (b.onclick = () => edit(data.find((x) => x.id === b.dataset.e))),
    );
    $$("[data-d]").forEach(
      (b) =>
        (b.onclick = async () => {
          if (
            !confirm("Delete this eNote for everyone? This cannot be undone.")
          )
            return;
          try {
            await fn("bccEnotesDelete", { id: b.dataset.d });
            toast("Deleted", "ok");
            load();
          } catch (error) {
            toast(error.message, "err");
          }
        }),
    );
  }
  $("#add").onclick = () => edit(null);
  const BLOCKS = [
    ["heading", "Heading"],
    ["paragraph", "Paragraph"],
    ["list", "List"],
    ["youtube", "YouTube video"],
    ["callout", "Important note"],
    ["table", "Table"],
    ["divider", "Divider"],
  ];
  const plain = (rs) => (rs || []).map((r) => r.t).join("");
  const listText = (b) => (b.items || []).map(plain).join("\n");
  async function edit(row) {
    let blocks = [],
      source = row && row.source ? row.source : null;
    if (row) {
      const body = await one(A, row.id, "content", "body");
      blocks = body ? body.blocks : [];
    }
    const m =
      modal(`<div class="bcc-en-editor" style="width:min(860px,94vw)"><h3 style="margin-top:0">${row ? "Edit eNote" : "New eNote"}</h3>
          <div class="grid grid-cols-2" style="gap:10px"><label>Subject<select id="fs" class="input">${subs.map((s) => `<option value="${s.id}" ${row && row.subject_id === s.id ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select></label>
          <label>Who can read it<select id="fv" class="input"><option value="draft">Draft (only staff)</option><option value="students">Students of this class</option><option value="public">Public (anyone, no login)</option></select></label>
          <label>Title<input id="ft" class="input" maxlength="160" value="${esc(row ? row.title : "")}"></label><label>Chapter / topic<input id="fc" class="input" maxlength="120" value="${esc(row ? row.chapter || "" : "")}"></label></div>
          <label>Short introduction<input id="fi" class="input" maxlength="600" value="${esc(row ? row.intro || "" : "")}"></label>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin:12px 0"><label class="btn ghost sm" style="cursor:pointer"><i class="fa-solid fa-file-word"></i> Import .docx<input id="fd" type="file" accept=".docx" hidden></label><button class="btn ghost sm" id="fp" type="button"><i class="fa-solid fa-eye"></i> Preview</button><span id="fsrc" style="font-size:12px;color:var(--muted);align-self:center">${source ? "Source: " + esc(source.name) : ""}</span></div>
          <div id="fb"></div><div id="fpv" hidden></div>
          <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button class="btn ghost" id="fx" type="button">Cancel</button><button class="btn" id="fsv" type="button">Save</button></div></div>`);
    m.addEventListener(
      "click",
      (e) => {
        if (e.target === m) e.stopImmediatePropagation();
      },
      true,
    ); // a click outside must not throw away an unsaved article
    $("#fv", m).value = row ? row.visibility : "draft";
    const menu = (btn, at) => {
      $$(".bcc-en-menu").forEach((x) => x.remove());
      const r = btn.getBoundingClientRect(),
        d = document.createElement("div");
      d.className = "bcc-en-menu";
      d.style.left = Math.min(r.left, innerWidth - 300) + "px";
      d.style.top = Math.min(r.bottom + 4, innerHeight - 230) + "px";
      d.innerHTML = BLOCKS.map(
        ([k, l]) => `<button type="button" data-k="${k}">${l}</button>`,
      ).join("");
      d.onclick = (e) => {
        const k = e.target.dataset.k;
        if (!k) return;
        syncFromDom();
        blocks.splice(at, 0, blank(k));
        d.remove();
        draw();
      };
      document.body.append(d);
      setTimeout(
        () =>
          document.addEventListener("click", () => d.remove(), { once: true }),
        0,
      );
    };
    const blank = (k) =>
      ({
        heading: { type: "heading", level: 2, text: "" },
        paragraph: { type: "paragraph", runs: [{ t: "" }] },
        list: { type: "list", ordered: false, items: [[{ t: "" }]] },
        youtube: { type: "youtube", video_id: "", url: "", caption: "" },
        callout: { type: "callout", runs: [{ t: "" }] },
        table: {
          type: "table",
          rows: [
            ["", ""],
            ["", ""],
          ],
        },
        divider: { type: "divider" },
      })[k];
    // read what the person typed back into the block list before any re-draw
    function syncFromDom() {
      $$(".blk", m).forEach((el) => {
        const i = Number(el.dataset.i),
          b = blocks[i];
        if (!b) return;
        const v = (s) => {
          const e = $(s, el);
          return e ? e.value : null;
        };
        if (b.type === "heading") {
          const t = v("[data-f=text]");
          if (t !== null && t !== b.text) {
            b.text = t;
            delete b.runs;
          }
          b.level = Number(v("[data-f=level]")) || b.level;
        } else if (b.type === "paragraph" || b.type === "callout") {
          const t = v("[data-f=text]");
          if (t !== null && t !== plain(b.runs)) b.runs = [{ t }];
        } // untouched text keeps its Word formatting
        else if (b.type === "list") {
          const t = v("[data-f=text]");
          if (t !== null) {
            if (t !== listText(b))
              b.items = t
                .split("\n")
                .filter((x) => x.trim())
                .map((x) => [{ t: x }]);
            b.ordered = $("[data-f=ordered]", el).checked;
          }
        } else if (b.type === "youtube") {
          const u = v("[data-f=url]");
          if (u !== null) {
            b.url = u;
            const p = parseYouTube(u);
            if (p) b.video_id = p.id;
          }
          b.caption = v("[data-f=caption]") ?? b.caption;
        } else if (b.type === "table") {
          const t = v("[data-f=text]");
          if (t !== null && t !== b.rows.map((r) => r.join("\t")).join("\n"))
            b.rows = t
              .split("\n")
              .filter((x) => x.trim())
              .map((r) => r.split("\t"));
        } else if (b.type === "image") {
          b.alt = v("[data-f=alt]") ?? b.alt;
          b.caption = v("[data-f=caption]") ?? b.caption;
        }
      });
    }
    const blockHtml = (b, i) => {
      const head = (t, extra = "") =>
        `<div class="blk-head"><span>${t}</span>${extra}<span class="sp"></span><button type="button" class="btn ghost sm" data-up="${i}" ${i === 0 ? "disabled" : ""} aria-label="Move up"><i class="fa-solid fa-arrow-up"></i></button><button type="button" class="btn ghost sm" data-dn="${i}" ${i === blocks.length - 1 ? "disabled" : ""} aria-label="Move down"><i class="fa-solid fa-arrow-down"></i></button><button type="button" class="btn red sm" data-rm="${i}" aria-label="Remove block"><i class="fa-solid fa-trash"></i></button></div>`;
      if (b.type === "heading")
        return (
          head(
            "Heading",
            `<select class="input" data-f="level" style="width:auto"><option value="1" ${b.level === 1 ? "selected" : ""}>Title</option><option value="2" ${b.level === 2 ? "selected" : ""}>Section</option><option value="3" ${b.level === 3 ? "selected" : ""}>Sub-section</option><option value="4" ${b.level === 4 ? "selected" : ""}>Small heading</option></select>`,
          ) +
          `<input class="input" data-f="text" maxlength="300" value="${esc(b.text)}">`
        );
      if (b.type === "paragraph" || b.type === "callout")
        return (
          head(b.type === "callout" ? "Important note" : "Paragraph") +
          `<textarea class="input" data-f="text" rows="4">${esc(plain(b.runs))}</textarea>${(b.runs || []).some((r) => r.b || r.i || r.u || r.href) ? '<div style="font-size:11px;color:var(--muted)">Formatting from the Word file (bold, italic, links) is kept until you edit this text.</div>' : ""}`
        );
      if (b.type === "list")
        return (
          head(
            "List",
            `<label style="text-transform:none"><input type="checkbox" data-f="ordered" ${b.ordered ? "checked" : ""}> numbered</label>`,
          ) +
          `<textarea class="input" data-f="text" rows="4" placeholder="One item per line">${esc(listText(b))}</textarea>`
        );
      if (b.type === "youtube") {
        const p = parseYouTube(
          b.url || (b.video_id ? "https://youtu.be/" + b.video_id : ""),
        );
        return (
          head("YouTube video") +
          `<input class="input" data-f="url" placeholder="Paste a YouTube link" value="${esc(b.url || (b.video_id ? "https://youtu.be/" + b.video_id : ""))}"><input class="input" data-f="caption" maxlength="200" placeholder="Caption (optional)" value="${esc(b.caption || "")}" style="margin-top:6px"><div class="ytprev">${p ? `<img src="${esc(p.thumb)}" alt=""><span>Valid link. The video id is ${esc(p.id)}.</span>` : '<span style="color:var(--red)">Paste a valid YouTube link (youtube.com or youtu.be).</span>'}</div>`
        );
      }
      if (b.type === "table")
        return (
          head("Table (from the Word file)") +
          `<textarea class="input" data-f="text" rows="${Math.min(8, (b.rows || []).length + 1)}" style="white-space:pre;font-family:monospace">${esc((b.rows || []).map((r) => r.join("\t")).join("\n"))}</textarea><div style="font-size:11px;color:var(--muted)">One row per line, columns separated by a tab. The first row is the heading row.</div>`
        );
      if (b.type === "image")
        return (
          head("Image (from the Word file)") +
          `<img data-enote-image="${esc(b.path)}" alt="" style="max-height:120px;border-radius:8px"><input class="input" data-f="alt" placeholder="Describe the image" maxlength="300" value="${esc(b.alt || "")}" style="margin-top:6px"><input class="input" data-f="caption" placeholder="Caption (optional)" maxlength="300" value="${esc(b.caption || "")}" style="margin-top:6px">`
        );
      if (["wordTable", "wordList", "equation", "pageBreak"].includes(b.type))
        return (
          head(
            {
              wordTable: "Word table",
              wordList: "Word list",
              equation: "Word equation",
              pageBreak: "Word page break",
            }[b.type],
          ) +
          `<div class="bcc-en-article bcc-word-article">${renderBlocks([b])}</div>`
        );
      return head("Divider");
    };
    function draw() {
      const ins = (at) =>
        `<div class="ins"><button type="button" data-ins="${at}">+ Insert here</button></div>`;
      $("#fb", m).innerHTML =
        (blocks.length
          ? blocks
              .map(
                (b, i) =>
                  ins(i) +
                  `<div class="blk" data-i="${i}">${blockHtml(b, i)}</div>`,
              )
              .join("")
          : "") + ins(blocks.length);
      hydrateEnoteImages($("#fb", m), row?.id, true);
    }
    draw();
    m.addEventListener("click", (e) => {
      const t = e.target.closest("button");
      if (!t) return;
      const n = (k) =>
        t.dataset[k] !== undefined ? Number(t.dataset[k]) : null;
      if (n("ins") !== null) return menu(t, n("ins"));
      if (n("up") !== null) {
        syncFromDom();
        const i = n("up");
        [blocks[i - 1], blocks[i]] = [blocks[i], blocks[i - 1]];
        draw();
      }
      if (n("dn") !== null) {
        syncFromDom();
        const i = n("dn");
        [blocks[i + 1], blocks[i]] = [blocks[i], blocks[i + 1]];
        draw();
      }
      if (n("rm") !== null) {
        syncFromDom();
        blocks.splice(n("rm"), 1);
        draw();
      }
    });
    m.addEventListener("change", (e) => {
      if (e.target.matches("[data-f=url]")) {
        syncFromDom();
        draw();
      }
    });
    $("#fp", m).onclick = () => {
      const pv = $("#fpv", m);
      syncFromDom();
      if (!pv.hidden) {
        pv.hidden = true;
        $("#fb", m).hidden = false;
        $("#fp", m).innerHTML = '<i class="fa-solid fa-eye"></i> Preview';
        return;
      }
      pv.innerHTML = articleHtml({
        class_no: cno,
        subject_name: $("#fs", m).selectedOptions[0].text,
        chapter: $("#fc", m).value,
        title: $("#ft", m).value || "Untitled",
        intro: $("#fi", m).value,
        blocks: blocks.filter((b) => b.type !== "youtube" || b.video_id),
      });
      hydrateEnoteImages(pv, row?.id, true);
      wireVideos(pv);
      pv.hidden = false;
      $("#fb", m).hidden = true;
      $("#fp", m).innerHTML = '<i class="fa-solid fa-pen"></i> Back to editing';
    };
    $("#fx", m).onclick = () => m.remove();
    $("#fd", m).onchange = async (e) => {
      const f = e.target.files[0];
      e.target.value = "";
      if (!f) return;
      if (f.size > 6 * 1024 * 1024)
        return toast("The file is larger than 6 MB.", "err");
      syncFromDom();
      let replace = true;
      if (blocks.length)
        replace = confirm(
          "This article already has content.\n\nOK = replace it with the Word file.\nCancel = add the Word file at the end and keep what you have.",
        );
      const b64 = await new Promise((res, rej) => {
        const r = new FileReader();
        r.onload = () => res(String(r.result).split(",")[1]);
        r.onerror = rej;
        r.readAsDataURL(f);
      });
      $("#fsrc", m).textContent = "Converting…";
      try {
        const r = await fn("bccEnotesDocx", {
          class_no: cno,
          name: f.name,
          file_b64: b64,
        });
        const incoming = r.blocks;
        if (
          replace &&
          !$("#ft", m).value &&
          incoming[0]?.type === "heading" &&
          incoming[0].level === 1
        )
          $("#ft", m).value = incoming[0].text.slice(0, 160);
        blocks = replace ? incoming : blocks.concat(incoming);
        source = r.source;
        $("#fsrc", m).textContent =
          `Source: ${f.name}. ${r.count} blocks${r.warnings.length ? " (" + r.warnings.join("; ") + ")" : ""}. Review before saving.`;
        draw();
      } catch (error) {
        $("#fsrc", m).textContent = "";
        toast(error.message, "err");
      }
    };
    $("#fsv", m).onclick = async () => {
      syncFromDom();
      const btn = $("#fsv", m);
      btn.disabled = true;
      try {
        await fn("bccEnotesSave", {
          id: row ? row.id : undefined,
          class_no: cno,
          subject_id: $("#fs", m).value,
          title: $("#ft", m).value,
          chapter: $("#fc", m).value,
          intro: $("#fi", m).value,
          visibility: $("#fv", m).value,
          blocks: blocks.map((b) =>
            b.type === "youtube"
              ? {
                  type: "youtube",
                  url: b.url || "https://youtu.be/" + b.video_id,
                  caption: b.caption,
                }
              : b,
          ),
          source: source ? { path: source.path, name: source.name } : undefined,
        });
        m.remove();
        toast("Saved", "ok");
        load();
      } catch (error) {
        toast(error.message, "err");
        btn.disabled = false;
      }
    };
  }
  load();
}
