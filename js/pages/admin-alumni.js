import { mountShell } from '../shared/shell.js';
import { db, doc, addDoc, setDoc, deleteDoc, rows as qrows, col, query, orderBy } from '../core/db.js';
import { compressImage, upload, removeFile, signed } from '../core/storage.js';
import { formModal } from '../shared/forms.js';
import { $, $$, esc, toast, empty, skeleton } from '../shared/ui.js';
const { content } = await mountShell({
    role: 'admin',
    active: 'alumni.html',
    title: 'Alumni',
    subtitle: 'Add alumni; categories show automatically on the student side'
});
const CATS = [
    'Achiever',
    'Doctor',
    'Engineer',
    'Civil Services',
    'Teacher',
    'Entrepreneur',
    'Higher Studies',
    'Other'
];
content.innerHTML = `<section class="card"><div class="card-head"><h3>Alumni</h3><button class="btn y" id="add"><i class="fa-solid fa-plus"></i>Add alumnus</button></div><div id="list">${skeleton(3)}</div></section>`;
const urls = {};
const url = p => urls[p] || '';
async function load() {
    const data = await qrows(query(col('alumni'), orderBy('batch_year', 'desc'), orderBy('name')));
    await Promise.all(
        data.filter(a => a.photo_path).map(async a => {
            urls[a.photo_path] = await signed(a.photo_path, 3600, 'alumni-photos');
        })
    );
    $('#list').innerHTML = (data || []).length
        ? `<div class="table-wrap"><table class="t"><thead><tr><th>Name</th><th>Category</th><th>Batch</th><th>Achievement</th><th>Shown</th><th></th></tr></thead><tbody>${data.map(a => `<tr><td><div style="display:flex;gap:10px;align-items:center">${a.photo_path ? `<img class="avatar" src="${esc(url(a.photo_path))}" alt="">` : `<span class="avatar">${esc(a.name[0])}</span>`}${esc(a.name)}</div></td><td>${esc(a.category)}</td><td>${esc(a.batch_year || '')}</td><td>${esc(a.achievement || '')}</td><td><span class="tag ${a.is_published ? 'g' : 'o'}">${a.is_published ? 'Yes' : 'No'}</span></td><td style="white-space:nowrap"><button class="btn sm ${a.is_published ? 'ghost' : 'green'}" data-pb="${a.id}">${a.is_published ? 'Unpublish' : 'Publish'}</button> <button class="btn ghost sm" data-e="${a.id}">Edit</button> <button class="btn red sm" data-d="${a.id}">Delete</button></td></tr>`).join('')}</tbody></table></div>`
        : empty('fa-user-graduate', 'No alumni yet.');
    $$('[data-pb]').forEach(b => b.onclick = async () => {
        const a = data.find(x => x.id === b.dataset.pb);
        try {
            await setDoc(doc(db, 'alumni', a.id), { is_published: !a.is_published }, { merge: true });
            toast(a.is_published ? 'Hidden from students.' : 'Now visible to students.', 'ok');
            load();
        } catch (error) {
            toast(error.message, 'err');
        }
    });
    $$('[data-d]').forEach(b => b.onclick = async () => {
        if (confirm('Delete?')) {
            const a = data.find(x => x.id === b.dataset.d);
            await deleteDoc(doc(db, 'alumni', b.dataset.d));
            if (a?.photo_path) removeFile('alumni-photos', a.photo_path);
            load();
        }
    });
    $$('[data-e]').forEach(b => b.onclick = () => form(data.find(x => x.id === b.dataset.e)));
}
const form = (a = {}) => formModal({
    title: a.id ? 'Edit alumnus' : 'Add alumnus',
    fields: [
        { id: 'name', label: 'Name', placeholder: 'e.g. Nadaf Reza', value: a.name, required: true },
        {
            id: 'cat',
            label: 'Category',
            type: 'select',
            half: true,
            value: a.category,
            options: CATS.map(c => [c, c])
        },
        { id: 'by', label: 'Batch year', value: a.batch_year, half: true },
        { id: 'cl', label: 'Class', type: 'number', value: a.class_no, half: true },
        { id: 'rl', label: 'Roll number', value: a.roll_no, half: true },
        { id: 'role', label: 'Current role / course', value: a.current_role, half: true },
        { id: 'inst', label: 'Institution / organisation', value: a.institution, half: true },
        { id: 'ach', label: 'Achievement', value: a.achievement },
        { id: 'msg', label: 'Message / testimonial', type: 'textarea', value: a.message },
        { id: 'ph', label: 'Photo', type: 'file', accept: 'image/*' },
        { id: 'pub', label: 'Show to students', type: 'checkbox', value: a.is_published ?? true }
    ],
    onSubmit: async (v, mm) => {
        let path = a.photo_path || null;
        if (v.ph) {
            const old = path;
            path = (await upload('alumni-photos', new File([await compressImage(v.ph, 600)], 'p.jpg', { type: 'image/jpeg' }), 'p')).path;
            if (old) removeFile('alumni-photos', old);
        }
        const row = {
            name: v.name,
            category: v.cat,
            batch_year: v.by || null,
            class_no: v.cl ? Number(v.cl) : null,
            roll_no: v.rl || null,
            current_role: v.role || null,
            institution: v.inst || null,
            achievement: v.ach || null,
            message: v.msg || null,
            photo_path: path,
            is_published: v.pub
        };
        if (a.id) await setDoc(doc(db, 'alumni', a.id), row, { merge: true });
        else await addDoc(col('alumni'), { ...row, created_at: new Date().toISOString() });
        mm.remove();
        load();
    }
});
$('#add').onclick = () => form();
load();
