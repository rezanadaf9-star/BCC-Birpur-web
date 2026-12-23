"use strict";
// Convert a bounded Word archive to structured document blocks.
const zlib = require("zlib");
const { parseYouTube } = require("./bcc-enotes-youtube");
const MAX_UNZIPPED = 40 * 1024 * 1024,
  MAX_ENTRIES = 600,
  MAX_IMAGE = 2 * 1024 * 1024;

function readZip(buf) {
  if (
    !Buffer.isBuffer(buf) ||
    buf.length < 22 ||
    buf.readUInt32LE(0) !== 0x04034b50
  )
    throw new Error("This is not a .docx file.");
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--)
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  if (eocd < 0) throw new Error("The .docx file is damaged.");
  const count = buf.readUInt16LE(eocd + 10);
  if (count > MAX_ENTRIES)
    throw new Error("The .docx file has too many parts.");
  const directoryStart = buf.readUInt32LE(eocd + 16);
  const directorySize = buf.readUInt32LE(eocd + 12);
  if (directoryStart + directorySize > eocd)
    throw new Error("The .docx directory is damaged.");
  const directoryEnd = directoryStart + directorySize;
  let p = directoryStart,
    total = 0;
  const files = Object.create(null);
  for (let n = 0; n < count; n++) {
    if (p + 46 > directoryEnd || buf.readUInt32LE(p) !== 0x02014b50)
      throw new Error("The .docx file is damaged.");
    const method = buf.readUInt16LE(p + 10),
      csize = buf.readUInt32LE(p + 20),
      usize = buf.readUInt32LE(p + 24);
    const nl = buf.readUInt16LE(p + 28),
      el = buf.readUInt16LE(p + 30),
      cl = buf.readUInt16LE(p + 32),
      lho = buf.readUInt32LE(p + 42);
    if (p + 46 + nl + el + cl > directoryEnd)
      throw new Error("The .docx directory is damaged.");
    const name = buf.toString("utf8", p + 46, p + 46 + nl);
    p += 46 + nl + el + cl;
    total += usize;
    if (total > MAX_UNZIPPED)
      throw new Error("The .docx file is too large once opened.");
    if (
      name.endsWith("/") ||
      !/^(word\/(document|numbering|styles)\.xml|word\/_rels\/document\.xml\.rels|word\/media\/[^/]+)$/.test(
        name,
      )
    )
      continue;
    if (
      Object.hasOwn(files, name) ||
      lho + 30 > directoryStart ||
      buf.readUInt32LE(lho) !== 0x04034b50
    ) {
      throw new Error("The .docx contains an invalid part.");
    }
    const lnl = buf.readUInt16LE(lho + 26),
      lel = buf.readUInt16LE(lho + 28),
      start = lho + 30 + lnl + lel;
    if (start + csize > directoryStart || (method !== 0 && method !== 8))
      throw new Error("The .docx contains an invalid part.");
    const data = buf.subarray(start, start + csize);
    const expanded =
      method === 0
        ? data
        : zlib.inflateRawSync(data, { maxOutputLength: Math.max(1, usize) });
    if (expanded.length !== usize)
      throw new Error("The .docx contains an invalid part size.");
    files[name] = expanded;
  }
  return files;
}
function validImage(extension, data) {
  if (extension === "png")
    return data
      .subarray(0, 8)
      .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (extension === "jpg" || extension === "jpeg")
    return data.subarray(0, 3).equals(Buffer.from([255, 216, 255]));
  if (extension === "gif")
    return ["GIF87a", "GIF89a"].includes(data.toString("ascii", 0, 6));
  return (
    extension === "webp" &&
    data.toString("ascii", 0, 4) === "RIFF" &&
    data.toString("ascii", 8, 12) === "WEBP"
  );
}

