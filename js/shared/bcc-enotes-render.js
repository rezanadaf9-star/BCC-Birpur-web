// eNotes article renderer. Input is the stored block list (never HTML); every piece of text is escaped here, every URL is rebuilt from a
// validated id or path, so an article can not carry a script, an event handler or an arbitrary iframe.
import { CONFIG } from '../config.js';
import { VIDEO_ID } from './bcc-enotes-youtube.js';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const IMG_PATH = /^bcc-enotes\/images\/[0-9a-f-]{36}\.(png|jpg|gif|webp)$/;
export const imageUrl = path => (IMG_PATH.test(path) ? `https://firebasestorage.googleapis.com/v0/b/${CONFIG.FIREBASE.storageBucket}/o/${encodeURIComponent(path)}?alt=media` : '');
const runs = rs => (rs || []).map(r => {
    let h = esc(r.t).replace(/\n/g, '<br>');
    if (r.b) h = `<strong>${h}</strong>`;
    if (r.i) h = `<em>${h}</em>`;
    if (r.u) h = `<u>${h}</u>`;
    if (r.href && /^(https?:|mailto:)/i.test(r.href)) h = `<a href="${esc(r.href)}" target="_blank" rel="noopener noreferrer">${h}</a>`;
    return h;
}).join('');
function video(b) {
    if (!VIDEO_ID.test(b.video_id || '')) return '';
    const id = b.video_id;
    return `<figure class="bcc-en-video" data-vid="${id}">
        <button type="button" class="bcc-en-thumb" aria-label="Play video">
            <img src="https://i.ytimg.com/vi/${id}/hqdefault.jpg" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.closest('.bcc-en-video').classList.add('nothumb')">
            <span class="bcc-en-play"><svg viewBox="0 0 68 48" width="68" height="48" aria-hidden="true"><path d="M66 7.5a8.5 8.5 0 0 0-6-6C54.7 0 34 0 34 0S13.3 0 8 1.5a8.5 8.5 0 0 0-6 6C.6 12.8.6 24 .6 24s0 11.2 1.4 16.5a8.5 8.5 0 0 0 6 6C13.3 48 34 48 34 48s20.7 0 26-1.5a8.5 8.5 0 0 0 6-6C67.4 35.2 67.4 24 67.4 24s0-11.2-1.4-16.5z" fill="#f00"/><path d="M27 34V14l18 10z" fill="#fff"/></svg></span>
        </button>
        <figcaption>${b.caption ? esc(b.caption) + ' · ' : ''}<a href="https://www.youtube.com/watch?v=${id}" target="_blank" rel="noopener noreferrer">Open on YouTube</a></figcaption>
    </figure>`;
}
export function renderBlocks(blocks) {
    return (blocks || []).map(b => {
        switch (b.type) {
            case 'heading': { const l = Math.min(4, Math.max(1, b.level | 0)) + 1; return `<h${l} class="bcc-en-h${l}">${esc(b.text)}</h${l}>`; }
            case 'paragraph': return `<p>${runs(b.runs)}</p>`;
            case 'callout': return `<aside class="bcc-en-callout"><i class="fa-solid fa-lightbulb" aria-hidden="true"></i><div>${runs(b.runs)}</div></aside>`;
            case 'list': return `<${b.ordered ? 'ol' : 'ul'}>${(b.items || []).map(i => `<li>${runs(i)}</li>`).join('')}</${b.ordered ? 'ol' : 'ul'}>`;
            case 'table': return `<div class="bcc-en-table"><table><tbody>${(b.rows || []).map((r, n) => `<tr>${r.map(c => (n === 0 ? `<th>${esc(c)}</th>` : `<td>${esc(c).replace(/\n/g, '<br>')}</td>`)).join('')}</tr>`).join('')}</tbody></table></div>`;
            case 'image': { const u = imageUrl(b.path); return u ? `<figure class="bcc-en-img"><img src="${esc(u)}" alt="${esc(b.alt)}" loading="lazy">${b.caption ? `<figcaption>${esc(b.caption)}</figcaption>` : ''}</figure>` : ''; }
            case 'youtube': return video(b);
            case 'divider': return '<hr>';
            default: return '';
        }
    }).join('\n');
}
/** Click-to-play: the thumbnail is replaced by the privacy-friendly embedded player inside the article. Nothing loads from YouTube until the reader clicks. */
export function wireVideos(root) {
    root.querySelectorAll('.bcc-en-video .bcc-en-thumb').forEach(btn => btn.addEventListener('click', () => {
        const fig = btn.closest('.bcc-en-video'), id = fig.dataset.vid;
        if (!VIDEO_ID.test(id)) return;
        const wrap = document.createElement('div');
        wrap.className = 'bcc-en-frame';
        const f = document.createElement('iframe');
        f.src = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&modestbranding=1&playsinline=1`;
        f.title = 'YouTube video';
        f.allow = 'accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen';
        f.allowFullscreen = true;
        f.referrerPolicy = 'strict-origin-when-cross-origin';
        f.loading = 'lazy';
        wrap.append(f);
        btn.replaceWith(wrap);
    }));
}
export const articleHtml = a => `<article class="bcc-en-article"><header><div class="bcc-en-meta">${a.class_no != null ? `Class ${esc(a.class_no)} · ` : ''}${esc(a.subject_name || '')}${a.chapter ? ' · ' + esc(a.chapter) : ''}</div><h1>${esc(a.title)}</h1>${a.intro ? `<p class="bcc-en-intro">${esc(a.intro)}</p>` : ''}</header><div class="bcc-en-body">${renderBlocks(a.blocks)}</div></article>`;
