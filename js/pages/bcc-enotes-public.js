// Public eNotes site (no login): library + reader. Only articles whose visibility is "public" can be read (Firestore rules enforce it).
import { rows as qrows, one, col, query, where } from '../core/db.js';
import { mountLibrary } from '../shared/bcc-enotes-library.js';
import { articleHtml, hydrateEnoteImages, wireVideos } from '../shared/bcc-enotes-render.js';
const site = new URL('../../', import.meta.url);
const root = document.getElementById('app'), page = document.body.dataset.page;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sunMoon = () => { const dark = document.documentElement.dataset.theme === 'dark'; document.getElementById('themeBtn').innerHTML = `<i class="fa-solid ${dark ? 'fa-sun' : 'fa-moon'}"></i>`; };
document.getElementById('themeBtn').onclick = () => { const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = t; try { localStorage.setItem('bcc-theme', t); } catch (e) { /* ignore */ } sunMoon(); };
sunMoon();
const fail = msg => { root.innerHTML = `<div class="empty"><i class="fa-solid fa-triangle-exclamation"></i>${esc(msg)}</div>`; };
try {
    if (page === 'library') {
        const rows = await qrows(query(col('bcc_enotes_articles'), where('visibility', '==', 'public')));
        mountLibrary(root, rows, r => new URL(`bcc-enotes/article.html?id=${encodeURIComponent(r.id)}`, site).href);
    } else {
        const id = new URLSearchParams(location.search).get('id') || '';
        let a, body;
        try { [a, body] = await Promise.all([one('bcc_enotes_articles', id), one('bcc_enotes_articles', id, 'content', 'body')]); } catch (e) { a = null; }
        if (!a || !body) fail('This study note is not available. It may have been removed or is only for enrolled students.');
        else {
            document.title = `${a.title} · BCC Study Notes`;
            root.innerHTML = articleHtml({ ...a, blocks: body.blocks }) + `<p style="text-align:center;margin-top:10px"><a class="btn ghost" href="${new URL("enotes.html", site).href}"><i class="fa-solid fa-arrow-left"></i> All Study Notes</a></p>`;
            hydrateEnoteImages(root, id);
    wireVideos(root);
            const more = (await qrows(query(col('bcc_enotes_articles'), where('visibility', '==', 'public')))).filter(r => r.id !== id && r.class_no === a.class_no && r.subject_id === a.subject_id).slice(0, 4);
            if (more.length) root.insertAdjacentHTML('beforeend', `<section class="bcc-en-article" style="padding-top:0"><h2 class="bcc-en-h2">More from ${esc(a.subject_name)}</h2><div class="bcc-en-grid">${more.map(r => `<a class="bcc-en-card" href="article.html?id=${encodeURIComponent(r.id)}"><h3>${esc(r.title)}</h3></a>`).join('')}</div></section>`);
        }
    }
} catch (e) {
    fail('Could not load Study Notes. Check your internet connection and refresh.');
}
