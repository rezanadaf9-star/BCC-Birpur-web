"use strict";
// eNotes: structured learning articles (separate from the generic Notes / Homework / Lectures).
//   bcc_enotes_articles/{id}   class_no, subject_id, subject_name, chapter, title, intro, block_count, source{path,name}|null,
//                              visibility 'public' | 'students' | 'draft', revision, created_by, created_at, updated_at, search
//   bcc_enotes_articles/{id}/content/body   { blocks[] }   kept apart so that a library list stays small (a Firestore document is limited to 1 MB)
//   Storage  bcc-enotes/private-images/{import}/{uuid}.ext   served through readEnoteImage
//            bcc-enotes/source/{uuid}.docx                   the original upload, kept for the content manager (staff read only)
// Article content is a list of BLOCKS, never HTML. Every block is validated and rebuilt here (allow-list), so stored content cannot carry
// scripts, event handlers, iframes or arbitrary URLs. YouTube blocks hold only a validated 11-character video id.
const { onCall } = require("./safe-call");
const {
  admin,
  db,
  HttpsError,
  callOpts,
  throttle,
  nowIso,
  int,
  str,
  bad,
  requireSession,
  audit,
  currentClassAccess,
  validSessionId,
} = require("./common");
const { imagePaths, legacyImage, stagedImage } = require("./media-readers");
const crypto = require("crypto");
const { parseYouTube, ID } = require("./bcc-enotes-youtube");
const { convertDocx } = require("./bcc-enotes-docx");

const COL = "bcc_enotes_articles";
const VIS = ["public", "students", "draft"];
const MAX_BLOCKS = 400,
  MAX_TEXT = 20000,
  MAX_JSON = 700 * 1024,
  MAX_DOCX = 6 * 1024 * 1024;
const bucket = () => admin.storage().bucket();

const cleanText = (v, max = MAX_TEXT) =>
  String(v == null ? "" : v)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .slice(0, max);
const clamp = (value, min, max) =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : undefined;
const pick = (value, list) => (list.includes(value) ? value : undefined);
const present = (obj) =>
  Object.fromEntries(
    Object.entries(obj).filter(([, value]) => value !== undefined),
  );
const hex = (value) =>
  typeof value === "string" && /^[0-9a-f]{6}$/i.test(value) ? value : undefined;
const MATH_TAGS = [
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
];
function cleanMath(nodes, level = 0) {
  if (!Array.isArray(nodes) || level > 20) return [];
  return nodes
    .slice(0, 500)
    .filter((node) => node && MATH_TAGS.includes(node.tag))
    .map((node) =>
      node.children
        ? { tag: node.tag, children: cleanMath(node.children, level + 1) }
        : { tag: node.tag, text: cleanText(node.text, 200) },
    );
}
function cleanLayout(p = {}) {
  if (!p || typeof p !== "object") return {};
  return present({
    align: pick(p.align, [
      "left",
      "center",
      "right",
      "justify",
      "start",
      "end",
    ]),
    rtl: typeof p.rtl === "boolean" ? p.rtl : undefined,
    before: clamp(p.before, 0, 160),
    after: clamp(p.after, 0, 160),
    line: clamp(p.line, 0.65, 5),
    linePt: clamp(p.linePt, 6, 100),
    left: clamp(p.left, 0, 220),
    right: clamp(p.right, 0, 220),
    first: clamp(p.first, -100, 180),
  });
}
function cleanRuns(runs) {
  if (!Array.isArray(runs)) throw bad("A paragraph is not valid.");
  return runs
    .slice(0, 600)
    .map((r) => {
      if (r?.math) return { math: cleanMath(r.math) };
      const o = present({
        t: cleanText(r?.t, 4000),
        b: r?.b === true || r?.b === 1 ? 1 : undefined,
        i: r?.i === true || r?.i === 1 ? 1 : undefined,
        u: r?.u === true || r?.u === 1 ? 1 : undefined,
        strike: r?.strike === true || r?.strike === 1 ? 1 : undefined,
        rtl: r?.rtl === true ? true : undefined,
        size: clamp(r?.size, 5, 120),
        font:
          typeof r?.font === "string" &&
          /^[A-Za-z][A-Za-z0-9 -]{0,47}$/.test(r.font)
            ? r.font
            : undefined,
        color: hex(r?.color),
        highlight: hex(r?.highlight),
        script: pick(r?.script, ["sub", "sup"]),
      });
      if (typeof r?.href === "string") {
        try {
          const u = new URL(r.href);
          if (
            ["https:", "http:", "mailto:"].includes(u.protocol) &&
            !u.username &&
            !u.password
          )
            o.href = u.href.slice(0, 500);
        } catch {}
      }
      return o;
    })
    .filter((r) => r.t || r.math?.length);
}

