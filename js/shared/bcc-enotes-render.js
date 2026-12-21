// eNotes article renderer. Input is the stored block list (never HTML); every piece of text is escaped here, every URL is rebuilt from a
// validated id or path, so an article can not carry a script, an event handler or an arbitrary iframe.
import { call } from "../core/firebase-client.js";
import { VIDEO_ID } from "./bcc-enotes-youtube.js";
import { whenNearViewport } from "./ui.js";
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const IMG_PATH =
  /^bcc-enotes\/(?:images|private-images\/[0-9a-f-]{36})\/[0-9a-f-]{36}\.(png|jpg|gif|webp)$/;
const requestedImages = new WeakSet();
export function hydrateEnoteImages(
  root,
  id,
  preview = false,
  progressive = false,
) {
  const imageRequests = new Map();
  for (const img of root.querySelectorAll("[data-enote-image]")) {
    const path = img.dataset.enoteImage;
    if (!IMG_PATH.test(path) || requestedImages.has(img)) continue;
    requestedImages.add(img);
    const load = async () => {
      try {
        const fetch = () =>
          call("readEnoteImage", { id: id || null, path, preview });
        if (progressive && !imageRequests.has(path))
          imageRequests.set(path, fetch());
        const photo = await (progressive ? imageRequests.get(path) : fetch());
        if (
          img.isConnected &&
          ["image/png", "image/jpeg", "image/gif", "image/webp"].includes(
            photo?.contentType,
          ) &&
          /^[A-Za-z0-9+/=]+$/.test(photo.base64 || "")
        )
          img.src = `data:${photo.contentType};base64,${photo.base64}`;
      } catch {}
    };
    if (progressive) {
      img.classList.add("bcc-en-deferred-img");
      whenNearViewport(img, load);
    } else {
      load();
    }
  }
}
const metric = (n, min, max) =>
  typeof n === "number" && Number.isFinite(n)
    ? Math.min(max, Math.max(min, n))
    : null;
const hex = (value) =>
  typeof value === "string" && /^[0-9a-f]{6}$/i.test(value) ? "#" + value : "";
const tagSet = new Set([
  "mrow",
  "mi",
  "mn",
  "mo",
  "mtext",
  "mfrac",
  "msqrt",
  "mroot",
  "msub",
  "msup",
  "msubsup",
]);
const attrs = (properties) =>
  properties.length ? ` style="${properties.join(";")}"` : "";
function layoutAttrs(p = {}, defaults = []) {
  const rules = [...defaults];
  if (["left", "center", "right", "justify", "start", "end"].includes(p.align))
    rules.push("text-align:" + p.align);
  for (const [name, rule, min, max] of [
    ["before", "margin-block-start", 0, 160],
    ["after", "margin-block-end", 0, 160],
    ["left", "margin-left", 0, 220],
    ["right", "margin-right", 0, 220],
    ["first", "text-indent", -100, 180],
  ]) {
    const n = metric(p[name], min, max);
    if (n !== null)
      rules.push(
        `${rule}:${["left", "right", "first"].includes(name) ? `clamp(${Math.min(0, n)}pt,${n}pt,${n < 0 ? 0 : 35}%)` : n + "pt"}`,
      );
  }
  const linePt = metric(p.linePt, 6, 100);
  const line = metric(p.line, 0.65, 5);
  if (linePt !== null) rules.push(`line-height:${linePt}pt`);
  else if (line !== null) rules.push(`line-height:${line}`);
  return (
    (p.rtl === true ? ' dir="rtl"' : p.rtl === false ? ' dir="ltr"' : "") +
    attrs(rules)
  );
}
function renderMath(nodes, depth = 0) {
  if (depth > 20 || !Array.isArray(nodes)) return "";
  return nodes
    .slice(0, 500)
    .map((n) =>
      tagSet.has(n?.tag)
        ? `<${n.tag}>${n.children ? renderMath(n.children, depth + 1) : esc(n.text)}</${n.tag}>`
        : "",
    )
    .join("");
}
const math = (nodes, display = "inline") =>
  `<math display="${display}"><mrow>${renderMath(nodes)}</mrow></math>`;
