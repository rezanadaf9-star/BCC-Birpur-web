'use strict';
// DOCX -> eNotes content blocks. No third-party packages: a DOCX is a ZIP of XML files, read here with Node's zlib only.
// Output is a list of STRUCTURED blocks (never HTML), so nothing in a document can inject markup or scripts.
// Handled: Title/Heading 1-6, paragraphs with bold / italic / underline / hyperlinks, bullet + numbered lists, tables (text), images (png, jpg, gif, webp),
// equations (read as plain text), page breaks (ignored), and a paragraph that is just a YouTube link -> a video block at that exact position.
// Limits (documented): complex Word layouts (text boxes, columns, SmartArt, tracked changes) are flattened to plain paragraphs; EMF/WMF images are skipped.
const zlib = require('zlib');
const { parseYouTube } = require('./bcc-enotes-youtube');
const MAX_UNZIPPED = 40 * 1024 * 1024, MAX_ENTRIES = 600, MAX_IMAGE = 2 * 1024 * 1024;

function readZip(buf) {
    if (!Buffer.isBuffer(buf) || buf.length < 22 || buf.readUInt32LE(0) !== 0x04034b50) throw new Error('This is not a .docx file.');
    let eocd = -1;
    for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('The .docx file is damaged.');
    const count = buf.readUInt16LE(eocd + 10);
    if (count > MAX_ENTRIES) throw new Error('The .docx file has too many parts.');
    let p = buf.readUInt32LE(eocd + 16), total = 0;
    const files = {};
    for (let n = 0; n < count; n++) {
        if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('The .docx file is damaged.');
        const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24);
        const nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), lho = buf.readUInt32LE(p + 42);
        const name = buf.toString('utf8', p + 46, p + 46 + nl);
        p += 46 + nl + el + cl;
        total += usize;
        if (total > MAX_UNZIPPED) throw new Error('The .docx file is too large once opened.');
        if (name.endsWith('/') || !/^(word\/(document|numbering|styles)\.xml|word\/_rels\/document\.xml\.rels|word\/media\/[^/]+)$/.test(name)) continue;
        const lnl = buf.readUInt16LE(lho + 26), lel = buf.readUInt16LE(lho + 28), start = lho + 30 + lnl + lel;
        const data = buf.subarray(start, start + csize);
        files[name] = method === 0 ? data : method === 8 ? zlib.inflateRawSync(data, { maxOutputLength: MAX_UNZIPPED }) : null;
    }
    return files;
}
const unesc = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(Number(d))).replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&amp;/g, '&');
const attr = (tag, name) => { const m = new RegExp(`${name}="([^"]*)"`).exec(tag); return m ? unesc(m[1]) : null; };
// split the children of a container by top-level tag name (handles nesting of the same tag)
function children(xml, names) {
    const out = [], re = new RegExp(`<(${names.join('|')})(\\s[^>]*)?(/>|>)`, 'g');
    let m;
    while ((m = re.exec(xml))) {
        if (m[3] === '/>') { out.push({ name: m[1], xml: m[0] }); continue; }
        let depth = 1, i = re.lastIndex;
        const open = new RegExp(`<${m[1]}(\\s[^>]*)?>|</${m[1]}>`, 'g'); open.lastIndex = i;
        let t;
        while ((t = open.exec(xml))) { if (t[0].startsWith('</')) { if (--depth === 0) break; } else if (!t[0].endsWith('/>')) depth++; }
        const end = t ? open.lastIndex : xml.length;
        out.push({ name: m[1], xml: xml.slice(m.index, end) });
        re.lastIndex = end;
    }
    return out;
}
function parseNumbering(xml) {
    const ordered = {}; // numId -> boolean
    if (!xml) return ordered;
    const abs = {};
    for (const a of children(xml, ['w:abstractNum'])) {
        const id = attr(a.xml, 'w:abstractNumId');
        const lvl0 = /<w:lvl [^>]*w:ilvl="0"[\s\S]*?<\/w:lvl>/.exec(a.xml);
        const fmt = lvl0 && /<w:numFmt [^>]*w:val="([^"]+)"/.exec(lvl0[0]);
        abs[id] = fmt ? fmt[1] !== 'bullet' : false;
    }
    for (const n of children(xml, ['w:num'])) {
        const numId = attr(n.xml, 'w:numId'), a = /<w:abstractNumId [^>]*w:val="([^"]+)"/.exec(n.xml);
        ordered[numId] = a ? !!abs[a[1]] : false;
    }
    return ordered;
}
function parseRels(xml) {
    const map = {};
    if (!xml) return map;
    for (const m of xml.matchAll(/<Relationship\s[^>]*>/g)) { const id = attr(m[0], 'Id'), t = attr(m[0], 'Target'); if (id && t) map[id] = { target: t, mode: attr(m[0], 'TargetMode') }; }
    return map;
}
const cleanText = t => t.replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ');
const safeHref = h => { try { const u = new URL(h); return u.protocol === 'https:' || u.protocol === 'http:' || u.protocol === 'mailto:' ? u.href : null; } catch (e) { return null; } };

