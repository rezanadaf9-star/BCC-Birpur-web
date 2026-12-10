'use strict';
// Dashboards. Numbers are precomputed where possible and cached for a few minutes so that opening the app never scans collections.
//   stats_cache/{key}                       { at, data }   server-only cache of the staff dashboard (5 min)
//   users/{uid}/cache/dashboard             { at, data }   a student's own dashboard (10 min)
const { createHash } = require('node:crypto');
const { onCall } = require('./safe-call');
const { db, callOpts, nowIso, requireSession, assignedClasses, currentSession, hotOpts } = require('./common');
const { attendanceToday, summaryFor } = require('./attendance');
const { feeTotals } = require('./fees');
const istNow = () => new Date(Date.now() + 5.5 * 3600e3).toISOString();
const count = async q => (await q.count().get()).data().count;

/** Admin: whole centre. Teacher: only their classes. */
exports.dashboardStats = onCall(callOpts, async request => {
    const me = await requireSession(request, ['admin', 'teacher']);
    const classes = me.role === 'admin' ? null : assignedClasses(me.profile).sort((a, b) => a - b);
    const key = classes === null ? 'admin' : `teacher_${createHash('sha256').update(JSON.stringify([me.uid, classes])).digest('hex')}`;
    const cref = db.doc(`stats_cache/${key}`),
          c = await cref.get();
    if (c.exists && Date.now() - Date.parse(c.get('at')) < 5 * 60e3) return c.get('data');
    const stuQ = () => db.collection('users').where('role', '==', 'student');
    let active,
        other;
    if (!classes) {
        [active, other] = await Promise.all([
            count(stuQ().where('student.status', '==', 'active')),
            count(stuQ().where('student.status', 'in', ['paused', 'left']))
        ]);
    } else {
        const r = await Promise.all(
            classes.map(cl => Promise.all([
                count(stuQ().where('student.class_no', '==', cl).where('student.status', '==', 'active')),
                count(
                    stuQ
                        ()
                        .where('student.class_no', '==', cl)
                        .where('student.status', 'in', ['paused', 'left'])
                )
            ]))
        );
        active = r.reduce((t, x) => t + x[0], 0);
        other = r.reduce((t, x) => t + x[1], 0);
    }
    const classNos = classes
        || (await db.collection('classes').where('is_active', '==', true).get()).docs.map(d => d.get('class_no'));
    const [teachers, att, quizzes, fees] = await Promise.all([
        me.role === 'admin' ? count(db.collection('users').where('role', '==', 'teacher')) : null,
        attendanceToday(me, classNos),
        classes
            ? Promise.all(
                classes.map(cl => count(db.collection('quizzes').where('class_no', '==', cl).where('is_active', '==', true)))
            ).then(a => a.reduce((t, x) => t + x, 0))
            : count(db.collection('quizzes').where('is_active', '==', true)),
        me.role === 'admin' ? feeTotals() : null
    ]);
    const types = [
        ['lectures', 'Lecture', 'lectures.html'],
        ['notes', 'Notes', 'notes.html'],
        ['homework', 'Homework', 'homework.html'],
        ['quizzes', 'Quiz', 'quizzes.html']
    ];
    const recent = (await Promise.all(
        types.map(async ([t, kind, href]) => {
            let q = db.collection(t);
            if (classes) {
                if (!classes.length) return [];
                q = q.where('class_no', 'in', classes.slice(0, 30));
            }
            return (await q.orderBy('created_at', 'desc').limit(5).get()).docs.map(d => ({
                id: d.id,
                title: d.get('title'),
                class_no: d.get('class_no'),
                created_at: d.get('created_at'),
                kind,
                href
            }));
        })
    ))
        .flat()
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .slice(0, 8);
    const month = istNow().slice(0, 7);
    const data = {
        active,
        other,
        teachers,
        present: att.present,
        marked: att.total,
        quizzes,
        collected_month: fees ? (fees.collected[month] || 0) : null,
        pending: fees ? Math.max(0, fees.billed - fees.paid) : null,
        recent
    };
    await cref.set({ at: nowIso(), data });
    return data;
});

