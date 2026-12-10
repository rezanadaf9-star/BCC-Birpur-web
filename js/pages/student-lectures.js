import { mountShell } from '../shared/shell.js';
import { rows as qrows, one, col, query, where, orderBy, limit } from '../core/db.js';
import { fn } from '../shared/api.js';
import { openViewer, classify } from '../shared/viewer.js';
import { $, $$, esc, toast, empty, skeleton, fmtDate, fmtIST, whenNearViewport } from '../shared/ui.js';
import { subjectGrid, hubCard } from '../shared/subject-ui.js';
const { me, content } = await mountShell({ role: 'student', active: 'lectures.html', title: 'Lectures', subtitle: 'Learning Center' });
const P = new URLSearchParams(location.search),
      subjectId = P.get('subject'),
      lectureId = P.get('lecture');

const badge = l => l.live_status === 'live'
    ? '<span class="tag r">LIVE</span>'
    : l.live_status === 'scheduled'
        ? '<span class="tag y">Scheduled</span>'
        : l.live_status === 'cancelled' ? '<span class="tag">Cancelled</span>' : '';
if (lectureId) {
    const l = await one('lectures', lectureId);
    if (!l || l.class_no !== me.student.class_no) {
        content.innerHTML = `<section class="card">${empty('fa-circle-play', 'This lecture is not available.')}</section>`;
        throw new Error('stop');
    }
    const info = await classify(l);
    const playable = ['youtube', 'embed', 'video'].includes(info.kind);
    content.innerHTML = `<section class="card"><a class="tag" href="lectures.html?subject=${l.subject_id}">← Back</a><h2 style="margin:12px 0 4px">${esc(l.title)} ${badge(l)}</h2><div style="color:var(--muted);margin-bottom:12px">${l.live_status === 'scheduled' ? 'Starts ' + fmtIST(l.scheduled_at) : fmtDate(l.created_at)}</div>
    ${l.live_status === 'scheduled' ? `<div class="empty" style="background:var(--yellow-wash);border-radius:14px"><i class="fa-solid fa-clock" style="color:var(--navy)"></i><b>This live class has not started yet.</b><br>You will get a reminder 10 minutes before and a notification when it goes live.</div>`
    : l.live_status === 'cancelled' ? `<div class="empty" style="background:var(--grey-100);border-radius:14px"><i class="fa-solid fa-ban"></i><b>This class was cancelled.</b></div>`
    : `<div style="aspect-ratio:16/9;background:#000;border-radius:14px;overflow:hidden;position:relative">${info.kind === 'youtube' || info.kind === 'embed' ? `<iframe src="${esc(info.url)}" style="width:100%;height:100%;border:0" allow="autoplay; fullscreen; picture-in-picture; encrypted-media" allowfullscreen></iframe>` : info.kind === 'video' ? `<video src="${esc(info.url)}" controls playsinline ${l.downloadable ? '' : 'controlsList="nodownload"'} style="width:100%;height:100%"></video>` : `<div class="empty" style="color:#fff;padding-top:12%">${esc(info.note || 'Open this lecture to watch it.')}</div>`}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px"><button class="btn y" id="fs"><i class="fa-solid fa-expand"></i>${playable ? 'Full screen' : 'Open'}</button>${l.downloadable && info.dl ? `<a class="btn ghost" href="${esc(info.dl)}" target="_blank" rel="noopener" download><i class="fa-solid fa-download"></i>Download</a>` : ''}<button class="btn ghost" id="sh"><i class="fa-solid fa-share-nodes"></i>Share</button><button class="btn ghost" id="sv"><i class="fa-regular fa-bookmark"></i><span>Save</span></button></div>`}
    <p style="margin:14px 0;white-space:pre-wrap">${esc(l.description || '')}</p></section>
    <section class="card" id="lectureDiscussion"><div class="card-head"><h3>Discussion</h3></div><div style="display:flex;gap:8px;margin-bottom:12px"><input class="input" id="nc" maxlength="500" placeholder="Ask a doubt or write a comment…"><button class="btn y" id="pc">Post</button></div><div id="cm">${skeleton(2)}</div></section>`;
    const saved = () => JSON.parse(localStorage.getItem('bcc-saved-lectures') || '[]');
    const paintSave = () => {
        const on = saved().includes(lectureId);
        const button = $('#sv');
        if (button) button.querySelector('span').textContent = on ? 'Saved' : 'Save';
    };
    $('#sv')?.addEventListener('click', () => {
        const list = saved();
        localStorage.setItem(
            'bcc-saved-lectures',
            JSON.stringify(list.includes(lectureId) ? list.filter(id => id !== lectureId) : [...list, lectureId])
        );
        paintSave();
    });
    paintSave();
    $('#fs')?.addEventListener('click', () => openViewer(l, { allowDownload: !!l.downloadable }));
    $('#sh')?.addEventListener('click', async () => {
        const url = l.youtube_url || l.link_url || location.href;
        if (navigator.share) {
            try {
                await navigator.share({ title: l.title, url });
            } catch {}
        } else {
            await navigator.clipboard?.writeText(url);
            toast('Link copied.', 'ok');
        }
    });
    const load = async () => {
        const data = await qrows(
            query(
                col('lectures', lectureId, 'comments'),
                where('class_no', '==', me.student.class_no),
                orderBy('created_at')
            )
        );
        const top = (data || []).filter(c => !c.parent_id),
              kids = c => (data || []).filter(r => r.parent_id === c.id);
        const one = (c, d) => `<div style="padding:10px 0 10px ${d * 22}px;border-bottom:1px solid var(--line)"><b>${esc(c.author_name)}</b> ${c.author_role !== 'student' ? `<span class="tag y">${esc(c.author_role)}</span>` : ''} <small style="color:var(--muted)">${new Date(c.created_at).toLocaleString('en-IN')}</small><div>${esc(c.body)}</div><a href="#" data-r="${c.id}" style="font-size:12.5px">Reply</a></div>${kids(c).map(k => one(k, Math.min(d + 1, 3))).join('')}`;
        $('#cm').innerHTML = top.length
            ? top.map(c => one(c, 0)).join('')
            : empty('fa-comments', 'No comments yet. Be the first to ask.');
        $$('[data-r]').forEach(a => a.onclick = e => {
            e.preventDefault();
            const t = prompt('Your reply');
            if (t?.trim()) post(t.trim(), a.dataset.r);
        });
    };
    const stopWatchingDiscussion = whenNearViewport($('#lectureDiscussion'), () => {
        load().catch(() => {
            $('#cm').innerHTML = empty('fa-comments', 'Could not load comments. Refresh to try again.');
        });
    });
    const post = async (body, parent) => {
        try {
            await fn('postLectureComment', { lecture_id: lectureId, body, parent_id: parent || null });
            stopWatchingDiscussion();
            await load();
        } catch (error) {
            toast(error.message, 'err');
        }
    };
    $('#pc').onclick = async () => {
        const b = $('#nc').value.trim();
        if (b) {
            $('#nc').value = '';
            post(b);
        }
    };
} else {
    const subs = await qrows(query(col('subjects'), where('class_no', '==', me.student.class_no), orderBy('name')));
    const view = P.get('view');
    const savedIds = () => JSON.parse(localStorage.getItem('bcc-saved-lectures') || '[]');
    const lectureCard = (l, i) => `<a class="card lecture-item" href="?lecture=${l.id}">${i === 0 && l.live_status === 'recorded' ? '<span class="tag y">Latest</span> ' : ''}${badge(l)}<h4>${esc(l.title)}</h4><small>${l.live_status === 'scheduled' ? fmtIST(l.scheduled_at) : fmtDate(l.created_at)}</small></a>`;
    const backBar = title => `<div class="card-head"><h3>${esc(title)}</h3><a class="btn ghost sm" href="lectures.html">Back</a></div>`;

    if (subjectId) {
        // lectures of one subject
        const subject = (subs || []).find(x => x.id === subjectId);
        content.innerHTML = `<section class="card">${backBar(subject?.name || 'Lectures')}<div id="l">${skeleton(3)}</div></section>`;
        const data = (await qrows(
            query(
                col('lectures'),
                where('class_no', '==', me.student.class_no),
                where('subject_id', '==', subjectId),
                orderBy('created_at', 'desc')
            )
        )).filter(l => l.live_status !== 'cancelled');
        $('#l').innerHTML = data.length
            ? `<div class="grid g3">${data.map(lectureCard).join('')}</div>`
            : empty('fa-circle-play', 'No lectures in this subject yet.');
    } else if (view === 'recorded') {
        // pick a subject
        content.innerHTML = (subs || []).length
            ? subjectGrid(subs, subject => `?subject=${subject.id}`, 'Recorded lectures')
            : `<section class="card">${empty('fa-circle-play', 'No subjects yet.')}</section>`;
    } else if (view === 'saved') {
        // lectures saved on this device
        content.innerHTML = `<section class="card">${backBar('Saved Lectures')}<div id="l">${skeleton(2)}</div></section>`;
        const found = (await Promise.all(savedIds().map(id => one('lectures', id).catch(() => null)))).filter(l => l && l.class_no === me.student.class_no);
        $('#l').innerHTML = found.length
            ? `<div class="grid g3">${found.map(lectureCard).join('')}</div>`
            : empty('fa-bookmark', 'Nothing saved yet. Open a lecture and tap Save.');
    } else {
        // hub: live, recorded, saved, upcoming
        const nowIso = new Date().toISOString();
        const [live, soon] = await Promise.all([
            qrows(query(col('lectures'), where('class_no', '==', me.student.class_no), where('live_status', '==', 'live'))),
            qrows(
                query(
                    col('lectures'),
                    where('class_no', '==', me.student.class_no),
                    where('live_status', '==', 'scheduled'),
                    where('scheduled_at', '>=', nowIso),
                    orderBy('scheduled_at'),
                    limit(5)
                )
            )
        ]);
        const liveNow = (live || [])[0];
        content.innerHTML = `
      <div class="hub-grid">
        ${hubCard({ tone: liveNow ? 'live' : '', badge: liveNow ? 'LIVE' : 'OFFLINE', icon: 'fa-video', kicker: 'Live class', title: liveNow ? liveNow.title : 'No Live Now', action: liveNow ? `<a class="btn hub-action" href="?lecture=${liveNow.id}"><i class="fa-solid fa-play"></i>Watch Live</a>` : '' })}
        ${hubCard({ tone: 'rec', badge: 'RECORDED', icon: 'fa-film', kicker: 'Lecture library', title: 'Recorded Lectures', action: '<a class="btn y hub-action" href="?view=recorded"><i class="fa-solid fa-arrow-right"></i>Open</a>' })}
        ${hubCard({ tone: 'sav', badge: 'SAVED', icon: 'fa-bookmark', kicker: 'My library', title: 'Saved Lectures', action: '<a class="btn hub-action" href="?view=saved"><i class="fa-solid fa-arrow-right"></i>Open</a>' })}
      </div>
      <section class="card">
        <div class="card-head"><h3>Upcoming Lectures</h3></div>
        ${(soon || []).length ? soon.map(l => `<a href="?lecture=${l.id}" class="upcoming-row"><b>${esc(l.title)}</b><span class="tag y">${fmtIST(l.scheduled_at)}</span></a>`).join('') : empty('fa-calendar-xmark', 'No upcoming classes.')}
      </section>`;
    }
}