const { DOMParser } = require("@xmldom/xmldom");
const { posix } = require("node:path");
const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const M = "http://schemas.openxmlformats.org/officeDocument/2006/math";
const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const WORD_HIGHLIGHTS = {
  yellow: "FFFF00",
  green: "00FF00",
  cyan: "00FFFF",
  magenta: "FF00FF",
  blue: "0000FF",
  red: "FF0000",
  darkBlue: "000080",
  darkCyan: "008080",
  darkGreen: "008000",
  darkMagenta: "800080",
  darkRed: "800000",
  darkYellow: "808000",
  darkGray: "808080",
  lightGray: "C0C0C0",
  black: "000000",
  white: "FFFFFF",
};
const children = (node) =>
  Array.from(node?.childNodes || []).filter((child) => child.nodeType === 1);
const child = (node, ns, name) =>
  children(node).find((n) => n.namespaceURI === ns && n.localName === name);
const attrs = (node, name) => node?.getAttributeNS(W, name) ?? "";
const val = (node, name) => attrs(child(node, W, name), "val");
const nums = (node, name, scale = 1) => {
  const v = attrs(node, name);
  return v !== "" && Number.isFinite(Number(v)) ? Number(v) / scale : undefined;
};
const flag = (node, name) => {
  const prop = child(node, W, name);
  return prop
    ? !["0", "false", "off", "none"].includes(attrs(prop, "val"))
    : undefined;
};
const defined = (obj) =>
  Object.fromEntries(
    Object.entries(obj).filter(
      ([, value]) => value !== undefined && value !== "",
    ),
  );
const rgb = (value) =>
  /^[0-9a-f]{6}$/i.test(value || "") ? value.toUpperCase() : undefined;

function xml(file) {
  if (!file) return null;
  const source = file.toString("utf8");
  if (/<!DOCTYPE|<!ENTITY/i.test(source))
    throw new Error("Document declarations are unsupported.");
  return new DOMParser({
    onError: (level, message) => {
      if (level !== "warning") throw new Error(message);
    },
  }).parseFromString(source, "text/xml").documentElement;
}

function layoutOf(props) {
  const align = val(props, "jc");
  const spacing = child(props, W, "spacing");
  const indent = child(props, W, "ind");
  const rtl = flag(props, "bidi");
  const lineRule = attrs(spacing, "lineRule");
  return defined({
    align: {
      both: "justify",
      distribute: "justify",
      left: "left",
      right: "right",
      center: "center",
      start: "start",
      end: "end",
    }[align],
    rtl,
    before: nums(spacing, "before", 20),
    after: nums(spacing, "after", 20),
    line:
      !lineRule || lineRule === "auto" ? nums(spacing, "line", 240) : undefined,
    linePt:
      lineRule === "exact" || lineRule === "atLeast"
        ? nums(spacing, "line", 20)
        : undefined,
    left: nums(indent, "left", 20) ?? nums(indent, "start", 20),
    right: nums(indent, "right", 20) ?? nums(indent, "end", 20),
    first:
      nums(indent, "firstLine", 20) ??
      (nums(indent, "hanging", 20) === undefined
        ? undefined
        : -nums(indent, "hanging", 20)),
  });
}

function formatOf(props) {
  const script = val(props, "vertAlign");
  const fonts = child(props, W, "rFonts");
  return defined({
    b: flag(props, "b") ?? flag(props, "bCs"),
    i: flag(props, "i") ?? flag(props, "iCs"),
    u: flag(props, "u"),
    strike: flag(props, "strike"),
    rtl: flag(props, "rtl"),
    color: rgb(val(props, "color")),
    font: attrs(fonts, "ascii") || attrs(fonts, "hAnsi") || attrs(fonts, "cs"),
    highlight: WORD_HIGHLIGHTS[val(props, "highlight")],
    size:
      nums(child(props, W, "sz"), "val", 2) ??
      nums(child(props, W, "szCs"), "val", 2),
    script:
      script === "subscript"
        ? "sub"
        : script === "superscript"
          ? "sup"
          : script === "baseline"
            ? "normal"
            : undefined,
  });
}

