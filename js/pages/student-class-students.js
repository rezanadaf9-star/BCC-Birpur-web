import { mountShell } from '../shared/shell.js';
import { fn } from '../shared/api.js';
import { photo } from '../core/storage.js';
import { $, $$, esc, empty, skeleton } from '../shared/ui.js';

const { content } = await mountShell({
    role: 'student',
    active: 'class-students.html',
    title: 'Class Students',
    subtitle: 'Your classmates'
});
content.innerHTML = `<section class="card"><div class="card-head"><h3 id="count">Classmates</h3><input class="input" id="find" placeholder="Search by name" style="max-width:240px"></div><div id="list">${skeleton(4)}</div></section>`;

let students = [];
try {
    students = await fn('classStudents', {});
} catch (error) {
    $('#list').innerHTML = empty('fa-triangle-exclamation', error.message);
}

function draw() {
    const term = $('#find').value.trim().toLowerCase();
    const shown = students.filter(student => student.name.toLowerCase().includes(term));
    $('#count').textContent = `${students.length} students`;
    $('#list').innerHTML = shown.length
        ? `<div class="classmates">${shown.map(student => `
        <article class="classmate${student.me ? ' me' : ''}">
            <span class="avatar classmate-photo" data-photo="${esc(student.photo_path || '')}">${esc(student.name[0])}</span>
            <b>${esc(student.name)}${student.me ? ' <span class="tag y">YOU</span>' : ''}</b>
            <small>Roll ${esc(student.roll)}</small>
            ${student.rank ? `<span class="classmate-rank">Rank ${student.rank} · ${student.pct}%</span>` : ''}
        </article>`).join('')}</div>`
        : empty('fa-user-group', 'No students found.');
    $$('.classmate-photo[data-photo]').forEach(async element => {
        if (!element.dataset.photo) return;
        try {
            const url = await photo(element.dataset.photo);
            if (url) element.innerHTML = `<img src="${url}" alt="">`;
        } catch {
            /* keep the initial */
        }
    });
}
$('#find').oninput = draw;
if (students.length || !$('#list').innerHTML.includes('triangle')) draw();