const runs = (rs) =>
  (rs || [])
    .map((r) => {
      if (r.math) return math(r.math);
      let h = esc(r.t).replace(/\n/g, "<br>");
      if (r.b) h = `<strong>${h}</strong>`;
      if (r.i) h = `<em>${h}</em>`;
      if (r.u) h = `<u>${h}</u>`;
      if (r.strike) h = `<s>${h}</s>`;
      if (r.script === "sub" || r.script === "sup")
        h = `<${r.script}>${h}</${r.script}>`;
      const styles = [];
      if (hex(r.color)) styles.push("color:" + hex(r.color));
      if (hex(r.highlight)) styles.push("background-color:" + hex(r.highlight));
      const size = metric(r.size, 5, 120);
      if (size !== null) styles.push(`font-size:${size}pt`);
      if (
        typeof r.font === "string" &&
        /^[A-Za-z][A-Za-z0-9 -]{0,47}$/.test(r.font)
      )
        styles.push(`font-family:${r.font}, Arial, sans-serif`);
      if (styles.length || r.rtl)
        h = `<span${r.rtl ? ' dir="rtl"' : ""}${attrs(styles)}>${h}</span>`;
      if (r.href && /^(https?:|mailto:)/i.test(r.href))
        h = `<a href="${esc(r.href)}" target="_blank" rel="noopener noreferrer">${h}</a>`;
      return h;
    })
    .join("");
