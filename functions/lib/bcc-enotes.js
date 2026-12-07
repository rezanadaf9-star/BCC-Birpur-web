'use strict';
// eNotes: structured learning articles (separate from the generic Notes / Homework / Lectures).
//   bcc_enotes_articles/{id}   class_no, subject_id, subject_name, chapter, title, intro, block_count, source{path,name}|null,
//                              visibility 'public' | 'students' | 'draft', revision, created_by, created_at, updated_at, search
//   bcc_enotes_articles/{id}/content/body   { blocks[] }   kept apart so that a library list stays small (a Firestore document is limited to 1 MB)
//   Storage  bcc-enotes/images/{uuid}.{png|jpg|gif|webp}   images taken from DOCX files (public read: only ever linked from articles)
//            bcc-enotes/source/{uuid}.docx                   the original upload, kept for the content manager (staff read only)
// Article content is a list of BLOCKS, never HTML. Every block is validated and rebuilt here (allow-list), so stored content cannot carry
// scripts, event handlers, iframes or arbitrary URLs. YouTube blocks hold only a validated 11-character video id.
const { onCall } = require('./safe-call');
const { admin, db, HttpsError, callOpts, throttle, nowIso, int, str, bad, requireSession, audit, classAccess } = require('./common');
const crypto = require('crypto');
const { parseYouTube, ID } = require('./bcc-enotes-youtube');
const { convertDocx } = require('./bcc-enotes-docx');

const COL = 'bcc_enotes_articles';
const VIS = ['public', 'students', 'draft'];
const MAX_BLOCKS = 400, MAX_TEXT = 20000, MAX_JSON = 700 * 1024, MAX_DOCX = 6 * 1024 * 1024;
const bucket = () => admin.storage().bucket();

const cleanText = (v, max = MAX_TEXT) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, max);
function cleanRuns(runs) {
    if (!Array.isArray(runs)) throw bad('A paragraph is not valid.');
    return runs.slice(0, 400).map(r => {
        const o = { t: cleanText(r && r.t, 4000) };
        if (r && r.b) o.b = 1;
        if (r && r.i) o.i = 1;
        if (r && r.u) o.u = 1;
        if (r && typeof r.href === 'string') { try { const u = new URL(r.href); if (['https:', 'http:', 'mailto:'].includes(u.protocol)) o.href = u.href.slice(0, 500); } catch (e) { /* link dropped */ } }
        return o;
    }).filter(r => r.t);
}
/** Rebuilds every block from an allow-list of fields. Throws a readable error for anything unusable. */
function validateBlocks(input) {
    if (!Array.isArray(input)) throw bad('Content must be a list of blocks.');
    if (input.length > MAX_BLOCKS) throw bad(`An article can have at most ${MAX_BLOCKS} blocks.`);
    const out = input.map((b, n) => {
        const at = `Block ${n + 1}`;
        switch (b && b.type) {
            case 'heading': return { type: 'heading', level: Math.min(4, Math.max(1, Number(b.level) || 2)), text: cleanText(b.text, 300) };
            case 'paragraph': return { type: 'paragraph', runs: cleanRuns(b.runs || [{ t: b.text }]) };
            case 'callout': return { type: 'callout', runs: cleanRuns(b.runs || [{ t: b.text }]) };
            case 'list': {
                if (!Array.isArray(b.items) || b.items.length > 200) throw bad(`${at}: the list is not valid.`);
                return { type: 'list', ordered: !!b.ordered, items: b.items.map(it => cleanRuns(Array.isArray(it) ? it : [{ t: it }])) };
            }
            case 'table': {
                if (!Array.isArray(b.rows) || b.rows.length > 80) throw bad(`${at}: the table is not valid.`);
                return { type: 'table', rows: b.rows.map(r => (Array.isArray(r) ? r : []).slice(0, 12).map(c => cleanText(c, 1000))) };
            }
            case 'image': {
                const p = String(b.path || '');
                if (!/^bcc-enotes\/images\/[0-9a-f-]{36}\.(png|jpg|gif|webp)$/.test(p)) throw bad(`${at}: the image is not valid.`);
                return { type: 'image', path: p, alt: cleanText(b.alt, 300), caption: cleanText(b.caption, 300) };
            }
            case 'youtube': {
                const parsed = b.video_id && ID.test(String(b.video_id)) ? { id: String(b.video_id) } : parseYouTube(String(b.url || ''));
                if (!parsed) throw bad(`${at}: this is not a valid YouTube video link.`);
                return { type: 'youtube', video_id: parsed.id, caption: cleanText(b.caption, 200) };
            }
            case 'divider': return { type: 'divider' };
            default: throw bad(`${at}: unknown block type.`);
        }
    });
    if (Buffer.byteLength(JSON.stringify(out)) > MAX_JSON) throw bad('This article is too large. Split it into two articles.');
    return out;
}
const plain = blocks => blocks.map(b => b.text || (b.runs && b.runs.map(r => r.t).join('')) || (b.items && b.items.map(i => i.map(r => r.t).join('')).join(' ')) || (b.rows && b.rows.flat().join(' ')) || '').join(' ');

