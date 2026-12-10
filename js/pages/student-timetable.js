import { mountShell } from '../shared/shell.js';
import { rows as qrows, col, query, where } from '../core/db.js';
import { label } from '../core/classes.js';
import { esc, empty, initials, skeleton } from '../shared/ui.js';
const { me, content, studentAvatar } = await mountShell({
    role: 'student',
    active: 'timetable.html',
    title: 'Class Schedule',
    subtitle: 'Your weekly timetable'
});
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
content.innerHTML = `<section class="card">${skeleton(3)}</section>`;
const data = await qrows(query(col('class_timetable'), where('class_no', '==', me.student.class_no)))
    .then(rows => rows.sort((a, b) => (a.day_of_week - b.day_of_week) || String(a.start_time).localeCompare(b.start_time)))
    .catch(() => null);
const today = (new Date().getDay() + 6) % 7 + 1;
const student = me.student;
const identity = `<section class="student-card">
    <span id="studentPageAvatar" class="schedule-avatar">${esc(initials(me.full_name))}</span>
    <div class="student-info"><h2>${esc(me.full_name)}</h2>
        <p>${esc(label(student.class_no))}</p>
        ${student.roll_number ? `<p><strong>Roll No.</strong> ${esc(student.roll_number)}</p>` : ''}
    </div>
</section>`;
const schedule = data === null
    ? empty('fa-wifi', 'Could not load the schedule. Refresh to try again.')
    : data.length
        ? DAYS.map((day, index) => {
            const periods = data.filter(row => row.day_of_week === index + 1);
            if (!periods.length) return '';
            return `<section class="day-card"><h2><i class="fa-solid fa-calendar-day" aria-hidden="true"></i> ${day}
                ${index + 1 === today ? '<span class="tag y">Today</span>' : ''}</h2>
                ${periods.map(period => `<div class="period${/^break$/i.test(period.subject_name || '') ? ' break' : ''}">
                    <span>${esc(String(period.start_time || '').slice(0, 5))} – ${esc(String(period.end_time || '').slice(0, 5))}</span>
                    <div><strong>${esc(period.subject_name)}</strong>
                        ${[period.teacher_name, period.room].filter(Boolean).length ? `<small>${[period.teacher_name, period.room].filter(Boolean).map(esc).join(' · ')}</small>` : ''}
                    </div></div>`).join('')}
                </section>`;
        }).join('')
        : empty('fa-clock', 'Your class schedule has not been added yet.');
content.classList.add('timetable-reference');
content.innerHTML = identity + schedule;

studentAvatar.then(url => {
    if (!url) return;
    const image = new Image();
    image.alt = '';
    image.src = url;
    content.querySelector('#studentPageAvatar')?.replaceWith(image);
});
