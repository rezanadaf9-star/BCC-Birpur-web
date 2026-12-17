import { mountShell } from '../shared/shell.js';
import { rows as qrows, one, col, query, where, orderBy } from '../core/db.js';
import { fn } from '../shared/api.js';
import { myClasses, classCards, label } from '../shared/classes-ui.js';
import { formModal } from '../shared/forms.js';
import { $, $$, esc, toast, empty, skeleton, modal, fmtIST, istInputToIso, isoToIstInput } from '../shared/ui.js';
import { readSheet } from '../shared/sheet.js';
const role = document.documentElement.dataset.role,
      isAdmin = role === 'admin';
const { me, content } = await mountShell({ role, active: 'quizzes.html', title: 'Quizzes', subtitle: 'Learning Center' });
const P = new URLSearchParams(location.search),
      classNo = P.get('class'),
      quizId = P.get('quiz');
const HEAD = [
    'question',
    'option_a',
    'option_b',
    'option_c',
    'option_d',
    'correct',
    'explanation',
    'question_hi',
    'option_a_hi',
    'option_b_hi',
    'option_c_hi',
    'option_d_hi'
];

if (!classNo)
    content.innerHTML = `<section class="card"><div class="card-head"><h3>Select a class</h3></div>${classCards(await myClasses(me), c => `?class=${c.class_no}`)}</section>`;
