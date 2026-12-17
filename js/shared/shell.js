import { requireRole, logout, ROOT, HOME } from '../core/auth.js';
import { accounts, currentId, switchTo } from '../core/accounts.js';
import { myFeatures, isSuper15Member } from '../core/permissions.js';
import { unreadCount } from '../core/notifications.js';
import { photo } from '../core/storage.js';
import { attendanceEnabled, ATTENDANCE_PAGES } from '../core/flags.js';
import { $, esc, initials, greet, fmtDate, toast } from './ui.js';

/*
 * Navigation registry, one list per role.
 * center: 'main' = the normal sidebar (flat list, no section labels)
 *         'learn' = pages inside the Learning Center (opened from the floating Learn button)
 *         'connect' = pages inside the Connecting Center (opened from the floating Connect button)
 * feature = class feature key (students). super15 = only for Super 15 members.
 */
const N = (href, icon, label, center, extra = {}) => ({ href, icon, label, center, ...extra });

const STUDENT_NAV = [
    N('dashboard.html', 'fa-house', 'Dashboard', 'main'),
    N('profile.html', 'fa-user', 'Profile', 'main'),
    N('marks.html', 'fa-chart-column', 'Marks', 'main', { feature: 'marks' }),
    N('attendance.html', 'fa-calendar-check', 'Attendance', 'main', { feature: 'attendance' }),
    N('fees.html', 'fa-indian-rupee-sign', 'Fees & Payments', 'main', { feature: 'fees' }),
    N('announcements.html', 'fa-bell', 'Announcements', 'main', { feature: 'announcements' }),
    N('timetable.html', 'fa-clock', 'Class Schedule', 'main', { feature: 'timetable' }),
    N('answer-sheets.html', 'fa-file-pen', 'Answer Sheets', 'main', { feature: 'answer_sheets' }),
    N('alumni.html', 'fa-user-graduate', 'Alumni Network', 'main', { feature: 'alumni' }),
    N('board-results.html', 'fa-square-poll-vertical', 'Board Results', 'main', { feature: 'results' }),
    N('settings.html', 'fa-gear', 'Settings', 'main'),
    N('lectures.html', 'fa-chalkboard-user', 'Lectures', 'learn', { feature: 'lectures' }),
    N('notes.html', 'fa-book-open', 'Notes', 'learn', { feature: 'notes' }),
    N('homework.html', 'fa-file-pen', 'Homework', 'learn', { feature: 'homework' }),
    N('quizzes.html', 'fa-clipboard-question', 'Quizzes', 'learn', { feature: 'quizzes' }),
    N('marks.html?tab=exam', 'fa-trophy', 'Leaderboard', 'learn', { feature: 'marks' }),
    N('leaderboard.html', 'fa-ranking-star', 'Quiz Leaderboard', 'learn', { feature: 'quiz_leaderboard' }),
    N('enotes.html', 'fa-book-open-reader', 'Study Notes', 'learn'),
    N('ai-hub.html', 'fa-brain', 'AI Study Hub', 'learn', { feature: 'ai_study_hub' }),
    N('ptm.html', 'fa-people-roof', 'PTM', 'connect', { feature: 'ptm' }),
    N('ai-tutor.html', 'fa-robot', 'AI Tutor', 'connect', { feature: 'ai_tutor' }),
    N('motivational.html', 'fa-lightbulb', 'Motivational Sessions', 'connect', { feature: 'motivational' }),
    N('super15.html', 'fa-bolt', 'Super 15', 'connect', { super15: true })
    // Group Discussion is switched off for now (only Super 15 members will get a group chat later). The page + backend are untouched:
    // to bring it back, add   N('discussion.html', 'fa-comments', 'Group Discussion', 'connect', { feature: 'group_discussion' })   here.
];

