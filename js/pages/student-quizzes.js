import { mountShell } from '../shared/shell.js';
import { rows as qrows, col, query, where, orderBy, collectionGroup, getDocs, db } from '../core/db.js';
import { $, esc, empty, skeleton, fmtIST } from '../shared/ui.js';
import { hubCard } from '../shared/subject-ui.js';
const { me, content } = await mountShell({ role: 'student', active: 'quizzes.html', title: 'Quizzes', subtitle: 'Learning Center' });
content.innerHTML = `<section class="card" id="v">${skeleton(4)}</section>`;
const [qz, at] = await Promise.all([
    qrows(
        query(
            col('quizzes'),
            where('class_no', '==', me.student.class_no),
            where('is_active', '==', true),
            orderBy('created_at', 'desc')
        )
    ),
    getDocs(query(collectionGroup(db, 'attempts'), where('student_id', '==', me.id))).then(r => r.docs.map(d => ({ id: d.ref.parent.parent.id, ...d.data() })))
]);
const now = Date.now(),
      done = Object.fromEntries((at || []).map(a => [a.quiz_id, a]));
const st = q => done[q.id]
    ? 'done'
    : q.start_at && new Date(q.start_at) > now
        ? 'soon'
        : q.end_at && new Date(q.end_at) < now ? 'ended' : 'open';
const TYPE_ICON = {
    weekly: 'fa-calendar-week',
    monthly: 'fa-calendar-days',
    chapter: 'fa-book',
    chapterwise: 'fa-book'
};
const typeKey = quiz => String(quiz.quiz_type || 'quiz').toLowerCase().replace(/[^a-z]/g, '');
const typeLabel = quiz => String(quiz.quiz_type || 'Quiz').replace(/[_-]/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
const statusLabel = { open: 'Available', done: 'Attempted', soon: 'Upcoming', ended: 'Ended' };

const quizzes = qz || [];
const openNow = quizzes.find(q => st(q) === 'open');
const latestAttempt = (at || []).slice().sort((a, b) => String(b.submitted_at || '').localeCompare(String(a.submitted_at || '')))[0];
const types = [...new Map(quizzes.map(q => [typeKey(q), q])).values()];
const selectedType = new URLSearchParams(location.search).get('type')
    || (types.find(q => quizzes.some(x => typeKey(x) === typeKey(q) && st(x) === 'open')) || types[0] || {}).quiz_type;

const quizCard = q => {
    const state = st(q),
          attempt = done[q.id];
    return `<div class="card quiz-item"><div class="quiz-item-top"><span class="tag">${esc(typeLabel(q))}</span><span class="tag ${state === 'open' ? 'g' : state === 'done' ? 'y' : 'o'}">${statusLabel[state]}</span></div>
    <h4>${esc(q.title)}</h4>
    <small>${esc(q.subject_name || 'All subjects')} · ${q.duration_minutes} min${q.start_at && state === 'soon' ? ' · starts ' + fmtIST(q.start_at) : ''}</small>
    ${attempt ? `<b class="quiz-score">${attempt.score} / ${attempt.total_marks}</b><div class="quiz-actions"><a class="btn sm" href="quiz.html?attempt=${attempt.quiz_id}">View result</a><a class="btn ghost sm" href="leaderboard.html?quiz=${q.id}">Leaderboard</a></div>`
      : state === 'open' ? `<div class="quiz-actions"><a class="btn y sm" href="quiz.html?id=${q.id}">Start quiz</a></div>` : ''}</div>`;
};

$('#v').outerHTML = `
  <section class="card quiz-status">
    <span class="quiz-status-icon"><i class="fa-solid fa-bolt"></i></span>
    <div><span class="hub-kicker">Quiz status</span><b class="hub-title">${openNow ? esc(openNow.title) + ' is open' : 'No quiz is active right now'}</b></div>
    ${openNow ? `<a class="btn y" href="quiz.html?id=${openNow.id}">Start quiz</a>` : '<span class="tag">No active quiz</span>'}
  </section>
  ${latestAttempt ? `<section class="card"><div class="card-head"><h3>Your record</h3><a class="btn ghost sm" href="leaderboard.html">Leaderboard</a></div>
    <div class="record-row"><b>${esc((quizzes.find(q => q.id === latestAttempt.quiz_id) || {}).title || 'Latest quiz')}</b><span class="tag y">${latestAttempt.score} / ${latestAttempt.total_marks}</span><a class="btn sm" href="quiz.html?attempt=${latestAttempt.quiz_id}">View result</a></div></section>` : ''}
  ${types.length ? `<div class="hub-grid">${types.map(q => hubCard({ tone: typeKey(q) === typeKey({ quiz_type: selectedType }) ? '' : 'rec', badge: quizzes.filter(x => typeKey(x) === typeKey(q) && st(x) === 'open').length ? 'AVAILABLE' : 'SCHEDULED', icon: TYPE_ICON[typeKey(q)] || 'fa-clipboard-question', kicker: 'Quiz type', title: typeLabel(q), action: `<a class="btn y hub-action" href="?type=${encodeURIComponent(q.quiz_type)}"><i class="fa-solid fa-arrow-right"></i>Open</a>` })).join('')}</div>` : ''}
  <div class="grid g2">${quizzes.filter(q => typeKey(q) === typeKey({ quiz_type: selectedType })).map(quizCard).join('') || (quizzes.length ? '' : `<section class="card">${empty('fa-list-check', 'No quizzes right now.')}</section>`)}</div>`;
