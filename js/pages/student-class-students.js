import { mountShell } from '../shared/shell.js';
import { fn } from '../shared/api.js';
import { photo } from '../core/storage.js';
import { $, $$, esc, empty, skeleton } from '../shared/ui.js';

const { me, content } = await mountShell({
    role: 'student',
    active: 'class-students.html',
    title: 'Our Class Students',
    subtitle: `Class ${me_class()} • Student achievements & goals`
});
function me_class() { try { return JSON.parse(localStorage.getItem('bcc-accounts') || '[]').find(a => a.id === localStorage.getItem('bcc-current'))?.classNo ?? ''; } catch (e) { return ''; } }
content.innerHTML = `<div class="cs-page">${skeleton(4)}</div>`;
let students = [];
try {
    students = await fn('classStudents', {});
} catch (error) {
    content.innerHTML = `<section class="card">${empty('fa-triangle-exclamation', error.message)}</section>`;
    throw error;
}
const photos = {};
await Promise.all(students.filter(s => s.photo_path).map(async s => { try { photos[s.id] = await photo(s.photo_path); } catch (e) { /* initial letter stays */ } }));
const num = v => (v == null ? null : Math.round(Number(v) * 100) / 100);
const best = Math.max(0, ...students.map(s => Number(s.pct) || 0));
const cls = me?.student?.class_no ?? me_class();
const av = (s, big) => photos[s.id] ? `<img src="${esc(photos[s.id])}" alt="">` : `<span class="ph">${esc((s.name || '?').trim()[0] || '?')}</span>`;
content.innerHTML = `<div class="cs-page">
  <section class="intro"><div><span class="eyebrow"><i class="fa-solid fa-users"></i> CLASS DIRECTORY</span><h2>Meet your classmates</h2>
    <p>Explore class performance, celebrate achievements and discover what motivates each student.</p></div>
    <div class="intro-icon"><i class="fa-solid fa-graduation-cap"></i></div></section>
  <section class="summary"><div><span>Students listed</span><strong>${students.length}</strong></div>
    <div><span>Highest percentage</span><strong>${best ? num(best) + '%' : '—'}</strong></div><div><span>Class</span><strong>${esc(cls ? 'Class ' + cls : '—')}</strong></div></section>
  <section class="directory"><div class="directory-head"><div><h2>Class Student List</h2><p>Tap a student to view their profile and performance</p></div>
    <div class="directory-actions"><select id="sortStudents" aria-label="Sort students"><option value="rank">Rank: highest first</option><option value="roll">Roll: lowest first</option><option value="name">Name: A to Z</option><option value="percentage">Percentage: highest first</option></select>
      <a href="profile.html" class="my-goal"><i class="fa-solid fa-pen"></i> Edit My Goal</a></div></div>
    <div class="table-scroll"><table><thead><tr><th>Rank</th><th>Student</th><th>Roll No.</th><th>Marks</th><th>Percentage</th><th>Profile</th></tr></thead><tbody id="studentRows"></tbody></table></div>
    <p id="emptyStudents" class="empty" hidden>No students found.</p></section>
  <div id="studentModal" class="csm-modal" hidden><div class="modal-backdrop" data-close="true"></div>
    <section class="modal-card" role="dialog" aria-modal="true" aria-labelledby="modalName"><button class="modal-close" id="closeModal" aria-label="Close profile"><i class="fa-solid fa-xmark"></i></button><div id="modalContent"></div></section></div>
</div>`;
const rows = $('#studentRows'), sortSel = $('#sortStudents'), modal = $('#studentModal'), mc = $('#modalContent');
const dash = (v, f = x => x) => (v == null ? 'Not available' : esc(f(v)));
function render() {
    const list = [...students], v = sortSel.value;
    const rollN = s => (s.roll == null || s.roll === '' ? Infinity : Number(s.roll));
    if (v === 'roll') list.sort((a, b) => rollN(a) - rollN(b) || a.name.localeCompare(b.name));
    else if (v === 'name') list.sort((a, b) => a.name.localeCompare(b.name));
    else if (v === 'percentage') list.sort((a, b) => (Number(b.pct) || 0) - (Number(a.pct) || 0));
    else list.sort((a, b) => (a.rank ?? 1e6) - (b.rank ?? 1e6) || a.name.localeCompare(b.name));
    rows.innerHTML = list.map(s => `<tr tabindex="0" data-id="${esc(s.id)}" aria-label="View ${esc(s.name)} profile"><td><span class="rank">${s.rank ? '#' + s.rank : '—'}</span></td><td><div class="person">${av(s)}<span>${esc(s.name)}${s.me ? '<span class="me-tag">YOU</span>' : ''}</span></div></td><td>${dash(s.roll)}</td><td>${s.om == null ? 'Not available' : esc(num(s.om) + ' / ' + num(s.fm))}</td><td><span class="percent">${s.pct == null ? '—' : esc(num(s.pct)) + '%'}</span></td><td><button class="view-btn" data-id="${esc(s.id)}">View Profile <i class="fa-solid fa-arrow-right"></i></button></td></tr>`).join('');
    $('#emptyStudents').hidden = list.length > 0;
}
function open(id) {
    const s = students.find(x => x.id === id);
    if (!s) return;
    const q = s.quiz;
    mc.innerHTML = `<div class="modal-hero"><div class="modal-topline"><span class="modal-tag"><i class="fa-solid fa-user-graduate"></i> STUDENT SPOTLIGHT</span><span class="modal-rank">CLASS RANK ${s.rank ? '#' + s.rank : '—'}</span></div>
      <div class="modal-identity">${av(s)}<div><h2 id="modalName">${esc(s.name)}</h2><p>Class ${esc(cls || '')}</p><span class="modal-roll"><i class="fa-solid fa-id-badge"></i> Roll No. ${dash(s.roll)}</span></div></div></div>
      <div class="modal-body"><div class="modal-section-title"><span class="section-symbol"><i class="fa-solid fa-chart-simple"></i></span><div><h3>Academic performance</h3><p>A snapshot of classroom achievement</p></div></div>
      <div class="modal-stats"><div><span>Class rank</span><strong>${s.rank ? '#' + s.rank : '—'}</strong></div><div><span>Percentage</span><strong>${s.pct == null ? '—' : esc(num(s.pct)) + '%'}</strong></div><div><span>Total marks</span><strong>${s.om == null ? '—' : esc(num(s.om) + ' / ' + num(s.fm))}</strong></div></div>
      <div class="modal-section-title"><span class="section-symbol"><i class="fa-solid fa-clipboard-check"></i></span><div><h3>Quiz performance</h3><p>${q ? 'Latest quiz: ' + esc(q.title) : 'Latest quiz'}</p></div></div>
      <div class="quiz-box"><div><span>Quiz marks</span><strong>${q ? esc(num(q.score) + ' / ' + num(q.total)) : 'Not available'}</strong></div><div><span>Quiz rank</span><strong>${q ? '#' + esc(q.rank) : 'Not available'}</strong></div></div>
      <div class="modal-section-title"><span class="section-symbol"><i class="fa-solid fa-bullseye"></i></span><div><h3>Dedication &amp; goal</h3><p>In their own words</p></div></div>
      <div class="goal-box"><i class="fa-solid fa-quote-left" aria-hidden="true"></i><span>${s.goal ? esc(s.goal) : 'This student has not shared a dedication message yet.'}</span></div></div>`;
    modal.hidden = false;
    document.body.classList.add('cs-open');
    $('#closeModal').focus();
}
const close = () => { modal.hidden = true; document.body.classList.remove('cs-open'); };
rows.addEventListener('click', e => { const el = e.target.closest('[data-id]'); if (el) open(el.dataset.id); });
rows.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('tr[data-id]')) { e.preventDefault(); open(e.target.dataset.id); } });
modal.addEventListener('click', e => { if (e.target.closest('#closeModal') || e.target.dataset.close) close(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !modal.hidden) close(); });
sortSel.addEventListener('change', render);
render();
