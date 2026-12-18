import { mountShell } from '../shared/shell.js';
import { rows as qrows, one, col, query, where, orderBy } from '../core/db.js';
import { requireRole } from '../core/auth.js';
import { fn } from '../shared/api.js';
import { uploadWithProgress, removeFile } from '../core/storage.js';
import { openViewer, classify, sourceLabel } from '../shared/viewer.js';
import { myClasses, classCards, label } from '../shared/classes-ui.js';
import { formModal } from '../shared/forms.js';
import { $, $$, esc, toast, empty, skeleton, fmtDate, fmtIST, istInputToIso, isoToIstInput, initials, whenNearViewport } from '../shared/ui.js';
const role = document.documentElement.dataset.role,
      type = document.documentElement.dataset.type; // lectures | notes | homework
const T = {
    lectures: ['Lectures', 'lectures.html'],
    notes: ['Notes', 'notes.html'],
    homework: ['Homework', 'homework.html']
}[type];
const LINK_OK = {
    gdrive: /(drive|docs)\.google\.com/i,
    onedrive: /(onedrive\.live\.com|1drv\.ms|sharepoint\.com|onedrive\.com)/i
};
const lectureId = type === 'lectures' ? new URLSearchParams(location.search).get('lecture') : null;
if (lectureId) {
    // Player and comment-thread styles live in ui-refine.css; staff pages do not load it, so load it only for the lecture page.
    await new Promise(done => {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = '../css/ui-refine.css';
        link.onload = link.onerror = done;
        document.head.append(link);
        setTimeout(done, 3000);
    });
}
let me, content;
if (lectureId && !matchMedia('(min-width: 861px)').matches) {
    me = await requireRole([role]);
    document.body.classList.add('lecture-immersive');
    document.body.innerHTML = '<main class="lecture-detail" id="lectureDetail"></main>';
    content = document.querySelector('#lectureDetail');
} else {
    ({ me, content } = await mountShell({ role, active: T[1], title: T[0], subtitle: 'Learning Center' }));
    if (lectureId) content.classList.add('lecture-detail');
}
const P = new URLSearchParams(location.search),
      classNo = P.get('class'),
      subjectId = P.get('subject'),
      isAdmin = role === 'admin';
if (lectureId)
    await lectureDetail(me, content, lectureId);
else if (!classNo)
    content.innerHTML = `<section class="card"><div class="card-head"><h3>Select a class</h3></div>${classCards(await myClasses(me), c => `?class=${c.class_no}`)}</section>`;