else if (!quizId) {
    const subs = await qrows(query(col('subjects'), where('class_no', '==', Number(classNo)), orderBy('name')));
    content.innerHTML = `<section class="card"><div class="card-head"><div><a class="tag" href="quizzes.html">← Classes</a> <h3 style="display:inline;margin-left:8px">${esc(label(classNo))} · Quizzes</h3></div><button class="btn y" id="new"><i class="fa-solid fa-plus"></i>Create quiz</button></div><div id="list">${skeleton(3)}</div></section>`;
    const load = async () => {
        const data = await qrows(query(col('quizzes'), where('class_no', '==', Number(classNo)), orderBy('created_at', 'desc')));
        $('#list').innerHTML = (data || []).length
            ? `<div class="table-wrap"><table class="t"><thead><tr><th>Title</th><th>Type</th><th>Questions</th><th>Time</th><th>Window</th><th>Status</th><th></th></tr></thead><tbody>${data.map(q => `<tr><td>${esc(q.title)} ${q.audience === 'public' ? '<span class="tag y" title="Open to everyone on the public Study Notes page">Public</span>' : ''}</td><td>${esc(q.quiz_type)}</td><td>${q.question_count ?? 0}</td><td>${q.duration_minutes} min</td><td style="font-size:12.5px">${q.start_at ? fmtIST(q.start_at) : 'Anytime'}<br>${q.end_at ? 'to ' + fmtIST(q.end_at) : ''}</td><td><span class="tag ${q.is_active ? 'g' : 'o'}">${q.is_active ? 'Active' : 'Off'}</span></td><td><a class="btn ghost sm" href="?class=${classNo}&quiz=${q.id}">Open</a></td></tr>`).join('')}</tbody></table></div>`
            : empty('fa-list-check', 'No quizzes yet.');
    };
    $('#new').onclick = () => formModal({
        title: 'Create quiz',
        fields: [
            { id: 'title', label: 'Title', placeholder: 'Weekly Science Quiz', required: true },
            {
                id: 'type',
                label: 'Type',
                type: 'select',
                half: true,
                options: ['Weekly', 'Monthly', 'Chapter-wise'].map(x => [x, x])
            },
            {
                id: 'sub',
                label: 'Subject',
                type: 'select',
                half: true,
                options: [['', 'All subjects'], ...(subs || []).map(s => [s.id, s.name])]
            },
            {
                id: 'dur',
                label: 'Duration (minutes)',
                type: 'number',
                min: 1,
                value: 30,
                half: true
            },
            {
                id: 'lang',
                label: 'Language',
                type: 'select',
                half: true,
                options: [['both', 'English + Hindi'], ['en', 'English only'], ['hi', 'Hindi only']]
            },
            { id: 'st', label: 'Starts (IST)', type: 'datetime-local', half: true },
            { id: 'en', label: 'Ends (IST)', type: 'datetime-local', half: true },
            {
                id: 'aud',
                label: 'Who can take this quiz?',
                type: 'select',
                options: [['bcc', 'BCC students (login required, appears in the student portal)'], ['public', 'Public students (open to everyone on the Study Notes page, no login)']],
                hint: 'Public quizzes appear at the top of the public Study Notes page and are not counted in BCC leaderboards.'
            },
            { id: 'act', label: 'Active (visible to students)', type: 'checkbox', value: true }
        ],
        onSubmit: async (v, mm) => {
            const r = await fn('createQuiz', {
                audience: v.aud === 'public' ? 'public' : 'bcc',
                class_no: Number(classNo),
                subject_id: v.sub || null,
                title: v.title,
                quiz_type: v.type,
                duration_minutes: Number(v.dur),
                start_at: istInputToIso(v.st),
                end_at: istInputToIso(v.en),
                language_mode: v.lang,
                is_active: !!v.act
            });
            location.href = `?class=${classNo}&quiz=${r.id}`;
        }
    });
    load();
} else {
    const q = await one('quizzes', quizId);
    content.innerHTML = `<section class="card"><div class="card-head"><div><a class="tag" href="?class=${classNo}">← Quizzes</a> <h3 style="display:inline;margin-left:8px">${esc(q.title)}</h3> <span class="tag ${q.is_active ? 'g' : 'o'}">${q.is_active ? 'Active' : 'Off'}</span> ${q.audience === 'public' ? '<span class="tag y">Public</span>' : ''}</div>
    <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn y sm" id="aq"><i class="fa-solid fa-plus"></i>Add question</button><button class="btn sm" id="imp"><i class="fa-solid fa-file-csv"></i>Import CSV</button><button class="btn ghost sm" id="tpl">Download template</button><button class="btn ghost sm" id="res">Results</button>${isAdmin ? '<button class="btn ghost sm" id="eq">Edit quiz</button>' : ''}<button class="btn ghost sm" id="tg">${q.is_active ? 'Turn off' : 'Turn on'}</button>${isAdmin ? '<button class="btn red sm" id="dq">Delete quiz</button>' : ''}</div></div><div id="qs">${skeleton(4)}</div></section>`;
    const load = async () => {
        const data = await qrows(query(col('quizzes', quizId, 'questions'), orderBy('position')));
        $('#qs').innerHTML = (data || []).length
            ? data.map(
                x => `<div style="padding:12px 0;border-bottom:1px solid var(--line)"><b>${x.position}. ${esc(x.question_text)}</b>${x.question_text_hi ? `<div style="color:var(--muted)">${esc(x.question_text_hi)}</div>` : ''}<div style="font-size:13.5px;margin-top:4px">${['a', 'b', 'c', 'd'].map(k => x['option_' + k] ? `<span class="tag ${x.correct_option === k.toUpperCase() ? 'g' : ''}" style="margin:2px">${k.toUpperCase()}. ${esc(x['option_' + k])}</span>` : '').join('')}</div>${isAdmin ? `<button class="btn ghost sm" data-qe="${x.id}" style="margin-top:6px">Edit</button> <button class="btn red sm" data-x="${x.id}" style="margin-top:6px">Delete</button>` : ''}</div>`
            ).join('')
            : empty('fa-circle-question', 'No questions yet. Add one or import a CSV.');
        $$('[data-qe]').forEach(b => b.onclick = () => qform(data.find(x => x.id === b.dataset.qe)));
        $$('[data-x]').forEach(b => b.onclick = async () => {
            if (!confirm('Delete this question?')) return;
            try {
                await fn('deleteQuestion', { quiz_id: quizId, id: b.dataset.x });
            } catch (e) {
                toast(e.message, 'err');
            }
            load();
        });
    };
    const qform = (x = null) => formModal({
        title: x ? 'Edit question' : 'Add question',
        fields: [
            {
                id: 'qt',
                label: 'Question',
                type: 'textarea',
                value: x?.question_text,
                required: true
            },
            { id: 'oa', label: 'Option A', half: true, value: x?.option_a, required: true },
            { id: 'ob', label: 'Option B', half: true, value: x?.option_b, required: true },
            { id: 'oc', label: 'Option C', half: true, value: x?.option_c },
            { id: 'od', label: 'Option D', half: true, value: x?.option_d },
            {
                id: 'ans',
                label: 'Correct answer',
                type: 'select',
                value: x?.correct_option,
                options: ['A', 'B', 'C', 'D'].map(k => [k, k])
            },
            {
                id: 'ex',
                label: 'Explanation (shown after submit)',
                type: 'textarea',
                value: x?.explanation
            },
            {
                id: 'qh',
                label: 'Question in Hindi (optional)',
                type: 'textarea',
                value: x?.question_text_hi
            },
            { id: 'ah', label: 'Option A Hindi', half: true, value: x?.option_a_hi },
            { id: 'bh', label: 'Option B Hindi', half: true, value: x?.option_b_hi },
            { id: 'ch', label: 'Option C Hindi', half: true, value: x?.option_c_hi },
            { id: 'dh', label: 'Option D Hindi', half: true, value: x?.option_d_hi }
        ],
        onSubmit: async (v, mm) => {
            const key = { A: v.oa, B: v.ob, C: v.oc, D: v.od };
            if (!key[v.ans]) throw new Error('The correct option is empty.');
            await fn('saveQuestion', {
                quiz_id: quizId,
                id: x?.id,
                question_text: v.qt,
                option_a: v.oa,
                option_b: v.ob,
                option_c: v.oc || null,
                option_d: v.od || null,
                correct_option: v.ans,
                explanation: v.ex || null,
                question_text_hi: v.qh || null,
                option_a_hi: v.ah || null,
                option_b_hi: v.bh || null,
                option_c_hi: v.ch || null,
                option_d_hi: v.dh || null
            });
            mm.remove();
            load();
        }
    });
    $('#aq').onclick = () => qform();
    $('#tpl').onclick = () => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(
            new Blob(
                [
                    HEAD.join(',') + '\n"Which gas is used in photosynthesis?",Oxygen,Nitrogen,Carbon dioxide,Hydrogen,C,"Plants take in CO2.",,,,,\n'
                ],
                { type: 'text/csv' }
            )
        );
        a.download = 'bcc-quiz-template.csv';
        a.click();
    };
    $('#imp').onclick = () => formModal({
        title: 'Import questions (CSV or Excel)',
        intro: 'Columns: '
            + HEAD.join(', ')
            + '. "correct" is A, B, C or D. Hindi columns are optional. Empty rows are ignored.',
        fields: [
            {
                id: 'f',
                label: 'File (.csv, .xlsx)',
                type: 'file',
                accept: '.csv,.xlsx,.xls',
                required: true
            }
        ],
        onSubmit: async (v, mm) => {
            const rows = await readSheet(v.f);
            const head = (rows.shift() || []).map(h => h.trim().toLowerCase());
            if (!head.includes('question') || !head.includes('correct'))
                throw new Error('The first row must contain the column names (see the template).');
            const out = [];
            rows.forEach((r, i) => {
                const o = Object.fromEntries(head.map((h, j) => [h, (r[j] || '').trim()]));
                if (!o.question && !o.option_a && !o.option_b && !o.correct) return;
                const ans = o.correct.toUpperCase();
                if (!o.question
                    || !o.option_a
                    || !o.option_b
                    || !['A', 'B', 'C', 'D'].includes(ans)
                    || !o['option_' + ans.toLowerCase()]) throw new Error(`Row ${i + 2} is incomplete or its correct option is empty.`);
                out.push({
                    question_text: o.question,
                    option_a: o.option_a,
                    option_b: o.option_b,
                    option_c: o.option_c || null,
                    option_d: o.option_d || null,
                    correct_option: ans,
                    explanation: o.explanation || null,
                    question_text_hi: o.question_hi || null,
                    option_a_hi: o.option_a_hi || null,
                    option_b_hi: o.option_b_hi || null,
                    option_c_hi: o.option_c_hi || null,
                    option_d_hi: o.option_d_hi || null
                });
            });
            if (!out.length) throw new Error('No questions found.');
            await fn('importQuestions', { quiz_id: quizId, rows: out });
            mm.remove();
            toast(`${out.length} questions imported.`, 'ok');
            load();
        }
    });
    $('#res').onclick = async () => {
        const data = await qrows(query(col('quizzes', quizId, 'attempts'), orderBy('score', 'desc')));
        const md = modal(
            `<h3>Results</h3><div class="table-wrap" style="max-height:60vh;overflow:auto;margin:10px 0">${(data || []).length ? `<table class="t"><thead><tr><th>#</th><th>Student</th><th>Score</th><th>Right</th><th>Wrong</th><th>Submitted</th></tr></thead><tbody>${data.map((a, i) => `<tr><td>${i + 1}</td><td>${esc(a.student_name)}${a.hidden_count ? ` <span class="tag o" title="The page was hidden ${a.hidden_count} time(s)">left page ×${a.hidden_count}</span>` : ''}${a.submission_reason === 'tab-switch' ? ' <span class="tag r">auto-submitted: left tab</span>' : ''}</td><td>${a.score} / ${a.total_marks}</td><td>${a.correct_count ?? ''}</td><td>${a.wrong_count ?? ''}</td><td>${a.submitted_at ? fmtIST(a.submitted_at) : ''}</td></tr>`).join('')}</tbody></table>` : empty('fa-chart-simple', 'Nobody has attempted this quiz yet.')}</div><button class="btn ghost" data-x>Close</button>`
        );
        md.querySelector('[data-x]').onclick = () => md.remove();
    };
    if (isAdmin)
        $('#eq').onclick = async () => {
            const subs = await qrows(query(col('subjects'), where('class_no', '==', Number(classNo)), orderBy('name')));
            formModal({
                title: 'Edit quiz',
                fields: [
                    { id: 'title', label: 'Title', value: q.title, required: true },
                    {
                        id: 'type',
                        label: 'Type',
                        type: 'select',
                        half: true,
                        value: q.quiz_type,
                        options: ['Weekly', 'Monthly', 'Chapter-wise'].map(x => [x, x])
                    },
                    {
                        id: 'aud',
                        label: 'Who can take this quiz?',
                        type: 'select',
                        half: true,
                        value: q.audience === 'public' ? 'public' : 'bcc',
                        options: [['bcc', 'BCC students'], ['public', 'Public students']]
                    },
                    {
                        id: 'sub',
                        label: 'Subject',
                        type: 'select',
                        half: true,
                        value: q.subject_id || '',
                        options: [['', 'All subjects'], ...(subs || []).map(s => [s.id, s.name])]
                    },
                    {
                        id: 'dur',
                        label: 'Duration (minutes)',
                        type: 'number',
                        min: 1,
                        value: q.duration_minutes,
                        half: true
                    },
                    {
                        id: 'lang',
                        label: 'Language',
                        type: 'select',
                        half: true,
                        value: q.language_mode,
                        options: [['both', 'English + Hindi'], ['en', 'English only'], ['hi', 'Hindi only']]
                    },
                    {
                        id: 'st',
                        label: 'Starts (IST)',
                        type: 'datetime-local',
                        half: true,
                        value: isoToIstInput(q.start_at)
                    },
                    {
                        id: 'en',
                        label: 'Ends (IST)',
                        type: 'datetime-local',
                        half: true,
                        value: isoToIstInput(q.end_at)
                    },
                    {
                        id: 'cm',
                        label: 'Marks for a correct answer',
                        type: 'number',
                        min: 0,
                        step: 0.5,
                        half: true,
                        value: q.correct_marks ?? 1
                    },
                    {
                        id: 'wm',
                        label: 'Marks lost for a wrong answer',
                        type: 'number',
                        min: 0,
                        step: 0.25,
                        half: true,
                        value: q.wrong_marks ?? 0,
                        hint: '0 = no negative marking'
                    }
                ],
                onSubmit: async (v, mm) => {
                    await fn('updateQuiz', {
                        id: quizId,
                        audience: v.aud === 'public' ? 'public' : 'bcc',
                        title: v.title,
                        quiz_type: v.type,
                        subject_id: v.sub || null,
                        duration_minutes: Number(v.dur),
                        language_mode: v.lang,
                        start_at: istInputToIso(v.st),
                        end_at: istInputToIso(v.en),
                        correct_marks: Number(v.cm),
                        wrong_marks: Number(v.wm)
                    });
                    location.reload();
                }
            });
        };
    $('#tg').onclick = async () => {
        try {
            await fn('setQuizActive', { id: quizId, is_active: !q.is_active });
            location.reload();
        } catch (e) {
            toast(e.message, 'err');
        }
    };
    if (isAdmin)
        $('#dq').onclick = async () => {
            if (!confirm('Delete this quiz and all its questions and results?')) return;
            try {
                await fn('deleteQuiz', { id: quizId });
                location.href = `?class=${classNo}`;
            } catch (e) {
                toast(e.message, 'err');
            }
        };
    load();
}