function validateBlocks(input, { privateImages = false } = {}) {
  if (!Array.isArray(input) || input.length > MAX_BLOCKS)
    throw bad(`A document can have at most ${MAX_BLOCKS} blocks.`);
  const clean = (b, depth = 0) => {
    if (depth > 4 || !b) throw bad("Invalid document block.");
    const layout = cleanLayout(b.layout);
    switch (b.type) {
      case "heading":
        return {
          type: "heading",
          level: Math.trunc(clamp(Number(b.level), 1, 4) || 2),
          text: cleanText(b.text, 300),
          ...(Array.isArray(b.runs) ? { runs: cleanRuns(b.runs) } : {}),
          layout,
        };
      case "paragraph":
      case "callout":
        return {
          type: b.type,
          runs: cleanRuns(b.runs || [{ t: b.text }]),
          layout,
        };
      case "list":
      case "wordList":
        if (!Array.isArray(b.items) || b.items.length > 200)
          throw bad("Invalid document list.");
        return present({
          type: "wordList",
          marker:
            pick(b.marker, [
              "bullet",
              "decimal",
              "upperLetter",
              "lowerLetter",
              "upperRoman",
              "lowerRoman",
            ]) || (b.type === "list" && !b.ordered ? "bullet" : "decimal"),
          start: clamp(b.start, 1, 9999),
          level: clamp(b.level, 0, 8),
          items: b.items.map((i) => ({
            runs: cleanRuns(
              Array.isArray(i) ? i : b.type === "list" ? [{ t: i }] : i.runs,
            ),
            layout: cleanLayout(i?.layout),
          })),
        });
      case "table":
      case "wordTable": {
        if (!Array.isArray(b.rows) || b.rows.length > 120)
          throw bad("Invalid document table.");
        return {
          type: "wordTable",
          columns: (Array.isArray(b.columns) ? b.columns : [])
            .slice(0, 24)
            .map((w) => clamp(w, 0, 1000) || 0),
          rows: b.rows.map((r, index) => ({
            header: Array.isArray(r) ? index === 0 : !!r.header,
            cells: (Array.isArray(r) ? r : r.cells || [])
              .slice(0, 24)
              .map((c) => {
                if (Array.isArray(r))
                  return {
                    colspan: 1,
                    rowspan: 1,
                    blocks: [
                      { type: "paragraph", runs: [{ t: cleanText(c, 1000) }] },
                    ],
                  };
                return present({
                  colspan: Math.trunc(clamp(c.colspan, 1, 24) || 1),
                  rowspan: Math.trunc(clamp(c.rowspan, 1, 120) || 1),
                  fill: hex(c.fill),
                  valign: pick(c.valign, ["top", "center", "bottom"]),
                  blocks: (Array.isArray(c.blocks) ? c.blocks : [])
                    .slice(0, 50)
                    .map((x) => clean(x, depth + 1)),
                });
              }),
          })),
        };
      }
      case "image": {
        if (
          !privateImages &&
          !(legacyImage.test(b.path || "") || stagedImage.test(b.path || ""))
        )
          throw bad("Invalid document image.");
        if (
          privateImages &&
          (!Number.isInteger(b.image_index) ||
            b.image_index < 0 ||
            b.image_index >= 600)
        )
          throw bad("Invalid document image.");
        return present({
          type: "image",
          ...(privateImages
            ? { image_index: b.image_index }
            : { path: b.path }),
          alt: cleanText(b.alt, 300),
          caption: cleanText(b.caption, 300),
          width: clamp(b.width, 1, 900),
          layout,
        });
      }
      case "youtube": {
        const parsed =
          b.video_id && ID.test(String(b.video_id))
            ? { id: String(b.video_id) }
            : parseYouTube(String(b.url || ""));
        if (!parsed) throw bad("This is not a valid YouTube video link.");
        return {
          type: "youtube",
          video_id: parsed.id,
          caption: cleanText(b.caption, 200),
        };
      }
      case "equation":
        return { type: "equation", math: cleanMath(b.math), layout };
      case "pageBreak":
        return { type: "pageBreak" };
      case "divider":
        return { type: "divider" };
      default:
        throw bad("Unknown document block type.");
    }
  };
  const out = input.map((b) => clean(b));
  if (Buffer.byteLength(JSON.stringify(out)) > MAX_JSON)
    throw bad("This document is too large. Split it into two documents.");
  return out;
}
const plain = (blocks) =>
  blocks
    .map(
      (b) =>
        b.text ||
        (b.runs && b.runs.map((r) => r.t).join("")) ||
        (b.items &&
          b.items.map((i) => i.runs.map((r) => r.t).join("")).join(" ")) ||
        (b.rows &&
          b.rows
            .flatMap((row) => row.cells.map((c) => plain(c.blocks)))
            .join(" ")) ||
        "",
    )
    .join(" ");