/** Everything the student dashboard shows, in one call. */
exports.studentDashboard = onCall(hotOpts, async request => {
    const me = await requireSession(request, ['student']);
    const cref = db.doc(`users/${me.uid}/cache/dashboard`),
          c = await cref.get();
    if (c.exists && Date.now() - Date.parse(c.get('at')) < 10 * 60e3) return c.get('data');
    const sess = await currentSession();
    const classNo = me.token.classNo;
    const today = istNow().slice(0, 10),
          ym = today.slice(0, 7);
    const [sheet, lb, att, month, ann] = await Promise.all([
        db.doc(`gradesheets/${sess.id}_${me.uid}`).get(),
        db.doc(`exam_leaderboards/${sess.id}_${classNo}`).get(),
        summaryFor(me.uid, classNo).catch(() => null),
        db.doc(`users/${me.uid}/attendance/${ym}`).get(),
        Promise.all(
            [null, classNo].map(t => db
                .collection('announcements')
                .where('is_active', '==', true)
                .where('target_class', '==', t)
                .orderBy('publish_at', 'desc')
                .limit(3)
                .get())
        )
    ]);
    let marks = null,
        subjects = [],
        top = [];
    if (sheet.exists) {
        const s = sheet.data();
        const decl = (s.exams || []).filter(e => e.declared && e.fm != null);
        const last = decl[decl.length - 1];
        if (last) {
            marks = {
                pct: last.cum_pct,
                rank: last.cum_rank,
                total_om: last.cum_om,
                total_fm: last.cum_fm,
                exam_name: last.name
            };
            subjects = (s.subjects || []).map(sub => {
                const cell = sub.cells.find(x => x.n === last.n);
                return cell ? { name: sub.name, fm: cell.fm, om: cell.om } : null;
            }).filter(Boolean);
        }
    }
    if (lb.exists && lb.get('exams').length) {
        const n = lb.get('exams')[lb.get('exams').length - 1].n;
        top = ((lb.get('boards')[n] || {}).cum || []).slice(0, 6).map(r => ({ name: r.name, pct: r.pct, rank: r.rank, photo_path: r.photo_path || null }));
    }
    const nowIso_ = new Date().toISOString();
    const notices = ann
        .flatMap(s => s.docs.map(d => ({ id: d.id, ...d.data() })))
        .filter(a => a.publish_at <= nowIso_)
        .sort((a, b) => b.publish_at.localeCompare(a.publish_at))
        .slice(0, 3)
        .map(a => ({ title: a.title, headline: a.headline, accent: a.accent, publish_at: a.publish_at }));
    const classSize = await count(
        db
            .collection('users')
            .where('role', '==', 'student')
            .where('student.class_no', '==', classNo)
            .where('student.status', '==', 'active')
    );
    const data = {
        marks,
        subjects,
        top,
        class_size: classSize,
        attendance: att,
        today: month.exists ? (month.get('days') || {})[today] || null : null,
        notices
    };
    await cref.set({ at: nowIso(), data });
    return data;
});

/** Every active classmate of the caller (name, roll, photo) with the latest cumulative rank, for the "Class students" page. */
exports.classStudents = onCall(hotOpts, async request => {
    const me = await requireSession(request, ['student']);
    const classNo = me.token.classNo;
    const sess = await currentSession();
    const [board, students, qboards] = await Promise.all([
        db.doc(`exam_leaderboards/${sess.id}_${classNo}`).get(),
        db
            .collection('users')
            .where('role', '==', 'student')
            .where('student.class_no', '==', classNo)
            .where('student.status', '==', 'active')
            .get(),
        db.collection('quiz_boards').where('class_no', '==', classNo).get()
    ]);
    const ranks = {};
    if (board.exists && board.get('exams').length) {
        const latest = board.get('exams')[board.get('exams').length - 1].n;
        ((board.get('boards')[latest] || {}).cum || []).forEach(row => {
            ranks[row.student_id] = { rank: row.rank, pct: row.pct, om: row.om, fm: row.fm };
        });
    }
    // Latest quiz of this class only (not the cumulative quiz total): each classmate's rank and marks in that one quiz.
    const latestQuiz = qboards.docs.map(d => d.data()).filter(q => q.rows && q.rows.length).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0];
    const quiz = {};
    if (latestQuiz) latestQuiz.rows.forEach(r => { quiz[r.student_id] = { rank: r.rank, score: r.score, total: r.total_marks, title: latestQuiz.title }; });
    return students.docs.map(doc => ({
        id: doc.id,
        name: doc.get('full_name'),
        roll: doc.get('student.roll_number'),
        photo_path: doc.get('photo_path') || null,
        rank: ranks[doc.id] ? ranks[doc.id].rank : null,
        pct: ranks[doc.id] ? ranks[doc.id].pct : null,
        om: ranks[doc.id] ? ranks[doc.id].om : null,
        fm: ranks[doc.id] ? ranks[doc.id].fm : null,
        quiz: quiz[doc.id] || null,
        goal: doc.get('student.goal_message') || null,   // the student's own public "goal & dedication" message (max 300 chars), meant for classmates
        me: doc.id === me.uid
    })).sort((a, b) => ((a.rank ?? 1e6) - (b.rank ?? 1e6)) || String(a.roll).localeCompare(String(b.roll)));
});