function mathNode(tag, content) {
  return typeof content === "string"
    ? { tag, text: content }
    : { tag, children: content };
}

function math(node, depth = 0) {
  if (depth > 24) return [];
  const parts = (...names) =>
    names.map((name) =>
      mathNode("mrow", math(child(node, M, name), depth + 1)),
    );
  switch (node?.localName) {
    case "f":
      return [mathNode("mfrac", parts("num", "den"))];
    case "rad": {
      const [expr, degree] = parts("e", "deg");
      return [
        degree.children.length
          ? mathNode("mroot", [expr, degree])
          : mathNode("msqrt", [expr]),
      ];
    }
    case "sSup":
      return [mathNode("msup", parts("e", "sup"))];
    case "sSub":
      return [mathNode("msub", parts("e", "sub"))];
    case "sSubSup":
      return [mathNode("msubsup", parts("e", "sub", "sup"))];
    case "t": {
      const text = node.textContent;
      if (!text) return [];
      return Array.from(text).map((c) =>
        mathNode(/\p{L}/u.test(c) ? "mi" : /\d/.test(c) ? "mn" : "mo", c),
      );
    }
    case "d": {
      const p = child(node, M, "dPr");
      const delimiter = (name, fallback) =>
        child(p, M, name)?.getAttributeNS(M, "val") ?? fallback;
      return [
        mathNode("mo", delimiter("begChr", "(")),
        ...parts("e"),
        mathNode("mo", delimiter("endChr", ")")),
      ];
    }
    default:
      return children(node)
        .filter((n) => n.namespaceURI === M && !n.localName.endsWith("Pr"))
        .flatMap((n) => math(n, depth + 1));
  }
}