const ADMIN_NAV = [
    N('dashboard.html', 'fa-gauge', 'Dashboard', 'main'),
    N('admission.html', 'fa-user-plus', 'Admission', 'main'),
    N('students.html', 'fa-user-graduate', 'Students', 'main'),
    N('teachers.html', 'fa-chalkboard-user', 'Teachers', 'main'),
    N('classes.html', 'fa-school', 'Classes & Features', 'main'),
    N('attendance.html', 'fa-calendar-check', 'Attendance', 'main'),
    N('holidays.html', 'fa-umbrella-beach', 'Holidays', 'main'),
    N('examinations.html', 'fa-file-signature', 'Examinations', 'main'),
    N('marks.html', 'fa-chart-column', 'Marks', 'main'),
    N('leaderboards.html', 'fa-trophy', 'Leaderboards', 'main'),
    N('timetable.html', 'fa-clock', 'Timetable', 'main'),
    N('answer-sheets.html', 'fa-file-pen', 'Answer Sheets', 'main'),
    N('toppers.html', 'fa-award', 'Board Results', 'main'),
    N('fees.html', 'fa-indian-rupee-sign', 'Fees', 'main'),
    N('announcements.html', 'fa-bullhorn', 'Announcements', 'main'),
    N('alumni.html', 'fa-user-graduate', 'Alumni', 'main'),
    N('print.html', 'fa-print', 'Print Centre', 'main'),
    N('events.html', 'fa-images', 'Website Events', 'main'),
    N('settings.html', 'fa-sliders', 'Portal Settings', 'main'),
    N('lectures.html', 'fa-chalkboard-user', 'Lectures', 'learn'),
    N('notes.html', 'fa-book-open', 'Notes', 'learn'),
    N('homework.html', 'fa-file-pen', 'Homework', 'learn'),
    N('quizzes.html', 'fa-clipboard-question', 'Quizzes', 'learn'),
    N('enotes.html', 'fa-book-open-reader', 'eNotes', 'learn'),
    N('ai-hub.html', 'fa-brain', 'AI Study Hub', 'learn'),
    N('meetings.html', 'fa-video', 'PTM & Meetings', 'connect'),
    // Group Discussion hidden for now; to restore add:  N('discussions.html', 'fa-comments', 'Group Discussion', 'connect'),
    N('super15.html', 'fa-bolt', 'Super 15', 'connect')
];

const TEACHER_ALLOWED = [
    'dashboard.html',
    'students.html',
    'attendance.html',
    'examinations.html',
    'marks.html',
    'leaderboards.html',
    'timetable.html',
    'answer-sheets.html',
    'lectures.html',
    'notes.html',
    'homework.html',
    'quizzes.html',
    'enotes.html',
    'ai-hub.html',
    'discussions.html',
    'meetings.html',
    'super15.html',
    'print.html'
];
const TEACHER_NAV = ADMIN_NAV.filter(item => TEACHER_ALLOWED.includes(item.href));
const NAVS = { student: STUDENT_NAV, admin: ADMIN_NAV, teacher: TEACHER_NAV };

const CENTER_TITLE = { learn: 'LEARNING CENTER', connect: 'CONNECTING CENTER' };

/** Small inline icons for the header, so the menu / theme / bell buttons always show even if the icon font is slow or blocked. */
const SVG = (paths, extra = '') => `<svg class="ico-svg" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${paths}</svg>`;
const ICON = {
    menu: SVG('<path d="M4 6h16M4 12h16M4 18h16"/>'),
    close: SVG('<path d="M6 6l12 12M18 6L6 18"/>'),
    moon: SVG('<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>'),
    sun: SVG(
        '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'
    ),
    bell: SVG('<path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10.3 20a1.9 1.9 0 0 0 3.4 0"/>')
};

