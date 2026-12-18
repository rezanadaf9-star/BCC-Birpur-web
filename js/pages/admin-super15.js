import { openStudyMaterial } from '../shared/safe-url.js';
import { mountShell } from '../shared/shell.js';
import { db, doc, setDoc, rows as qrows, col, query, orderBy, where, limit, onSnapshot } from '../core/db.js';
import { pageStudents } from '../data/people.js';
import { fn } from '../shared/api.js';
import { upload, removeFile, fileBlobUrl } from '../core/storage.js';
import { formModal } from '../shared/forms.js';
import { $, $$, esc, toast, empty, skeleton, fmtIST } from '../shared/ui.js';
import { openMeeting } from '../shared/meeting.js';
import { chatMarkup, drawChat, wireChat } from '../shared/chat-ui.js';
const role = document.documentElement.dataset.role,
      isAdmin = role === 'admin';
const { me, content } = await mountShell({ role, active: 'super15.html', title: 'Super 15 Batch', subtitle: 'Connecting Center' });
const can = key => isAdmin || me.teacher?.super15?.[key] === true;
const staffClasses = isAdmin ? [10, 12] : [...new Set((me.teacher?.assignments || []).map(a => Number(a.class_no)))].filter(c => c === 10 || c === 12);
const TABS = [
    ['members', 'Members', can('roster')],
    ['lectures', 'Lectures', true],
    ['notes', 'Notes', true],
    ['materials', 'Materials', can('read_materials') || can('publish')],
    ['homework', 'Homework', true],
    ['meetings', 'Meetings', isAdmin || can('meetings') || can('manage_meetings')],
    ['chat', 'Group discussion', isAdmin || can('read_chat')],
    ['comments', 'Lecture comments', true]
].filter(t => t[2]);
let tab = TABS[0][0], unsub = null, ended = false;
content.innerHTML = `<div class="super15-tabs">${TABS.map(([k, l]) => `<button class="btn sm ${k === tab ? '' : 'ghost'}" data-tab="${k}">${l}</button>`).join('')}</div><section class="card" id="s15v" style="margin-top:12px">${skeleton(3)}</section><div id="stage"></div>`;
const linkCards = (page, label, icon) => staffClasses.length
    ? `<p style="color:var(--muted);margin:0 0 12px">Super 15 students are in Class 10 and Class 12, so ${label.toLowerCase()} for the batch is managed per class.</p><div style="display:flex;gap:10px;flex-wrap:wrap">${staffClasses.map(c => `<a class="btn y" href="${page}?class=${c}"><i class="fa-solid ${icon}"></i> Class ${c} · ${label}</a>`).join('')}</div>`
    : empty(icon, 'No Class 10 or Class 12 is assigned to you.');