exports.bccEnotesSave = onCall(callOpts, async (request) => {
  const me = await requireSession(request, ["admin", "teacher"]);
  throttle(me.uid, "enotes-save", 20, 60000);
  const b = request.data || {};
  const classNo = int(b.class_no, "Class", { min: -3, max: 12 });
  if (!currentClassAccess(me, classNo))
    throw new HttpsError(
      "permission-denied",
      "You are not allowed to publish eNotes for this class.",
    );
  const sub = await db.doc(`subjects/${String(b.subject_id || "")}`).get();
  if (!sub.exists || sub.get("class_no") !== classNo)
    throw bad("Choose a subject of this class.");
  const visibility = String(b.visibility || "draft");
  if (!VIS.includes(visibility)) throw bad("Choose who can read this eNote.");
  const blocks = validateBlocks(b.blocks || []);
  const row = {
    class_no: classNo,
    subject_id: sub.id,
    subject_name: sub.get("name") || "",
    chapter: str(b.chapter, "Chapter", { max: 120 }),
    title: str(b.title, "Title", { min: 1, max: 160 }),
    intro: str(b.intro, "Introduction", { max: 600 }),
    block_count: blocks.length,
    visibility,
    updated_at: nowIso(),
    updated_by: me.uid,
  };
  let source = null;
  if (b.source) {
    const sp = String(b.source.path || "");
    if (!/^bcc-enotes\/source\/[0-9a-f-]{36}\.docx$/.test(sp))
      throw bad("The source file is not valid.");
    source = { path: sp, name: cleanText(b.source.name, 160) };
  }
  row.search =
    `${row.title} ${row.chapter || ""} ${row.subject_name} ${plain(blocks).slice(0, 3000)}`.toLowerCase();
  if (b.id && !validSessionId(b.id)) throw bad("Invalid eNote.");
  const ref = b.id ? db.doc(`${COL}/${b.id}`) : db.collection(COL).doc();
  const body = ref.collection("content").doc("body");
  const paths = imagePaths(blocks);
  const importIds = [
    ...new Set(
      [...paths].map((path) => stagedImage.exec(path)?.[1]).filter(Boolean),
    ),
  ];
  if (importIds.length > 200)
    throw bad("This article references too many imports.");
  await db.runTransaction(async (tx) => {
    const [cur, previous] = await tx.getAll(ref, body);
    if (b.id && (!cur.exists || !currentClassAccess(me, cur.get("class_no"))))
      throw new HttpsError(
        "permission-denied",
        "You are not allowed to change this eNote.",
      );
    const oldPaths = imagePaths(previous.get("blocks"));
    const imports = importIds.length
      ? await tx.getAll(
          ...importIds.map((id) => db.doc(`bcc_enotes_imports/${id}`)),
        )
      : [];
    const byId = new Map(imports.map((doc) => [doc.id, doc]));
    for (const path of paths) {
      const staged = stagedImage.exec(path);
      if (!staged) {
        if (!oldPaths.has(path))
          throw bad(
            "Re-import any legacy image before adding it to this article.",
          );
        continue;
      }
      const record = byId.get(staged[1]);
      const bound = record.get("article_id");
      if (
        !record.exists ||
        !record.get("paths")?.includes(path) ||
        (bound
          ? bound !== ref.id
          : record.get("owner_uid") !== me.uid ||
            record.get("class_no") !== classNo)
      )
        throw new HttpsError(
          "permission-denied",
          "An image is not available for this article.",
        );
    }
    for (const record of imports) {
      if (!record.get("article_id"))
        tx.update(record.ref, { article_id: ref.id });
    }
    if (b.id) {
      if (source) row.source = source;
      row.revision = (cur.get("revision") || 1) + 1;
      tx.update(ref, row);
    } else {
      row.source = source;
      row.revision = 1;
      row.created_by = me.uid;
      row.created_at = nowIso();
      tx.set(ref, row);
    }
    tx.set(body, { blocks });
  });
  await audit(me.uid, b.id ? "enote_updated" : "enote_created", ref.id, {
    class_no: classNo,
    visibility,
  });
  return { ok: true, id: ref.id, revision: row.revision };
});