exports.bccEnotesSave = onCall(callOpts, async request => {
    const me = await requireSession(request, ['admin', 'teacher']);
    throttle(me.uid, 'enotes-save', 20, 60000);
    const b = request.data || {};
    const classNo = int(b.class_no, 'Class', { min: -3, max: 12 });
    if (!classAccess(me, classNo)) throw new HttpsError('permission-denied', 'You are not allowed to publish eNotes for this class.');
    const sub = await db.doc(`subjects/${String(b.subject_id || '')}`).get();
    if (!sub.exists || sub.get('class_no') !== classNo) throw bad('Choose a subject of this class.');
    const visibility = String(b.visibility || 'draft');
    if (!VIS.includes(visibility)) throw bad('Choose who can read this eNote.');
    const blocks = validateBlocks(b.blocks || []);
    const row = {
        class_no: classNo,
        subject_id: sub.id,
        subject_name: sub.get('name') || '',
        chapter: str(b.chapter, 'Chapter', { max: 120 }),
        title: str(b.title, 'Title', { min: 1, max: 160 }),
        intro: str(b.intro, 'Introduction', { max: 600 }),
        block_count: blocks.length,
        visibility,
        updated_at: nowIso(),
        updated_by: me.uid
    };
    let source = null;
    if (b.source) {
        const sp = String(b.source.path || '');
        if (!/^bcc-enotes\/source\/[0-9a-f-]{36}\.docx$/.test(sp)) throw bad('The source file is not valid.');
        source = { path: sp, name: cleanText(b.source.name, 160) };
    }
    row.search = `${row.title} ${row.chapter || ''} ${row.subject_name} ${plain(blocks).slice(0, 3000)}`.toLowerCase();
    let ref;
    if (b.id) {
        ref = db.doc(`${COL}/${String(b.id)}`);
        const cur = await ref.get();
        if (!cur.exists) throw new HttpsError('not-found', 'This eNote no longer exists.');
        if (!classAccess(me, cur.get('class_no'))) throw new HttpsError('permission-denied', 'You are not allowed to change this eNote.');
        // Replacing the source file never touches the article text the content manager has edited by hand: only the source reference changes.
        if (source) row.source = source;
        row.revision = (cur.get('revision') || 1) + 1;
        await ref.update(row);
        await ref.collection('content').doc('body').set({ blocks });
    } else {
        ref = db.collection(COL).doc();
        row.source = source;
        row.revision = 1;
        row.created_by = me.uid;
        row.created_at = nowIso();
        await ref.set(row);
        await ref.collection('content').doc('body').set({ blocks });
    }
    await audit(me.uid, b.id ? 'enote_updated' : 'enote_created', ref.id, { class_no: classNo, visibility });
    return { ok: true, id: ref.id, revision: row.revision };
});

exports.bccEnotesDelete = onCall(callOpts, async request => {
    const me = await requireSession(request, ['admin']);
    const ref = db.doc(`${COL}/${String((request.data || {}).id || '')}`);
    const s = await ref.get();
    if (!s.exists) throw new HttpsError('not-found', 'This eNote no longer exists.');
    await ref.collection('content').doc('body').delete();
    await ref.delete();
    await audit(me.uid, 'enote_deleted', ref.id, { class_no: s.get('class_no'), title: s.get('title') });
    return { ok: true };
});

/** DOCX -> blocks (does not save an article). Keeps the original file and uploads embedded images, so the manager can review and edit before saving. */
exports.bccEnotesDocx = onCall({ ...callOpts, memory: '512MiB', timeoutSeconds: 120 }, async request => {
    const me = await requireSession(request, ['admin', 'teacher']);
    throttle(me.uid, 'enotes-docx', 6, 60000);
    const b = request.data || {};
    const classNo = int(b.class_no, 'Class', { min: -3, max: 12 });
    if (!classAccess(me, classNo)) throw new HttpsError('permission-denied', 'You are not allowed to upload eNotes for this class.');
    if (typeof b.file_b64 !== 'string' || !b.file_b64) throw bad('Choose a .docx file.');
    const buf = Buffer.from(b.file_b64, 'base64');
    if (!buf.length || buf.length > MAX_DOCX) throw bad('The file is empty or larger than 6 MB.');
    if (!/\.docx$/i.test(String(b.name || ''))) throw bad('Only .docx files can be converted.');
    let conv;
    try { conv = convertDocx(buf); } catch (e) { throw bad(e && e.message ? e.message : 'This file could not be read as a Word document.'); }
    const sourcePath = `bcc-enotes/source/${crypto.randomUUID()}.docx`;
    await bucket().file(sourcePath).save(buf, { contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', resumable: false });
    const paths = [];
    for (const img of conv.images) {
        const p = `bcc-enotes/images/${crypto.randomUUID()}.${img.ext}`;
        await bucket().file(p).save(img.data, { contentType: img.ext === 'jpg' ? 'image/jpeg' : `image/${img.ext}`, resumable: false });
        paths.push(p);
    }
    const blocks = conv.blocks.map(x => (x.type === 'image' ? { type: 'image', path: paths[x.image_index], alt: '', caption: '' } : x)).filter(x => x.type !== 'image' || x.path);
    return { blocks, source: { path: sourcePath, name: cleanText(b.name, 160) }, warnings: conv.warnings, count: blocks.length };
});
module.exports.validateBlocks = validateBlocks;