async function renderMeetings(panel) {
    let data = [];
    try { data = (await fn('myMeetings', { kind: 'super15' })).meetings; } catch {}
    panel.innerHTML = `<div class="card-head"><h3>Super 15 meetings</h3><a class="btn y sm" href="meetings.html">${isAdmin ? 'Schedule / manage' : 'All meetings'}</a></div>`
        + ((data || []).length
            ? data.map(m => `<div style="display:flex;justify-content:space-between;align-items:center;gap:12px;padding:14px;border-radius:14px;background:var(--yellow-wash);margin-bottom:10px"><div><b>${esc(m.title)}</b><div style="font-size:13px;color:var(--muted)">${m.speaker ? esc(m.speaker) + ' · ' : ''}${m.start_at ? fmtIST(m.start_at) : ''}</div></div>${m.status === 'live' ? `<button class="btn red" data-j="${m.id}"><i class="fa-solid fa-video"></i> Join live</button>` : '<span class="tag o">Not started</span>'}</div>`).join('')
            : empty('fa-video', 'No Super 15 meeting scheduled.'));
    panel.querySelectorAll('[data-j]').forEach(b => b.onclick = () => openMeeting({ id: b.dataset.j, host: $('#stage'), name: me.full_name }));
}
function renderChat(panel) {
    panel.innerHTML = chatMarkup({ title: 'Super 15', sub: 'Group chat for Super 15 members', icon: 'fa-bolt' });
    panel.querySelector('#chatBody').innerHTML = '<div class="chat-empty">Loading messages…</div>';
    wireChat(panel, async text => {
        try {
            await fn('postDiscussionMessage', { scope: 'super15', body: text });
        } catch (error) {
            toast(error.message, 'err');
            throw error;
        }
    });
    unsub = onSnapshot(
        query(col('discussion_messages'), where('scope', '==', 'super15'), orderBy('created_at', 'desc'), limit(100)),
        snap => drawChat(panel, snap.docs.map(d => ({ id: d.id, ...d.data() })).reverse(), me.id),
        () => { panel.querySelector('#chatBody').innerHTML = '<div class="chat-empty">Could not load messages. Reopen the discussion to try again.</div>'; }
    );
}
const goTab = async t => {
    if (unsub) { unsub(); unsub = null; }
    tab = t;
    $$('[data-tab]').forEach(b => b.classList.toggle('ghost', b.dataset.tab !== t));
    content.classList.toggle('super15-discussion', t === 'chat');
    const panel = $('#s15v');
    panel.innerHTML = skeleton(3);
    try {
        if (t === 'members') {
            panel.innerHTML = `<div class="card-head"><h3>Members</h3>${isAdmin ? '<button class="btn y" id="add">Add students</button>' : ''}</div><div id="mem">${skeleton(3)}</div>`;
            if (isAdmin) $('#add').onclick = addStudents;
            await members();
        } else if (t === 'materials') {
            panel.innerHTML = `<div class="card-head"><h3>Materials & answer sheets</h3>${can('publish') ? '<button class="btn y" id="mat">Upload</button>' : ''}</div>${can('read_materials') ? `<div id="mats">${skeleton(2)}</div>` : ''}`;
            if (can('publish')) $('#mat').onclick = uploadMaterial;
            if (can('read_materials')) await mats();
        } else if (t === 'lectures') panel.innerHTML = `<div class="card-head"><h3>Lectures</h3></div>${linkCards('lectures.html', 'Lectures', 'fa-chalkboard-user')}`;
        else if (t === 'notes') panel.innerHTML = `<div class="card-head"><h3>Notes</h3></div>${linkCards('notes.html', 'Notes', 'fa-book-open')}`;
        else if (t === 'homework') panel.innerHTML = `<div class="card-head"><h3>Homework</h3></div>${linkCards('homework.html', 'Homework', 'fa-file-pen')}`;
        else if (t === 'meetings') await renderMeetings(panel);
        else if (t === 'chat') renderChat(panel);
        else if (t === 'comments') panel.innerHTML = `<div class="card-head"><h3>Lecture comments</h3></div><p style="color:var(--muted);margin:0 0 12px">Students' doubts and replies under lectures.</p><a class="btn y" href="discussions.html"><i class="fa-solid fa-comments"></i> Open lecture comments</a>`;
    } catch (e) {
        panel.innerHTML = empty('fa-wifi', 'Could not load this section. Try opening it again.');
    }
};
async function members() {
    const data = (await qrows(query(col('super15_members'), orderBy('added_at')))).map(m => ({ ...m, profiles: { full_name: m.name } }));
    const c = Object.fromEntries(data.map(x => [x.student_id, x]));
    $('#mem').innerHTML = (data || []).length
        ? `<div class="table-wrap"><table class="t"><thead><tr><th>Student</th><th>Class</th><th>Status</th><th></th></tr></thead><tbody>${data.map(m => `<tr><td>${esc(m.profiles.full_name)}</td><td>${c[m.student_id]?.class_no ?? ''}</td><td><span class="tag ${m.is_active ? 'g' : 'o'}">${m.is_active ? 'Active' : 'Inactive'}</span></td><td>${isAdmin ? `<button class="btn ghost sm" data-t="${m.student_id}">${m.is_active ? 'Deactivate' : 'Reactivate'}</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`
        : empty('fa-users', 'No members yet.');
    $$('[data-t]').forEach(b => b.onclick = async () => {
        const m = data.find(x => x.student_id === b.dataset.t);
        await setDoc(doc(db, 'super15_members', m.student_id), { is_active: !m.is_active }, { merge: true });
        members();
    });
}
async function mats() {
    const data = await qrows(query(col('super15_materials'), orderBy('created_at', 'desc')));
    $('#mats').innerHTML = (data || []).length
        ? `<div class="table-wrap"><table class="t"><tbody>${data.map(m => `<tr><td><span class="tag">${m.kind === 'answer_sheet' ? 'Answer sheet' : 'Material'}</span></td><td>${esc(m.title)}</td><td><button class="btn ghost sm" data-o="${m.id}">Open</button> ${isAdmin ? `<button class="btn red sm" data-d="${m.id}">Delete</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`
        : empty('fa-folder-open', 'Nothing uploaded yet.');
    $$('[data-o]').forEach(b => b.onclick = async () => {
        const m = data.find(x => x.id === b.dataset.o);
        try {
            await openStudyMaterial(m, fileBlobUrl);
        } catch {
            toast('Could not open.', 'err');
        }
    });
    $$('[data-d]').forEach(b => b.onclick = async () => {
        if (confirm('Delete?')) {
            try {
                await fn('deleteSuper15Material', { id: b.dataset.d });
            } catch (e) {
                toast(e.message, 'err');
            }
            mats();
        }
    });
}
async function addStudents() {
    {
        const st = (await Promise.all([10, 12].map(c => pageStudents({ classNo: c, status: 'active', size: 400 })))).flatMap(r => r.rows);
        const ex = await qrows(col('super15_members'));
        const have = new Set(ex.map(x => x.student_id));
        const list = st.filter(s => !have.has(s.user_id));
        formModal({
            title: 'Add to Super 15',
            intro: 'Only Class 10 and Class 12 students can be added.',
            fields: [
                {
                    id: 'ids',
                    label: 'Students',
                    type: 'multi',
                    required: true,
                    options: list.map(s => [
                        s.user_id,
                        `Class ${s.class_no} · ${s.roll_number || '–'} · ${s.profiles.full_name}`
                    ])
                }
            ],
            onSubmit: async (v, mm) => {
                await fn('super15AddMembers', { ids: v.ids });
                mm.remove();
                members();
            }
        });
    }
}
const uploadMaterial = () => formModal({
    title: 'Upload to Super 15',
    fields: [
        { id: 'title', label: 'Title', required: true },
        {
            id: 'kind',
            label: 'Type',
            type: 'select',
            half: true,
            options: [['material', 'Study material'], ['answer_sheet', 'Answer sheet']]
        },
        {
            id: 'f',
            label: 'File (PDF, JPG, PNG, DOC, DOCX, XLS, XLSX, PPT, PPTX; under 15 MB)',
            type: 'file',
            accept: '.pdf,.jpg,.jpeg,.png,.doc,.docx,.xls,.xlsx,.ppt,.pptx,application/pdf,image/jpeg,image/png,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation'
        },
        { id: 'url', label: 'or a share link (Google Drive / OneDrive)', placeholder: 'https://…' }
    ],
    onSubmit: async (v, mm) => {
        if (!v.f && !v.url) throw new Error('Add a file or a link.');
        if (v.f && v.f.size >= 15 * 1024 * 1024) throw new Error('The file is larger than 15 MB.');
        const up = v.f ? await upload('bcc-content', v.f, `super15-uploads/${me.id}`) : null;
        try {
            await fn('saveSuper15Material', { kind: v.kind, title: v.title, file_path: up?.path, url: up ? undefined : v.url });
        } catch (e) {
            if (up) await removeFile('bcc-content', up.path);
            throw e;
        }
        mm.remove();
        if (can('read_materials')) mats();
    }
});
$$('[data-tab]').forEach(b => b.onclick = () => goTab(b.dataset.tab));
goTab(tab);