function video(b) {
  if (!VIDEO_ID.test(b.video_id || "")) return "";
  const id = b.video_id;
  return `<figure class="bcc-en-video" data-vid="${id}">
        <button type="button" class="bcc-en-thumb" aria-label="Play video">
            <img src="https://i.ytimg.com/vi/${id}/hqdefault.jpg" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.closest('.bcc-en-video').classList.add('nothumb')">
            <span class="bcc-en-play"><svg viewBox="0 0 68 48" width="68" height="48" aria-hidden="true"><path d="M66 7.5a8.5 8.5 0 0 0-6-6C54.7 0 34 0 34 0S13.3 0 8 1.5a8.5 8.5 0 0 0-6 6C.6 12.8.6 24 .6 24s0 11.2 1.4 16.5a8.5 8.5 0 0 0 6 6C13.3 48 34 48 34 48s20.7 0 26-1.5a8.5 8.5 0 0 0 6-6C67.4 35.2 67.4 24 67.4 24s0-11.2-1.4-16.5z" fill="#f00"/><path d="M27 34V14l18 10z" fill="#fff"/></svg></span>
        </button>
        <figcaption>${b.caption ? esc(b.caption) + " · " : ""}<a href="https://www.youtube.com/watch?v=${id}" target="_blank" rel="noopener noreferrer">Open on YouTube</a></figcaption>
    </figure>`;
}
export function renderBlocks(blocks, resolveImage = null) {
  return (blocks || [])
    .map((b) => {
      switch (b.type) {
        case "heading": {
          const l = Math.min(4, Math.max(1, b.level | 0)) + 1;
          return `<h${l} class="bcc-en-h${l}"${layoutAttrs(b.layout)}>${Array.isArray(b.runs) ? runs(b.runs) : esc(b.text)}</h${l}>`;
        }
        case "paragraph":
          return `<p${layoutAttrs(b.layout)}>${runs(b.runs) || "<br>"}</p>`;
        case "callout":
          return `<aside class="bcc-en-callout"><i class="fa-solid fa-lightbulb" aria-hidden="true"></i><div>${runs(b.runs)}</div></aside>`;
        case "list":
          return `<${b.ordered ? "ol" : "ul"}>${(b.items || []).map((i) => `<li>${runs(i)}</li>`).join("")}</${b.ordered ? "ol" : "ul"}>`;
        case "wordList": {
          const tag = b.marker === "bullet" ? "ul" : "ol";
          const marker = {
            upperLetter: "A",
            lowerLetter: "a",
            upperRoman: "I",
            lowerRoman: "i",
          }[b.marker];
          const level = metric(b.level, 0, 8) || 0;
          return `<${tag}${tag === "ol" ? ` start="${Math.trunc(metric(b.start, 1, 9999) || 1)}"${marker ? ` type="${marker}"` : ""}` : ""} style="padding-inline-start:${28 + level * 16}px">${(b.items || []).map((item) => `<li${layoutAttrs(item.layout)}>${runs(item.runs)}</li>`).join("")}</${tag}>`;
        }
        case "table":
          return `<div class="bcc-en-table"><table><tbody>${(b.rows || []).map((r, n) => `<tr>${r.map((c) => (n === 0 ? `<th>${esc(c)}</th>` : `<td>${esc(c).replace(/\n/g, "<br>")}</td>`)).join("")}</tr>`).join("")}</tbody></table></div>`;
        case "wordTable": {
          const cols = (b.columns || []).map((n) => metric(n, 0, 1000) || 0);
          const sum = cols.reduce((a, n) => a + n, 0);
          const colgroup = sum
            ? `<colgroup>${cols.map((n) => `<col style="width:${(n / sum) * 100}%">`).join("")}</colgroup>`
            : "";
          const rows = b.rows
            .map(
              (row) =>
                `<tr>${row.cells
                  .map((c) => {
                    const tag = row.header ? "th" : "td";
                    const fill = hex(c.fill);
                    const align = {
                      top: "top",
                      center: "middle",
                      bottom: "bottom",
                    }[c.valign];
                    const styles = [
                      ...(fill ? ["background-color:" + fill] : []),
                      ...(align ? ["vertical-align:" + align] : []),
                    ];
                    return `<${tag} colspan="${Math.trunc(metric(c.colspan, 1, 24) || 1)}" rowspan="${Math.trunc(metric(c.rowspan, 1, 120) || 1)}"${attrs(styles)}>${renderBlocks(c.blocks, resolveImage)}</${tag}>`;
                  })
                  .join("")}</tr>`,
            )
            .join("");
          return `<div class="bcc-en-table bcc-word-table"><table>${colgroup}<tbody>${rows}</tbody></table></div>`;
        }
        case "image": {
          const src = resolveImage?.(b);
          const width = metric(b.width, 1, 900);
          const source = src
            ? `src="${esc(src)}"`
            : IMG_PATH.test(b.path)
              ? `data-enote-image="${esc(b.path)}"`
              : "";
          return source
            ? `<figure class="bcc-en-img"${layoutAttrs(b.layout)}><img ${source} alt="${esc(b.alt)}" loading="lazy"${width ? ` style="width:${width}pt"` : ""}>${b.caption ? `<figcaption>${esc(b.caption)}</figcaption>` : ""}</figure>`
            : "";
        }
        case "equation":
          return `<div class="bcc-word-equation"${layoutAttrs(b.layout)}>${math(b.math, "block")}</div>`;
        case "pageBreak":
          return '<div class="bcc-word-page-break" role="separator" aria-label="Page break"></div>';
        case "youtube":
          return video(b);
        case "divider":
          return "<hr>";
        default:
          return "";
      }
    })
    .join("\n");
}
/** Click-to-play: the thumbnail is replaced by the privacy-friendly embedded player inside the article. Nothing loads from YouTube until the reader clicks. */
export function wireVideos(root) {
  root.querySelectorAll(".bcc-en-video .bcc-en-thumb").forEach((btn) =>
    btn.addEventListener("click", () => {
      const fig = btn.closest(".bcc-en-video"),
        id = fig.dataset.vid;
      if (!VIDEO_ID.test(id)) return;
      const wrap = document.createElement("div");
      wrap.className = "bcc-en-frame";
      const f = document.createElement("iframe");
      f.src = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&modestbranding=1&playsinline=1`;
      f.title = "YouTube video";
      f.allow =
        "accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen";
      f.allowFullscreen = true;
      f.referrerPolicy = "strict-origin-when-cross-origin";
      f.loading = "lazy";
      wrap.append(f);
      btn.replaceWith(wrap);
    }),
  );
}
export const articleHtml = (article, resolveImage) => {
  const fromWord = article.blocks?.some(
    (b) =>
      b.layout ||
      /^word/.test(b.type) ||
      ["pageBreak", "equation"].includes(b.type),
  );
  return `<article class="bcc-en-article${fromWord ? " bcc-word-article" : ""}" aria-label="${esc(article.title || "Study Notes")}"><div class="bcc-en-body" dir="auto">${renderBlocks(article.blocks, resolveImage)}</div></article>`;
};