export async function mountShell({ role, active, title, subtitle = '' }) {
    const [me, attOn] = await Promise.all([requireRole([role]), attendanceEnabled({ fresh: ATTENDANCE_PAGES.includes(active) })]);
    const student = role === 'student';
    const photoPath = me.student?.photo_path || me.photo_path;
    const [feats, isS15, avatarUrl] = await Promise.all([
        student ? myFeatures({ attendance: attOn }) : null,
        student ? isSuper15Member() : false,
        student ? null : photo(photoPath)
    ]);
    if (ATTENDANCE_PAGES.includes(active) && (!attOn || (role === 'student' && !feats.has('attendance')))) {
        location.replace('dashboard.html');
        await new Promise(() => {});
    }
    const allowed = NAVS[role].filter(item => (!item.feature || !feats || feats.has(item.feature))
        && (!item.super15 || isS15)
        && (attOn || !ATTENDANCE_PAGES.includes(item.href)));
    const current = allowed.find(item => item.href === active);
    const center = current ? current.center : 'main'; // which sidebar this page uses
    const inCenter = name => allowed.filter(item => item.center === name);
    const sidebarItems = inCenter(center);
    const learnItems = inCenter('learn'),
          connectItems = inCenter('connect');
    const first = (me.full_name || '').split(' ')[0];

    const theme = localStorage.getItem('bcc-theme') === 'dark' ? 'dark' : 'light'; // light unless the user switched to dark
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.role = role;
    document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: `${ROOT}css/portal-theme.css` }));
    document.body.innerHTML = `
  <div class="app">
    <div class="nav-scrim" id="navScrim"></div>
    <aside class="sidebar" id="sidebar"><button class="nav-close" id="navClose" aria-label="Close menu">${ICON.close}</button>
      <a class="brand" href="dashboard.html"><img src="${ROOT}bcc-assets/logo.png" alt="BCC logo"><div><b>BRILLIANT<br>COACHING CENTRE</b><small>Established in 2009</small><small>Kairi Birpur, Dist- Kishanganj</small><small class="state">BIHAR</small></div></a>
      <ul class="nav">${center === 'main' ? '' : `<li class="nav-group">${CENTER_TITLE[center]}</li>`}${sidebarItems.map(item => `<li><a href="${item.href}" class="${item.href === active ? 'active' : ''}"><i class="fa-solid ${item.icon}"></i>${esc(item.label)}</a></li>`).join('')}
        ${center === 'learn' && connectItems.length ? `<li class="nav-sep"></li><li><a href="${connectItems[0].href}"><i class="fa-solid fa-user-group"></i>Connect</a></li>` : ''}
        ${center === 'connect' && learnItems.length ? `<li class="nav-sep"></li><li><a href="${learnItems[0].href}"><i class="fa-solid fa-graduation-cap"></i>Learn (Classroom)</a></li>` : ''}
        ${center === 'main' ? '<li><a href="#" id="logoutBtn"><i class="fa-solid fa-right-from-bracket"></i>Logout</a></li>' : '<li class="nav-sep"></li><li><a href="dashboard.html" class="nav-back"><i class="fa-solid fa-arrow-left"></i>Back to Dashboard</a></li>'}</ul>
      <div class="motivation">

        <img src="${ROOT}bcc-assets/trophy.png" alt="">

        <h3>Keep Learning,<br>Keep Growing!</h3>

        <p>
          You are capable of amazing things!
        </p>

      </div>
    </aside>
    <div class="main">
      <header class="topbar">
        <div class="top-left">
          <button class="icon-btn menu-btn" id="menuBtn" aria-label="Open menu" aria-controls="sidebar" aria-expanded="false">${ICON.menu}</button>
          <h1>${role === 'student' && active === 'dashboard.html' ? `${greet()}, ${esc(first)}` : esc(title)}<small>${role === 'student' && active === 'dashboard.html' ? fmtDate() : esc(subtitle)}</small></h1>
        </div>
        <div class="top-actions">
          <button class="icon-btn" id="themeBtn" aria-label="Switch light or dark mode">${theme === 'dark' ? ICON.sun : ICON.moon}</button>
          ${role === 'student' ? `<a class="icon-btn" id="notificationsBtn" href="announcements.html?tab=notifications" aria-label="Notifications">${ICON.bell}</a>` : ''}
          <button class="chip" id="chipBtn" aria-haspopup="menu" aria-label="Accounts and profile">
            ${avatarUrl ? `<img class="avatar" src="${avatarUrl}" alt="">` : `<span class="avatar">${esc(initials(me.full_name))}</span>`}
            <div><b>${esc(me.full_name)}</b><small>${role === 'student' ? esc(me.student?.class_no > 0 ? 'Class ' + me.student.class_no : '') + (me.student?.roll_number ? ' · Roll ' + esc(me.student.roll_number) : '') : role[0].toUpperCase() + role.slice(1)}</small></div></button>
        </div>
      </header>
      <main class="content" id="content"></main>
    </div>
  </div>
  ${center === 'main' && (learnItems.length || connectItems.length) ? `<div class="floating-learning-menu" id="fab">
    ${connectItems.length ? `<a class="floating-circle floating-ai" id="fabConnect" href="${connectItems[0].href}" aria-label="Connect"><i class="fa-solid fa-user-group"></i><span>Connect</span></a>` : ''}
    ${learnItems.length ? `<a class="floating-circle floating-learn" id="fabLearn" href="${learnItems[0].href}" aria-label="Learn"><i class="fa-solid fa-graduation-cap"></i><span>Learn</span></a>` : ''}
  </div>` : ''}`;

    const studentAvatar = student ? photo(photoPath).catch(() => null) : null;
    if (student) {
        const notifications = $('#notificationsBtn');
        // The header bell shows how many notifications + announcements are still unseen. It is redrawn whenever the Announcements or
        // Notifications tab marks its own items as seen (event "bcc:unread-changed"), so the number drops to 0 as soon as both have been viewed.
        const paintBadge = () => unreadCount().then(count => {
            notifications.querySelector('.badge')?.remove();
            if (!count) return;
            const badge = document.createElement('span');
            badge.className = 'badge';
            badge.textContent = count > 99 ? '99+' : String(count);
            notifications.append(badge);
        }).catch(() => {});
        paintBadge();
        window.addEventListener('bcc:unread-changed', paintBadge);

        const avatar = $('#chipBtn .avatar');
        studentAvatar.then(url => {
            if (!url) return;
            const image = document.createElement('img');
            image.className = 'avatar';
            image.alt = '';
            image.src = url;
            avatar.replaceWith(image);
        }).catch(() => {});
    }

    $('#themeBtn').onclick = () => {
        const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
        document.documentElement.dataset.theme = t;
        localStorage.setItem('bcc-theme', t);
        $('#themeBtn').innerHTML = t === 'dark' ? ICON.sun : ICON.moon;
    };
    const menu = document.createElement('div');
    menu.className = 'acct-menu hidden';
    document.body.append(menu);
    const drawMenu = () => {
        const list = accounts(),
              cur = currentId() || me.id;
        menu.innerHTML = `<div class="acct-title">Accounts on this device</div>${list.map(a => `<button class="acct-row" data-id="${a.id}"><span class="avatar">${esc(initials(a.name))}</span><span class="acct-meta"><b>${esc(a.name)}</b><small>${esc(a.role)}${a.classNo != null && a.role === 'student' ? ' · ' + (a.classNo > 0 ? 'Class ' + a.classNo : ({ '-3': 'Nursery', '-2': 'LKG', '-1': 'UKG' })[a.classNo]) : ''}</small></span>${a.id === cur ? '<i class="fa-solid fa-circle-check" style="color:var(--green)"></i>' : ''}</button>`).join('')}
      <hr><a class="acct-link" href="${ROOT}index.html?add=1"><i class="fa-solid fa-plus"></i>Add account</a>${role === 'student' ? '<a class="acct-link" href="profile.html"><i class="fa-regular fa-user"></i>My profile</a><a class="acct-link" href="settings.html#devices"><i class="fa-solid fa-mobile-screen"></i>Active devices</a>' : ''}<button class="acct-link" id="acctOut"><i class="fa-solid fa-right-from-bracket"></i>Log out this account</button>`;
        menu.querySelectorAll('.acct-row').forEach(b => b.onclick = async () => {
            if (b.dataset.id === cur) return menu.classList.add('hidden');
            try {
                const e = await switchTo(b.dataset.id);
                location.replace(HOME[e.role]);
            } catch (err) {
                alert(err.message);
                location.reload();
            }
        });
        menu.querySelector('#acctOut').onclick = logout;
        const r = $('#chipBtn').getBoundingClientRect();
        menu.style.top = (r.bottom + 8) + 'px';
        menu.style.right = Math.max(8, innerWidth - r.right) + 'px';
        menu.classList.remove('hidden');
    };
    const chip = $('#chipBtn');
    let pressTimer,
        long = false;
    chip.onclick = () => {
        if (long) {
            long = false;
            return;
        }
        menu.classList.contains('hidden') ? drawMenu() : menu.classList.add('hidden');
    };
    chip.addEventListener('pointerdown', () => {
        long = false;
        pressTimer = setTimeout(
            () => {
                long = true;
                drawMenu();
                navigator.vibrate?.(15);
            },
            450
        );
    });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => chip.addEventListener(ev, () => clearTimeout(pressTimer)));
    chip.addEventListener('contextmenu', e => e.preventDefault());
    document.addEventListener('click', e => {
        if (!menu.contains(e.target) && !chip.contains(e.target)) menu.classList.add('hidden');
    });
    const notice = sessionStorage.getItem('bcc-notice');
    if (notice) {
        sessionStorage.removeItem('bcc-notice');
        toast(notice);
    }
    const logoutLink = $('#logoutBtn');
    if (logoutLink)
        logoutLink.onclick = event => {
            event.preventDefault();
            logout();
        };
    const narrow = matchMedia('(max-width: 860px)');
    const sidebar = $('#sidebar');
    const menuButton = $('#menuBtn');
    const nav = open => {
        const wasOpen = sidebar.classList.contains('open');
        sidebar.classList.toggle('open', open);
        sidebar.inert = narrow.matches && !open;
        $('#navScrim').classList.toggle('show', open);
        menuButton.setAttribute('aria-expanded', String(open));
        $('.app .main').inert = open;
        document.body.classList.toggle('nav-open', open);
        if ($('#fab')) $('#fab').inert = open;
        if (open) $('#navClose').focus();
        else if (wasOpen && narrow.matches) menuButton.focus();
    };
    nav(false);
    narrow.addEventListener('change', () => nav(false));
    $('#menuBtn').onclick = () => nav(!$('#sidebar').classList.contains('open'));
    $('#navScrim').onclick = $('#navClose').onclick = () => nav(false);
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape') nav(false);
    });
    $
        ('#sidebar')
        .querySelectorAll('.nav a')
        .forEach(a => a.addEventListener('click', () => nav(false)));
    const fab = $('#fab');
    if (fab) {
        // Same behaviour as the original dashboard: desktop = hover lifts Connect out from behind Learn (CSS only).
        // Phones/tablets (<= 768px): first tap on Learn or Connect opens the menu, a second tap follows the link; tapping elsewhere or Esc closes it.
        const small = matchMedia('(max-width: 768px)');
        const firstTapOpens = event => {
            if (small.matches && !fab.classList.contains('mobile-open')) {
                event.preventDefault();
                fab.classList.add('mobile-open');
            }
        };
        $('#fabLearn')?.addEventListener('click', event => { if (connectItems.length) firstTapOpens(event); });
        $('#fabConnect')?.addEventListener('click', firstTapOpens);
        document.addEventListener('click', event => {
            if (small.matches && fab.classList.contains('mobile-open') && !fab.contains(event.target)) fab.classList.remove('mobile-open');
        });
        document.addEventListener('keydown', event => { if (event.key === 'Escape') fab.classList.remove('mobile-open'); });
    }
    if (role === 'student' && feats?.has('results'))
        import('./result-popup.js').then(m => m.maybeShowResultPopup(me)).catch(() => {});
    return { me, content: $('#content'), features: feats, studentAvatar };
}