else {
    const subs = await qrows(query(col('subjects'), where('class_no', '==', Number(classNo)), orderBy('name')));
    const cur = subs?.find(s => s.id === subjectId);
    content.innerHTML = `<section class="card"><div class="card-head"><div><a class="tag" href="${T[1]}">← Classes</a> <h3 style="display:inline;margin-left:8px">${esc(label(classNo))} · ${T[0]}</h3></div></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px">${(subs || []).map(s => `<a class="btn sm ${s.id === subjectId ? '' : 'ghost'}" href="?class=${classNo}&subject=${s.id}">${esc(s.name)}</a>`).join('') || (isAdmin ? '<span style="color:var(--muted)">No subjects yet. <a href="classes.html"><b>Add subjects</b></a> under Classes &amp; Features.</span>' : '<span style="color:var(--muted)">No subjects have been added to this class yet.</span>')}</div>
    <div id="body">${cur ? skeleton(3) : empty('fa-hand-pointer', 'Choose a subject above.')}</div></section>`;
    if (cur) {
        const statusTag = r => r.live_status === 'live'
            ? '<span class="tag r">LIVE NOW</span>'
            : r.live_status === 'scheduled'
                ? `<span class="tag y">Scheduled</span><div style="font-size:12px;color:var(--muted)">${fmtIST(r.scheduled_at)}</div>`
                : r.live_status === 'cancelled'
                    ? '<span class="tag">Cancelled</span>'
                    : r.live_status === 'ended'
                        ? '<span class="tag">Live ended</span>'
                        : '<span class="tag g">Recorded</span>';
        const load = async () => {
            let data,
                error;
            try {
                data = await qrows(
                    query(
                        col(type),
                        where('class_no', '==', Number(classNo)),
                        where('subject_id', '==', subjectId),
                        orderBy('created_at', 'desc')
                    )
                );
            } catch (e) {
                error = e;
            }
            $('#body').innerHTML = `<div style="display:flex;justify-content:space-between;margin-bottom:10px"><b>${esc(cur.name)}</b><button class="btn y sm" id="add"><i class="fa-solid fa-plus"></i>Add</button></div>` + (error
                ? empty('fa-triangle-exclamation', error.message)
                : (data || []).length
                    ? `<div class="table-wrap"><table class="t"><thead><tr><th>Title</th><th>${type === 'lectures' ? 'Status' : type === 'homework' ? 'Due' : 'Added'}</th><th>Source</th><th></th></tr></thead><tbody>${data.map(r => `<tr><td>${esc(r.title)}<div style="font-size:12px;color:var(--muted)">${fmtDate(r.created_at)}</div></td>
        <td>${type === 'lectures' ? statusTag(r) : type === 'homework' ? esc(r.due_date || '—') : fmtDate(r.created_at)}</td><td>${esc(sourceLabel[r.source_type] || '')}</td>
        <td style="white-space:nowrap"><button class="btn ghost sm" data-o="${r.id}">Open</button>${type === 'lectures' && r.live_status !== 'live' && r.live_status !== 'cancelled' && r.live_status !== 'recorded' ? ` <button class="btn red sm" data-live="${r.id}">Go live</button>` : ''}${type === 'lectures' && r.live_status === 'live' ? ` <button class="btn sm" data-end="${r.id}">End live</button>` : ''}
        ${isAdmin && type === 'lectures' && ['scheduled', 'cancelled'].includes(r.live_status) ? ` <button class="btn ghost sm" data-rs="${r.id}">Reschedule</button>` : ''}${isAdmin && type === 'lectures' && r.live_status === 'scheduled' ? ` <button class="btn ghost sm" data-cx="${r.id}">Cancel class</button>` : ''}${isAdmin ? ` <button class="btn ghost sm" data-e="${r.id}">Edit</button> <button class="btn red sm" data-d="${r.id}">Delete</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`
                    : empty('fa-folder-open', 'Nothing here yet.'));
            $('#add').onclick = () => form();
            $$('[data-o]').forEach(b => b.onclick = () => {
                const r = data.find(x => x.id === b.dataset.o);
                if (type === 'lectures') location.href = `lectures.html?lecture=${encodeURIComponent(r.id)}`;
                else openViewer(r);
            });
            $$('[data-d]').forEach(b => b.onclick = async () => {
                if (!confirm('Delete this permanently?')) return;
                try {
                    await fn('deleteContent', { type, id: b.dataset.d });
                    load();
                } catch (error) {
                    toast(error.message, 'err');
                }
            });
            const rpcStatus = (id, st) => fn
                ('lectureSetStatus', { id, status: st })
                .then(() => {
                    toast(
                        st === 'live'
                            ? 'Live. Students were notified.'
                            : st === 'cancelled'
                                ? 'Class cancelled. Students were notified.'
                                : 'Done.',
                        'ok'
                    );
                    load();
                })
                .catch(error => toast(error.message, 'err'));
            $$('[data-live]').forEach(b => b.onclick = () => rpcStatus(b.dataset.live, 'live'));
            $$('[data-end]').forEach(b => b.onclick = () => rpcStatus(b.dataset.end, 'ended'));
            $$('[data-cx]').forEach(b => b.onclick = () => {
                if (confirm('Cancel this live class? Students will be told and reminders will stop.')) rpcStatus(b.dataset.cx, 'cancelled');
            });
            $$('[data-rs]').forEach(b => b.onclick = () => {
                const r = data.find(x => x.id === b.dataset.rs);
                formModal({
                    title: 'Change class time',
                    fields: [
                        {
                            id: 'w',
                            label: 'New date and time (IST)',
                            type: 'datetime-local',
                            value: isoToIstInput(r.scheduled_at),
                            required: true
                        }
                    ],
                    onSubmit: async (v, mm) => {
                        await fn('lectureReschedule', { id: r.id, when: istInputToIso(v.w) });
                        mm.remove();
                        toast('Time updated.', 'ok');
                        load();
                    }
                });
            });
            $$('[data-e]').forEach(b => b.onclick = () => edit(data.find(x => x.id === b.dataset.e)));
        };

        const edit = r => formModal({
            title: 'Edit',
            fields: [
                { id: 'title', label: 'Title', value: r.title, required: true },
                ...(type === 'lectures'
                    ? [
                        {
                            id: 'description',
                            label: 'Description',
                            type: 'textarea',
                            value: r.description
                        },
                        ...(r.youtube_url
                            ? [{ id: 'yt', label: 'YouTube link', value: r.youtube_url }]
                            : [])
                    ]
                    : []),
                ...(r.link_url ? [{ id: 'lk', label: 'Share link', value: r.link_url }] : []),
                ...(type === 'homework'
                    ? [
                        {
                            id: 'instr',
                            label: 'Instructions',
                            type: 'textarea',
                            value: r.instructions
                        },
                        { id: 'due', label: 'Due date', type: 'date', value: r.due_date }
                    ]
                    : []),
                ...(type !== 'lectures' && !r.link_url
                    ? [
                        {
                            id: 'file',
                            label: 'Replace the file (optional)',
                            type: 'file',
                            accept: '.pdf,.jpg,.jpeg,.png,.docx'
                        }
                    ]
                    : [])
            ],
            onSubmit: async (v, mm) => {
                const body = {
                    type,
                    id: r.id,
                    title: v.title,
                    description: v.description || null,
                    instructions: v.instr || null,
                    due_date: v.due || null,
                    youtube_url: v.yt,
                    link_url: v.lk
                };
                if (v.file) {
                    const err = mm.querySelector('.ferr');
                    err.style.color = 'var(--navy)';
                    const up = await uploadWithProgress('bcc-content', v.file, `${type}/${classNo}`, p => err.textContent = `Uploading… ${p}%`);
                    err.style.color = '';
                    body.file_path = up.path;
                    try {
                        await fn('updateContent', body);
                    } catch (e) {
                        await removeFile('bcc-content', up.path);
                        throw e;
                    }
                } else await fn('updateContent', body);
                mm.remove();
                toast('Saved.', 'ok');
                load();
            }
        });

        const form = () => {
            const srcOpts = type === 'lectures'
                ? [
                    ['youtube', 'YouTube link (recorded lecture)'],
                    ['live', 'Scheduled YouTube live class'],
                    ['gdrive', 'Google Drive link'],
                    ['onedrive', 'OneDrive link']
                ]
                : [
                    ['upload', 'Upload a file (PDF, JPG, PNG, DOCX)'],
                    ['gdrive', 'Google Drive link'],
                    ['onedrive', 'OneDrive link']
                ];
            const fields = [
                { id: 'title', label: 'Title', required: true },
                ...(type === 'lectures'
                    ? [{ id: 'description', label: 'Description (optional)', type: 'textarea' }]
                    : []),
                ...(type === 'homework'
                    ? [
                        { id: 'instr', label: 'Instructions', type: 'textarea' },
                        { id: 'due', label: 'Due date', type: 'date', half: true }
                    ]
                    : []),
                { id: 'src', label: 'Where is the file?', type: 'select', options: srcOpts },
                {
                    id: 'yt',
                    label: 'YouTube link',
                    placeholder: 'https://www.youtube.com/watch?v=… or a live link'
                },
                {
                    id: 'when',
                    label: 'Live class starts (India time, IST)',
                    type: 'datetime-local',
                    hint: 'Students get a reminder 10 minutes before, and a notification when you press Go live.'
                },
                {
                    id: 'lk',
                    label: 'Share link',
                    placeholder: 'Paste the Google Drive / OneDrive share link',
                    hint: 'Set the file to “Anyone with the link can view”. Note: anyone who has the link can open it.'
                },
                {
                    id: 'file',
                    label: 'File (DOCX up to 6 MB, PDF/JPG/PNG up to 15 MB)',
                    type: 'file',
                    accept: '.pdf,.jpg,.jpeg,.png,.docx'
                },
                ...(type === 'lectures'
                    ? [{ id: 'dl', label: 'Students may download', type: 'checkbox' }]
                    : [])
            ];
            const m = formModal({
                title: `Add ${T[0].toLowerCase().replace(/s$/, '')}`,
                submitLabel: 'Publish',
                fields,
                onSubmit: async (v, mm) => {
                    const s = v.src,
                          body = {
                              type,
                              class_no: Number(classNo),
                              subject_id: subjectId,
                              title: v.title,
                              source: s,
                              description: v.description || null,
                              instructions: v.instr || null,
                              due_date: v.due || null
                          };
                    if (s === 'youtube' || s === 'live') {
                        if (!/youtu/.test(v.yt)) throw new Error('Paste a valid YouTube link.');
                        body.youtube_url = v.yt;
                    }
                    if (s === 'gdrive' || s === 'onedrive') {
                        if (!LINK_OK[s].test(v.lk)) throw new Error(`That does not look like a ${sourceLabel[s]} link.`);
                        body.link_url = v.lk;
                        body.downloadable = !!v.dl;
                    }
                    let up = null;
                    if (s === 'upload') {
                        if (!v.file) throw new Error('Choose a file to upload.');
                        const ext = (v.file.name.split('.').pop() || '').toLowerCase();
                        if (!['pdf', 'jpg', 'jpeg', 'png', 'docx'].includes(ext)) throw new Error('Files must be PDF, JPG, PNG or DOCX.');
                        if (ext === 'docx' && v.file.size > 6 * 1024 * 1024) throw new Error('Word documents may be up to 6 MB.');
                        if (v.file.size > 15 * 1024 * 1024) throw new Error('The file is larger than 15 MB.');
                        const err = mm.querySelector('.ferr');
                        err.style.color = 'var(--navy)';
                        up = await uploadWithProgress('bcc-content', v.file, `${type}/${classNo}`, p => err.textContent = `Uploading… ${p}%`);
                        err.style.color = '';
                        body.file_path = up.path;
                    }
                    if (s === 'live') {
                        const iso = istInputToIso(v.when);
                        if (!iso || new Date(iso) <= new Date()) throw new Error('Choose a start time in the future (India time).');
                        body.scheduled_at = iso;
                    }
                    try {
                        await fn('saveContent', body);
                    } catch (e) {
                        if (up) await removeFile('bcc-content', up.path);
                        throw e;
                    }
                    mm.remove();
                    toast(
                        s === 'live'
                            ? 'Live class scheduled. Students are notified.'
                            : 'Published. Students are notified.',
                        'ok'
                    );
                    load();
                }
            });
            const sync = () => {
                const s = m.querySelector('#f_src').value,
                      show = (id, on) => {
                          const el = m.querySelector('#f_' + id);
                          if (el) el.closest('label, div').style.display = on ? '' : 'none';
                      };
                show('yt', s === 'youtube' || s === 'live');
                show('when', s === 'live');
                show('lk', s === 'gdrive' || s === 'onedrive');
                show('file', s === 'upload');
                show('dl', s === 'gdrive' || s === 'onedrive');
            };
            m.querySelector('#f_src').onchange = sync;
            sync();
        };
        load();
    }
}


/* ---------- Lecture page for admin and teacher: same layout as the student lecture page ---------- */
function dateText(value) {
    return typeof value === 'string' && Number.isFinite(Date.parse(value)) ? fmtIST(value) : '';
}
function isRecorded(lecture) {
    return lecture.live_status === 'recorded' || (!lecture.live_status && !lecture.scheduled_at);
}
function badge(lecture) {
    const status = { live: ['r', 'LIVE'], scheduled: ['y', 'Scheduled'], ended: ['', 'Ended'], cancelled: ['', 'Cancelled'] }[lecture.live_status];
    return status ? `<span class="tag ${status[0]}">${status[1]}</span>` : '';
}
function failure(text) {
    return empty('fa-wifi', text);
}

function stageMessage(stage, icon, text, action) {
    stage.innerHTML = `<div class="lp-msg"><i class="fa-solid ${esc(icon)}" aria-hidden="true"></i><p>${esc(text)}</p>${action ? '<button class="btn y sm" type="button">Open lecture</button>' : ''}</div>`;
    return stage.querySelector('button');
}

function mountFrame(stage, src, title, allow, sandbox) {
    const frame = document.createElement('iframe');
    frame.className = 'lp-frame';
    if (sandbox) frame.setAttribute('sandbox', sandbox);
    frame.src = src;
    frame.title = title;
    frame.allow = allow;
    frame.allowFullscreen = true;
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    const fit = () => {
        const { clientWidth: w, clientHeight: h } = stage;
        if (!w || !h) return;
        frame.setAttribute('width', String(w));
        frame.setAttribute('height', String(h));
    };
    fit();
    stage.replaceChildren(frame);
    if ('ResizeObserver' in window) new ResizeObserver(fit).observe(stage);
    else addEventListener('resize', fit);
    frame.addEventListener('load', () => {
        for (const delay of [250, 1200]) setTimeout(() => {
            frame.style.setProperty('height', 'calc(100% - 1px)', 'important');
            requestAnimationFrame(() => requestAnimationFrame(() => frame.style.removeProperty('height')));
        }, delay);
    }, { once: true });
    return frame;
}

function attachPlayback(stage, info, lecture) {
    if (['cancelled', 'scheduled'].includes(lecture.live_status)) {
        stageMessage(stage, 'fa-circle-play', lecture.live_status === 'cancelled' ? 'This class was cancelled.' : 'This live class has not started yet.');
        return;
    }
    if (info.kind === 'youtube') {
        const source = new URL(info.url);
        const id = source.pathname.split('/').at(-1);
        stage.innerHTML = `<button type="button" class="lp-poster" aria-label="Play lecture">
            <img src="https://i.ytimg.com/vi/${esc(id)}/maxresdefault.jpg" alt="">
            <span class="lp-play" aria-hidden="true"><i class="fa-solid fa-play"></i></span></button>`;
        const thumb = stage.querySelector('img');
        const fallback = () => { thumb.onload = thumb.onerror = null; thumb.src = `https://i.ytimg.com/vi/${id}/hqdefault.jpg`; };
        thumb.onerror = fallback;
        thumb.onload = () => { if (thumb.naturalWidth <= 120) fallback(); };
        stage.querySelector('button').addEventListener('click', () => {
            source.searchParams.set('controls', '1');
            source.searchParams.set('fs', '1');
            for (const key of ['autoplay', 'playsinline']) source.searchParams.set(key, '1');
            source.searchParams.set('rel', '0');
            const frame = mountFrame(stage, source.href, lecture.title || 'Lecture video', 'autoplay; fullscreen; picture-in-picture; encrypted-media',
                'allow-scripts allow-same-origin allow-presentation');
            frame.focus();
        }, { once: true });
    } else if (info.kind === 'embed') {
        mountFrame(stage, info.url, lecture.title || 'Lecture', 'fullscreen; picture-in-picture');
    } else {
        const button = stageMessage(stage, 'fa-circle-play', info.message || info.note || 'This lecture has no embedded video.', !!info.open);
        button?.addEventListener('click', () => openViewer(lecture, { allowDownload: true }));
    }
}

function wireDiscussion(root, me, lecture) {
    const list = root.querySelector('#lectureComments');
    const form = root.querySelector('form');
    const input = form.elements.comment;
    const count = root.querySelector('#lectureCommentCount');
    const replyLabel = root.querySelector('#lectureReply');
    const replyText = replyLabel.querySelector('span');
    const comments = new Map();
    let replyTo = null;
    let generation = 0;
    const collapsed = new Set();
    const canDelete = me.role === 'admin';
    function reply(comment) {
        replyTo = comment?.id || null;
        replyLabel.hidden = !comment;
        replyText.textContent = comment ? 'Replying to ' + comment.author_name : '';
        if (comment) input.focus();
    }
    async function load() {
        const version = ++generation;
        try {
            const data = await qrows(query(col('lectures', lecture.id, 'comments'),
                where('class_no', '==', lecture.class_no), orderBy('created_at')));
            if (version !== generation) return;
            comments.clear();
            data.forEach(comment => comments.set(comment.id, comment));
            const children = new Map();
            for (const comment of data) {
                const key = comments.has(comment.parent_id) ? comment.parent_id : null;
                if (!children.has(key)) children.set(key, []);
                children.get(key).push(comment);
            }
            const placed = new Set();
            function entry(comment, depth = 0) {
                if (placed.has(comment.id)) return '';
                placed.add(comment.id);
                const replies = depth < 40 ? (children.get(comment.id) || []) : [];
                const isCollapsed = collapsed.has(comment.id);
                const parent = comments.get(comment.parent_id);
                return `<article class="lecture-comment"><div class="lecture-comment-body">
                  <span class="avatar" aria-hidden="true">${esc(initials(comment.author_name))}</span><div class="lecture-comment-copy">
                  <div class="lecture-comment-meta"><b>${esc(comment.author_name)}</b>
                  ${['teacher', 'admin'].includes(comment.author_role) ? `<span class="tag y">${comment.author_role === 'admin' ? 'Admin' : 'Teacher'}</span>` : ''}
                  <small>${esc(dateText(comment.created_at))}</small></div>
                  <p>${parent ? `<mark>@${esc(parent.author_name)}</mark> ` : ''}${esc(comment.body)}</p>
                  <button class="lecture-comment-action" type="button" data-reply="${esc(comment.id)}">Reply</button>${canDelete ? ` <button class="lecture-comment-action" type="button" data-del="${esc(comment.id)}" style="color:var(--red)">Delete</button>` : ''}
                  </div></div>
                  ${replies.length ? `<button class="lecture-comment-action lecture-thread-toggle" type="button" data-thread="${esc(comment.id)}" aria-expanded="${!isCollapsed}">${isCollapsed ? 'Show replies' : 'Hide replies'}</button>
                    <div class="lecture-thread${depth >= 2 ? ' compact' : ''}" ${isCollapsed ? 'hidden' : ''}>${replies.map(item => entry(item, depth + 1)).join('')}</div>` : ''}
                  </article>`;
            }
            let html = (children.get(null) || []).map(comment => entry(comment)).join('');
            html += data.filter(comment => !placed.has(comment.id)).map(comment => entry(comment)).join('');
            list.innerHTML = html || empty('fa-comments', 'No comments yet.');
            count.textContent = String(data.length);
        } catch {
            if (version === generation) list.innerHTML = failure('Could not load comments. Refresh to try again.');
        }
    }
    const stop = whenNearViewport(root, load);
    replyLabel.querySelector('button').onclick = () => reply(null);
    list.addEventListener('click', async event => {
        const button = event.target.closest('[data-reply], [data-thread], [data-del]');
        if (!button) return;
        if (button.dataset.reply) reply(comments.get(button.dataset.reply));
        else if (button.dataset.del) {
            if (!confirm('Delete this comment?')) return;
            try {
                await fn('deleteLectureComment', { lecture_id: lecture.id, id: button.dataset.del });
                stop();
                await load();
            } catch (error) {
                toast(error.message, 'err');
            }
        } else {
            const id = button.dataset.thread;
            const thread = button.nextElementSibling;
            thread.hidden = !thread.hidden;
            if (thread.hidden) collapsed.add(id); else collapsed.delete(id);
            button.setAttribute('aria-expanded', String(!thread.hidden));
            button.textContent = thread.hidden ? 'Show replies' : 'Hide replies';
        }
    });
    form.addEventListener('submit', async event => {
        event.preventDefault();
        const body = input.value.trim();
        if (!body) return;
        const submit = form.querySelector('[type="submit"]');
        submit.disabled = true;
        try {
            await fn('postLectureComment', { lecture_id: lecture.id, body, parent_id: replyTo });
            input.value = '';
            reply(null);
            stop();
            await load();
        } catch (error) {
            toast(error.message, 'err');
        } finally {
            submit.disabled = false;
        }
    });
}

async function lectureDetail(me, content, id) {
    let lecture;
    try { lecture = await one('lectures', id); } catch {}
    const allowed = lecture && (me.role === 'admin' || (me.teacher?.assignments || []).some(a => Number(a.class_no) === Number(lecture.class_no)));
    const backHref = lecture ? `lectures.html?class=${lecture.class_no}&subject=${encodeURIComponent(lecture.subject_id || '')}` : 'lectures.html';
    const back = `<a class="btn ghost sm" href="${backHref}">Back to lectures</a>`;
    if (!allowed) {
        content.innerHTML = `<section class="lecture-details">${back}${empty('fa-circle-play', 'This lecture is not available.')}</section>`;
        return;
    }
    document.title = lecture.title + ' · Brilliant Coaching Centre';
    const date = dateText(lecture.scheduled_at || lecture.created_at);
    content.innerHTML = `<div class="lecture-top">
      <a class="btn ghost sm lecture-back-desk" href="${backHref}"><i class="fa-solid fa-arrow-left" aria-hidden="true"></i> Back to Lectures</a>
      <section class="lp" aria-label="Lecture video"><div class="lp-stage" id="lecturePlayer"><div class="lp-msg"><i class="fa-solid fa-circle-play" aria-hidden="true"></i><p>Preparing lecture…</p></div></div></section>
      <section class="lecture-details lecture-info"><h1>${esc(lecture.title)}</h1>
      <div class="lecture-meta"><span class="tag y lecture-meta-start" id="lectureSubject" ${lecture.subject_name ? '' : 'hidden'}>${esc(lecture.subject_name || '')}</span>
      ${isRecorded(lecture) ? '<span class="tag y lecture-meta-mid">Recorded lecture</span>' : badge(lecture).replace('class="tag', 'class="lecture-meta-mid tag')}
      <span class="tag lecture-meta-end">Class ${esc(lecture.class_no)}</span></div>
      <p class="lecture-date">${esc(date)}</p></section></div>
      <div class="lecture-scroll">
      <div class="lecture-details lecture-ask"><div class="card-head">
      <h2><i class="fa-regular fa-message" aria-hidden="true"></i> Ask Your Doubt</h2><span class="tag y" id="lectureCommentCount" aria-label="Comment count">—</span>
      <a class="lecture-back-mob" href="${backHref}" aria-label="Back to lectures">Back</a></div></div>
      <form class="lecture-comment-form lecture-details"><div id="lectureReply" hidden><span></span> <button class="lecture-comment-action" type="button">Cancel reply</button></div>
      <div class="lecture-composer"><span class="avatar" aria-hidden="true">${esc(initials(me.full_name))}</span>
      <input class="input" name="comment" aria-label="Write a comment" maxlength="500" placeholder="Write a comment…" required>
      <button class="btn y sm" type="submit">Post</button></div></form>
      <div id="lectureComments" class="lecture-details lecture-comments" aria-live="polite"></div></div>`;
    if (!lecture.subject_name && lecture.subject_id) one('subjects', lecture.subject_id).then(subject => {
        if (!subject?.name) return;
        const tag = content.querySelector('#lectureSubject');
        tag.textContent = subject.name;
        tag.hidden = false;
    }).catch(() => {});
    const target = content.querySelector('#lecturePlayer');
    if (['cancelled', 'scheduled'].includes(lecture.live_status)) attachPlayback(target, {}, lecture);
    else classify(lecture).then(info => attachPlayback(target, info, lecture))
        .catch(() => { target.innerHTML = failure('Could not load the lecture video.'); });
    wireDiscussion(content, me, lecture);
    document.addEventListener('fullscreenchange', () => {
        if (document.fullscreenElement && target.contains(document.fullscreenElement)) {
            if (matchMedia('(pointer: coarse)').matches) Promise.resolve().then(() => screen.orientation?.lock?.('landscape')).catch(() => {});
        } else if (!document.fullscreenElement) {
            try { screen.orientation?.unlock?.(); } catch {}
        }
    });
}