exports.bccEnotesDelete = onCall(callOpts, async (request) => {
  const me = await requireSession(request, ["admin"]);
  const ref = db.doc(`${COL}/${String((request.data || {}).id || "")}`);
  const s = await ref.get();
  if (!s.exists)
    throw new HttpsError("not-found", "This eNote no longer exists.");
  await ref.collection("content").doc("body").delete();
  await ref.delete();
  await audit(me.uid, "enote_deleted", ref.id, {
    class_no: s.get("class_no"),
    title: s.get("title"),
  });
  return { ok: true };
});

/** DOCX -> blocks (does not save an article). Keeps the original file and uploads embedded images, so the manager can review and edit before saving. */
exports.bccEnotesDocx = onCall(
  { ...callOpts, memory: "512MiB", timeoutSeconds: 120 },
  async (request) => {
    const me = await requireSession(request, ["admin", "teacher"]);
    throttle(me.uid, "enotes-docx", 6, 60000);
    const b = request.data || {};
    const classNo = int(b.class_no, "Class", { min: -3, max: 12 });
    if (!currentClassAccess(me, classNo))
      throw new HttpsError(
        "permission-denied",
        "You are not allowed to upload eNotes for this class.",
      );
    if (typeof b.file_b64 !== "string" || !b.file_b64)
      throw bad("Choose a .docx file.");
    if (b.file_b64.length > Math.ceil(MAX_DOCX / 3) * 4)
      throw bad("The file is larger than 6 MB.");
    const buf = Buffer.from(b.file_b64, "base64");
    if (!buf.length || buf.length > MAX_DOCX)
      throw bad("The file is empty or larger than 6 MB.");
    if (!/\.docx$/i.test(String(b.name || "")))
      throw bad("Only .docx files can be converted.");
    let conv;
    try {
      conv = convertDocx(buf);
    } catch {
      throw bad("This file could not be read as a Word document.");
    }
    const sourcePath = `bcc-enotes/source/${crypto.randomUUID()}.docx`;
    await bucket().file(sourcePath).save(buf, {
      contentType:
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      resumable: false,
    });
    const paths = [];
    const importId = crypto.randomUUID();
    for (const img of conv.images) {
      const p = `bcc-enotes/private-images/${importId}/${crypto.randomUUID()}.${img.ext}`;
      await bucket()
        .file(p)
        .save(img.data, {
          contentType: img.ext === "jpg" ? "image/jpeg" : `image/${img.ext}`,
          resumable: false,
        });
      paths.push(p);
    }
    const publishImages = (blocks) =>
      blocks.map((block) => {
        if (block.type === "image")
          return { ...block, path: paths[block.image_index] };
        if (block.type === "wordTable")
          return {
            ...block,
            rows: block.rows.map((row) => ({
              ...row,
              cells: row.cells.map((cell) => ({
                ...cell,
                blocks: publishImages(cell.blocks),
              })),
            })),
          };
        return block;
      });
    const blocks = validateBlocks(publishImages(conv.blocks));
    if (paths.length)
      await db.doc(`bcc_enotes_imports/${importId}`).create({
        owner_uid: me.uid,
        class_no: classNo,
        paths,
        article_id: null,
        created_at: nowIso(),
      });
    return {
      blocks,
      source: { path: sourcePath, name: cleanText(b.name, 160) },
      warnings: conv.warnings,
      count: blocks.length,
    };
  },
);
module.exports.validateBlocks = validateBlocks;