function convertDocx(buf) {
    const files = readZip(buf);
    if (!files['word/document.xml']) throw new Error('This file does not contain a Word document.');
    const doc = files['word/document.xml'].toString('utf8');
    const numbering = parseNumbering(files['word/numbering.xml'] && files['word/numbering.xml'].toString('utf8'));
    const rels = parseRels(files['word/_rels/document.xml.rels'] && files['word/_rels/document.xml.rels'].toString('utf8'));
    const body = (/<w:body>([\s\S]*)<\/w:body>/.exec(doc) || [])[1] || '';
    const blocks = [], images = [], warnings = [];

    const runsOf = pxml => {
        const runs = [];
        const hyper = children(pxml, ['w:hyperlink', 'w:r', 'm:oMath']);
        for (const node of hyper) {
            if (node.name === 'm:oMath') { const t = [...node.xml.matchAll(/<m:t[^>]*>([\s\S]*?)<\/m:t>/g)].map(x => unesc(x[1])).join(''); if (t) runs.push({ t, i: true }); warnings.push('equation read as text'); continue; }
            const href = node.name === 'w:hyperlink' ? (rels[attr(node.xml, 'r:id')] || {}).target : null;
            const rlist = node.name === 'w:hyperlink' ? children(node.xml, ['w:r']) : [node];
            for (const r of rlist) {
                const rpr = (/<w:rPr>([\s\S]*?)<\/w:rPr>/.exec(r.xml) || [])[1] || '';
                const on = tag => new RegExp(`<w:${tag}(\\s|/)`).test(rpr) && !new RegExp(`<w:${tag}\\s[^>]*w:val="(0|false)"`).test(rpr);
                const text = [...r.xml.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br\/>/g)].map(x => x[1] !== undefined ? unesc(x[1]) : x[0] === '<w:tab/>' ? ' ' : '\n').join('');
                const emb = /<a:blip [^>]*r:embed="([^"]+)"/.exec(r.xml);
                if (emb) { runs.push({ image: emb[1] }); }
                if (!text) continue;
                const run = { t: cleanText(text) };
                if (on('b')) run.b = 1;
                if (on('i')) run.i = 1;
                if (on('u') && !/<w:u [^>]*w:val="none"/.test(rpr)) run.u = 1;
                const h = href && safeHref(href);
                if (h) run.href = h;
                runs.push(run);
            }
        }
        // merge neighbouring runs with the same format
        return runs.reduce((a, r) => { const l = a[a.length - 1]; if (l && !r.image && !l.image && l.b === r.b && l.i === r.i && l.u === r.u && l.href === r.href) l.t += r.t; else a.push(r); return a; }, []);
    };
    const imageBlock = rid => {
        const rel = rels[rid]; if (!rel) return null;
        const name = 'word/' + rel.target.replace(/^\.?\//, '').replace(/^word\//, '');
        const data = files[name], ext = (name.split('.').pop() || '').toLowerCase();
        if (!data) return null;
        if (!['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ext)) { warnings.push(`image .${ext} skipped`); return null; }
        if (data.length > MAX_IMAGE) { warnings.push('an image over 2 MB was skipped'); return null; }
        images.push({ ext: ext === 'jpeg' ? 'jpg' : ext, data });
        return { type: 'image', image_index: images.length - 1, alt: '' };
    };
    let list = null;
    const flush = () => { if (list) { blocks.push(list); list = null; } };
    for (const node of children(body, ['w:p', 'w:tbl'])) {
        if (node.name === 'w:tbl') {
            flush();
            const rows = children(node.xml, ['w:tr']).map(tr => children(tr.xml, ['w:tc']).map(tc => children(tc.xml, ['w:p']).map(p => runsOf(p.xml).map(r => r.t || '').join('')).join('\n').trim()));
            if (rows.length) blocks.push({ type: 'table', rows: rows.slice(0, 80).map(r => r.slice(0, 12)) });
            continue;
        }
        const p = node.xml;
        const style = (/<w:pStyle [^>]*w:val="([^"]+)"/.exec(p) || [])[1] || '';
        const runs = runsOf(p);
        const text = runs.map(r => r.t || '').join('').trim();
        for (const r of runs) if (r.image) { flush(); const b = imageBlock(r.image); if (b) blocks.push(b); }
        if (!text) continue;
        const yt = parseYouTube(text) || (runs.length === 1 && runs[0].href && parseYouTube(runs[0].href) && /^(https?:\/\/)?(www\.|m\.)?(youtube\.com|youtu\.be)/i.test(text) ? parseYouTube(runs[0].href) : null);
        if (yt) { flush(); blocks.push({ type: 'youtube', video_id: yt.id, caption: '' }); continue; }
        const h = /^(?:Heading|heading)\s?([1-6])$/.exec(style) || (/^Title$/i.test(style) ? [0, '1'] : /^Subtitle$/i.test(style) ? [0, '2'] : null);
        if (h) { flush(); blocks.push({ type: 'heading', level: Math.min(4, Number(h[1])), text }); continue; }
        const num = /<w:numPr>[\s\S]*?<w:numId [^>]*w:val="(\d+)"/.exec(p);
        if (num || /^List/i.test(style)) {
            const ordered = num ? !!numbering[num[1]] : /Number/i.test(style);
            if (!list || list.ordered !== ordered) { flush(); list = { type: 'list', ordered, items: [] }; }
            list.items.push(runs.filter(r => !r.image));
            continue;
        }
        flush();
        blocks.push({ type: 'paragraph', runs: runs.filter(r => !r.image) });
    }
    flush();
    return { blocks, images, warnings: [...new Set(warnings)] };
}
module.exports = { convertDocx, readZip };