function convertDocx(buf) {
  const files = readZip(buf);
  const document = xml(files["word/document.xml"]);
  const body = child(document, W, "body");
  if (!body) throw new Error("This file does not contain a Word document.");
  const stylesDoc = xml(files["word/styles.xml"]);
  const numberingDoc = xml(files["word/numbering.xml"]);
  const rels = new Map(
    children(xml(files["word/_rels/document.xml.rels"])).map((n) => [
      n.getAttribute("Id"),
      n.getAttribute("Target"),
    ]),
  );
  const styles = new Map(
    children(stylesDoc)
      .filter((n) => n.localName === "style")
      .map((n) => [attrs(n, "styleId"), n]),
  );
  const defaults = child(stylesDoc, W, "docDefaults");
  const defaultLayout = layoutOf(
    child(child(defaults, W, "pPrDefault"), W, "pPr"),
  );
  const defaultFormat = formatOf(
    child(child(defaults, W, "rPrDefault"), W, "rPr"),
  );
  const abstracts = new Map(
    children(numberingDoc)
      .filter((n) => n.localName === "abstractNum")
      .map((n) => [attrs(n, "abstractNumId"), n]),
  );
  const numbers = new Map(
    children(numberingDoc)
      .filter((n) => n.localName === "num")
      .map((n) => [attrs(n, "numId"), n]),
  );
  const blocks = [],
    images = [],
    warnings = new Set();
  const styleChain = (id) => {
    const seen = new Set(),
      chain = [];
    for (
      let n = styles.get(id);
      n && !seen.has(n) && chain.length < 20;
      n = styles.get(val(n, "basedOn"))
    ) {
      seen.add(n);
      chain.unshift(n);
    }
    return chain;
  };
  const readImage = (drawing) => {
    const descendants = Array.from(drawing.getElementsByTagName("*"));
    const blip = descendants.find((n) => n.localName === "blip");
    const target = rels.get(blip?.getAttributeNS(R, "embed"));
    if (!target) return;
    const name = posix.normalize(
      target.startsWith("/") ? target.slice(1) : posix.join("word", target),
    );
    if (!name.startsWith("word/media/")) return;
    const source = files[name];
    const ext = posix
      .extname(name)
      .slice(1)
      .toLowerCase()
      .replace("jpeg", "jpg");
    if (!source || source.length > MAX_IMAGE || !validImage(ext, source)) {
      warnings.add("An unsupported or oversized image was skipped");
      return;
    }
    const extent = descendants.find(
      (n) => n.localName === "extent" && n.hasAttribute("cx"),
    );
    const info = descendants.find((n) => n.localName === "docPr");
    images.push({ ext, data: source });
    return defined({
      type: "image",
      image_index: images.length - 1,
      alt: info?.getAttribute("descr") || "",
      width: extent ? Number(extent.getAttribute("cx")) / 12700 : undefined,
    });
  };
  function paragraph(node) {
    const props = child(node, W, "pPr");
    const styleId = val(props, "pStyle");
    const chain = styleChain(styleId);
    const styleProps = chain.map((n) => child(n, W, "pPr"));
    const layout = Object.assign(
      {},
      defaultLayout,
      ...styleProps.map(layoutOf),
      layoutOf(props),
    );
    const format = Object.assign(
      {},
      defaultFormat,
      ...chain.map((n) => formatOf(child(n, W, "rPr"))),
    );
    const runs = [];
    const out = [];
    const styleName = val(chain.at(-1), "name") || styleId;
    const heading = /^(?:heading\s*([1-6])|title)$/i.exec(styleName);
    const level = heading ? Math.min(4, Number(heading[1]) || 1) : null;
    if (
      flag(props, "pageBreakBefore") ??
      styleProps.some((p) => flag(p, "pageBreakBefore"))
    )
      out.push({ type: "pageBreak" });
    const flush = () => {
      if (!runs.length) return;
      const content = runs.splice(0);
      out.push(
        level
          ? {
              type: "heading",
              level,
              text: content.map((n) => n.t || "").join(""),
              runs: content,
              layout,
            }
          : { type: "paragraph", runs: content, layout },
      );
    };
    const run = (el, href) => {
      const rpr = child(el, W, "rPr");
      const runStyle = styleChain(val(rpr, "rStyle")).map((n) =>
        formatOf(child(n, W, "rPr")),
      );
      const appearance = Object.assign({}, format, ...runStyle, formatOf(rpr));
      for (const item of children(el)) {
        if (item.namespaceURI !== W) continue;
        const name = item.localName;
        if (name === "drawing" || name === "pict") {
          flush();
          const image = readImage(item);
          if (image) out.push({ ...image, layout });
        } else if (name === "br" && attrs(item, "type") === "page") {
          flush();
          out.push({ type: "pageBreak" });
        } else {
          const t =
            { tab: "\t", br: "\n", cr: "\n", noBreakHyphen: "\u2011" }[name] ??
            (name === "t" ? item.textContent : "");
          if (t) runs.push({ t, ...appearance, ...(href ? { href } : {}) });
        }
      }
    };
    for (const el of children(node)) {
      if (el.namespaceURI === W && el.localName === "r") run(el);
      if (el.namespaceURI === W && el.localName === "hyperlink") {
        let href;
        try {
          const u = new URL(rels.get(el.getAttributeNS(R, "id")));
          if (["https:", "http:", "mailto:"].includes(u.protocol))
            href = u.href;
        } catch {}
        for (const h of children(el))
          if (h.namespaceURI === W && h.localName === "r") run(h, href);
      }
      if (el.namespaceURI === M && el.localName === "oMath")
        runs.push({ math: math(el) });
      if (el.namespaceURI === M && el.localName === "oMathPara") {
        flush();
        const alignment = child(
          child(el, M, "oMathParaPr"),
          M,
          "jc",
        )?.getAttributeNS(M, "val");
        out.push({
          type: "equation",
          math: math(el),
          layout: {
            ...layout,
            align:
              alignment === "left" || alignment === "right"
                ? alignment
                : "center",
          },
        });
      }
    }
    flush();
    if (!out.length) out.push({ type: "paragraph", runs: [], layout });
    if (out.length === 1 && out[0].type === "paragraph") {
      const line = out[0].runs.map((n) => n.t || "").join("");
      const video = parseYouTube(line.trim());
      if (video) return [{ type: "youtube", video_id: video.id, caption: "" }];
      const numProps =
        child(props, W, "numPr") ||
        styleProps
          .map((p) => child(p, W, "numPr"))
          .filter(Boolean)
          .at(-1);
      const id = val(numProps, "numId");
      const listLevel = Number(val(numProps, "ilvl")) || 0;
      const definition = numbers.get(id);
      const abstract = abstracts.get(val(definition, "abstractNumId"));
      const indexOf = (n, kind) =>
        children(n).find(
          (l) => l.localName === kind && Number(attrs(l, "ilvl")) === listLevel,
        );
      const override = indexOf(definition, "lvlOverride");
      const listStyle = child(override, W, "lvl") || indexOf(abstract, "lvl");
      if (id && id !== "0") {
        const marker = val(listStyle, "numFmt") || "decimal";
        return [
          {
            type: "listItem",
            id: id + ":" + listLevel,
            marker,
            level: listLevel,
            start:
              Number(
                val(override, "startOverride") || val(listStyle, "start"),
              ) || 1,
            item: { runs: out[0].runs, layout },
          },
        ];
      }
    }
    return out;
  }
  function groupLists(parts) {
    const output = [],
      positions = new Map();
    let current = null;
    for (const block of parts) {
      if (block.type !== "listItem") {
        current = null;
        output.push(block);
        continue;
      }
      const position = positions.get(block.id) ?? block.start;
      if (!current || current.id !== block.id) {
        current = {
          type: "wordList",
          id: block.id,
          marker: block.marker,
          level: block.level,
          start: position,
          items: [],
        };
        output.push(current);
      }
      positions.set(block.id, position + 1);
      current.items.push(block.item);
    }
    return output;
  }
  const table = (node) => {
    const active = new Map(),
      rows = [];
    for (const row of children(node).filter(
      (n) => n.namespaceURI === W && n.localName === "tr",
    )) {
      const cells = [],
        next = new Map();
      let col = Number(val(child(row, W, "trPr"), "gridBefore")) || 0;
      if (col > 0) cells.push({ colspan: col, blocks: [] });
      for (const tc of children(row).filter(
        (n) => n.namespaceURI === W && n.localName === "tc",
      )) {
        const properties = child(tc, W, "tcPr");
        const span = Math.max(1, Number(val(properties, "gridSpan")) || 1);
        const merge = child(properties, W, "vMerge");
        const continuation =
          merge && attrs(merge, "val") !== "restart" && active.get(col);
        if (continuation) {
          continuation.rowspan++;
          next.set(col, continuation);
        } else {
          const cell = defined({
            colspan: span,
            rowspan: 1,
            fill: rgb(attrs(child(properties, W, "shd"), "fill")),
            valign: val(properties, "vAlign"),
            blocks: groupLists(
              children(tc)
                .filter((p) => p.namespaceURI === W && p.localName === "p")
                .flatMap(paragraph),
            ),
          });
          if (merge) next.set(col, cell);
          cells.push(cell);
        }
        col += span;
      }
      active.clear();
      next.forEach((v, k) => active.set(k, v));
      rows.push({ cells, header: !!flag(child(row, W, "trPr"), "tblHeader") });
    }
    const columns = children(child(node, W, "tblGrid")).map(
      (n) => nums(n, "w", 20) || 0,
    );
    return { type: "wordTable", rows, columns };
  };
  for (const node of children(body)) {
    if (node.namespaceURI !== W) continue;
    if (node.localName === "p") blocks.push(...paragraph(node));
    if (node.localName === "tbl") blocks.push(table(node));
  }
  return { blocks: groupLists(blocks), images, warnings: [...warnings] };
}
module.exports = { convertDocx, readZip };
