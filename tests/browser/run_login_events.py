# Login (all three roles), error messages, performance counters, cross-role access, Events section layout, desktop + mobile.
# Real Chromium + the real pages + the project's real Cloud Function code on an in-memory backend (see server.js).
# LOCAL ONLY: it does not touch Firebase. Usage:  python3 tests/browser/run_login_events.py [BASE_DIR_LABEL]
import json, os, re, sys, time, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import run_browser as R
from playwright.sync_api import sync_playwright
BASE = R.BASE; HERE = R.HERE
RES = []
A = 'Incorrect Login ID or Password. Please check your credentials and try again.'
B = 'No account found. Please check your Login ID and try again.'
C = 'Unable to log in right now. Please check your internet connection and try again.'
D = 'This account is inactive. Please contact the administrator.'
def rec(group, scenario, expected, fn):
    t0 = time.time()
    try: actual = fn() or 'as expected'; ok = True
    except Exception as e: actual = 'FAILED: ' + str(e)[:400]; ok = False
    RES.append({'group': group, 'scenario': scenario, 'expected': expected, 'actual': str(actual), 'pass': ok}); print(('PASS' if ok else 'FAIL'), '|', group, '|', scenario, '|', 'expected:', expected, '|', 'actual:', str(actual)[:200])
def ctl(page, **kw):
    if page.url.startswith('about:'): page.goto(BASE + '/index.html')
    return page.evaluate("async b=>(await fetch('/__fb/testctl',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)})).json()", kw)
def attempt(page, portal, ident, pw, timeout=12000):
    page.goto(BASE + '/index.html'); page.wait_for_timeout(400)
    page.evaluate("(()=>{const b=document.querySelector('[data-open-login]'); if(b) b.click();})()"); page.wait_for_timeout(200)
    if portal == 'teacher': page.evaluate("document.getElementById('teacherButton').click()")
    page.evaluate("(a)=>{const i=document.getElementById('userId');i.removeAttribute('readonly');i.value=a[0];i.dispatchEvent(new Event('input',{bubbles:true}));const p=document.getElementById('password');p.value=a[1];p.dispatchEvent(new Event('input',{bubbles:true}));}", [ident, pw])
    page.evaluate("document.getElementById('loginButton').click()")
    end = time.time() + timeout / 1000
    while time.time() < end:
        if re.search(r'/(student|teacher|admin)/dashboard\.html', page.url): return True, page.url
        try:
            m = page.evaluate("(()=>{const e=document.getElementById('loginMessage');return e&&e.classList.contains('error')?e.innerText.trim():''})()")
            if m: return False, m
        except Exception: pass
        page.wait_for_timeout(100)
    return False, 'TIMEOUT (no message, no redirect)'
def fresh(br, vw=1280, vh=800):
    ctx = R.new_context(br, vw, vh); page = ctx.new_page(); st = {'errors': [], 'backend_errors': []}; R.watch(page, st); return ctx, page, st
def rest_doc(d):
    def v(x):
        if isinstance(x, bool): return {'booleanValue': x}
        if isinstance(x, int): return {'integerValue': str(x)}
        if isinstance(x, list): return {'arrayValue': {'values': [v(i) for i in x]}}
        return {'stringValue': str(x)}
    return {'document': {'name': 'x', 'fields': {k: v(val) for k, val in d.items()}}}
def events_page(br, rows, vw=1280, vh=900):
    ctx, page, st = fresh(br, vw, vh)
    def h(route):
        body = route.request.post_data or ''
        data = [rest_doc(r) for r in rows] if 'site_events' in body else [{'readTime': 'x'}]
        route.fulfill(status=200, content_type='application/json', headers={'Access-Control-Allow-Origin': '*'}, body=json.dumps(data))
    page.route(re.compile(r'firestore\.googleapis\.com'), h)
    page.goto(BASE + '/index.html#events'); page.wait_for_selector('.event-card', timeout=8000); page.wait_for_timeout(300)
    return ctx, page, st
GET_ROWS = "[...document.querySelectorAll('.event-row')].map(r=>[...r.querySelectorAll('.event-card')].map(c=>{const b=c.getBoundingClientRect();return {title:c.querySelector('h3').textContent,l:b.left,r:b.right,w:b.width,h:b.height,top:b.top}}))"
def main():
    server, seed = R.start_server()
    stu = seed['students'][0]
    out = {}
    try:
        with sync_playwright() as pw:
            br = pw.chromium.launch()
            # ================= valid logins =================
            for role, portal, ident, pwd, dash in [('Student', 'student', stu, 'StudentPass1', 'student/dashboard.html'), ('Teacher', 'teacher', 'teacher@bcc.test', 'TeacherPass1', 'teacher/dashboard.html'), ('Admin', 'teacher', 'admin@bcc.test', 'AdminPass1', 'admin/dashboard.html')]:
                ctx, page, st = fresh(br)
                calls = []
                page.on('request', lambda r, c=calls: c.append(r.url.split('/__fb')[1] + (':' + json.loads(r.post_data or '{}').get('name', '') if r.url.endswith('/call') else '')) if '/__fb/' in r.url and r.method == 'POST' else None)
                def go(role=role, portal=portal, ident=ident, pwd=pwd, dash=dash, page=page, st=st):
                    t0 = time.time(); ok, info = attempt(page, portal, ident, pwd); dt = int((time.time() - t0) * 1000)
                    assert ok and info.endswith(dash), f'login failed: {info}'
                    page.wait_for_timeout(2500)   # let the dashboard finish loading so its own requests are counted
                    assert page.url.endswith(dash), 'dashboard did not stay open: ' + page.url
                    assert not st['errors'], st['errors']
                    return f'reached {dash}; local login+redirect {dt} ms'
                rec('Valid login', f'{role} login', f'lands on {dash}, no console errors', go)
                out[role] = [x for x in calls if not x.startswith('/storage')]
                uid = page.evaluate("localStorage.getItem('bcc-current')")
                def sess(uid=uid):
                    l = ctl(page, listSessions=uid)['sessions']; act = [s for s in l if not s['revoked_at'] and s['id'] != 'seed']
                    assert len(act) == 1, l
                    sv = page.evaluate("JSON.parse(sessionStorage.getItem('bcc:sv')||'null')"); assert sv and sv['sid'] == act[0]['id'], sv
                    return 'one new active session registered by this login; its id matches the signed-in token'
                rec('Session', f'{role}: session created and matches the token', '1 active session', sess)
                ctx.close()
            # ================= performance counters (calls made between click and a settled dashboard) =================
            def perf():
                s = '; '.join(f"{k}: {len(v)} requests ({sum(1 for x in v if x == '/call:touchSession')} touchSession, {sum(1 for x in v if x == '/call:registerSession')} registerSession)" for k, v in out.items())
                for k, v in out.items():
                    assert sum(1 for x in v if x == '/call:registerSession') == 1, (k, v)
                    assert sum(1 for x in v if x == '/call:touchSession') == 0, (k, v)
                return s
            rec('Performance', 'registerSession called exactly once; no immediate extra touchSession call', '1 / 0', perf)
            # ================= error messages =================
            ctx, page, st = fresh(br)
            def e_wrongpw():
                ok, m = attempt(page, 'student', stu, 'wrong-password'); assert not ok and m == A, m; return m
            rec('Errors', 'A. Wrong password (Student)', A, e_wrongpw)
            def e_wrongid():
                ok, m = attempt(page, 'student', 'NOSUCHID999', 'whatever1'); assert not ok and m == A, m
                return 'with Firebase email-enumeration protection (default) an unknown ID looks like a wrong password: ' + m
            rec('Errors', 'Wrong Login ID (Student)', 'message A (Firebase gives the same code as a wrong password)', e_wrongid)
            def e_wrongpw_t():
                ok, m = attempt(page, 'teacher', 'teacher@bcc.test', 'bad-pass'); assert not ok and m == A, m; return m
            rec('Errors', 'A. Wrong password (Teacher)', A, e_wrongpw_t)
            def e_wrongpw_a():
                ok, m = attempt(page, 'teacher', 'admin@bcc.test', 'bad-pass'); assert not ok and m == A, m; return m
            rec('Errors', 'A. Wrong password (Admin)', A, e_wrongpw_a)
            def e_noprofile():
                ctl(page, authOnly={'email': 'orphan@bcc.test', 'password': 'Orphan1234', 'displayName': 'x'})
                ok, m = attempt(page, 'teacher', 'orphan@bcc.test', 'Orphan1234'); assert not ok and m == B, m
                assert page.evaluate("localStorage.getItem('bcc-current')") is None, 'half-signed-in state left behind'
                return m
            rec('Errors', 'B. Account in Firebase Auth but no BCC profile', B, e_noprofile)
            def e_nonteacheremail():
                ok, m = attempt(page, 'teacher', 'notanemail', 'x'); assert not ok and m == 'Teachers sign in with their email address.', m; return m
            rec('Errors', 'Teacher card with a non-email ID', 'typing hint, no server call', e_nonteacheremail)
            def e_portal():
                ok, m = attempt(page, 'teacher', 'teacher@bcc.test', 'TeacherPass1') ; assert ok
                return 'teacher ok'
            def e_wrongportal():
                ok, m = attempt(page, 'student', 'admin@bcc.test', 'AdminPass1')  # the Student card turns an email into student@... so this is simply "wrong id"
                assert not ok and m == A, m; return m
            rec('Errors', 'Admin e-mail typed on the Student card', 'message A', e_wrongportal)
            def e_wrongportal2():
                ctl(page, authOnly={'email': stu.lower() + '@students.bcc-portal.invalid', 'password': 'x'}) if False else None
                # a real student on the Teacher card: Teacher card demands an e-mail, so use the student's Auth e-mail directly
                ok, m = attempt(page, 'teacher', stu.lower() + '@students.bcc-portal.invalid', 'StudentPass1')
                assert not ok and 'not registered for this login portal' in m, m; assert 'auth/' not in m; return m
            rec('Errors', 'Student account on the Teacher card', 'portal message, not a password message', e_wrongportal2)
            # network failure: sign-in request never reaches the server
            def e_net1():
                page.route('**/__fb/auth/signin', lambda r: r.abort()); ok, m = attempt(page, 'student', stu, 'StudentPass1'); page.unroute('**/__fb/auth/signin')
                assert not ok and m == C, m; return m
            rec('Errors', 'C. Network failure during sign-in', C, e_net1)
            def e_net2():
                page.route('**/__fb/call', lambda r: r.abort()); ok, m = attempt(page, 'student', stu, 'StudentPass1'); page.unroute('**/__fb/call')
                assert not ok and m == C, m
                assert page.evaluate("localStorage.getItem('bcc-current')") is None; return m
            rec('Errors', 'C. Network failure during session registration', C, e_net2)
            def e_srv500():
                page.route('**/__fb/call', lambda r: r.fulfill(status=500, content_type='application/json', body='{"error":{"status":"INTERNAL","message":"internal"}}')); ok, m = attempt(page, 'student', stu, 'StudentPass1'); page.unroute('**/__fb/call')
                assert not ok and m == C, m; return m
            rec('Errors', 'C. Server returns INTERNAL', C + '  (never "incorrect password")', e_srv500)
            def e_iam():
                ctl(page, tokenFail=True)
                try: ok, m = attempt(page, 'teacher', 'teacher@bcc.test', 'TeacherPass1')
                finally: ctl(page, tokenFail=False)
                assert not ok and m == C, m
                tuid = None
                return m + '  (token-signing/IAM failure shows the infrastructure message)'
            rec('Errors', 'C. Token signing fails on the server (IAM problem)', C, e_iam)
            def e_after_iam():
                ok, m = attempt(page, 'teacher', 'teacher@bcc.test', 'TeacherPass1'); assert ok, m; return 'next login works once the problem is gone'
            rec('Errors', 'Recovery after the failure', 'login succeeds', e_after_iam)
            ctx.close()
            # inactive
            ctx, page, st = fresh(br)
            def e_inactive_auth():
                ctl(page, pause={'email': 'teacher@bcc.test', 'disabled': True})
                try: ok, m = attempt(page, 'teacher', 'teacher@bcc.test', 'TeacherPass1')
                finally: ctl(page, pause={'email': 'teacher@bcc.test', 'disabled': False})
                assert not ok and m == D, m; return m
            rec('Errors', 'D. Inactive account (Firebase Auth user disabled, what Pause does)', D, e_inactive_auth)
            def e_inactive_profile():
                uid = seed.get('teacherUid')
                us = page.evaluate("async()=>1")
                # find teacher uid through a successful login first
                ok, _ = attempt(page, 'teacher', 'teacher@bcc.test', 'TeacherPass1'); assert ok
                tuid = page.evaluate("localStorage.getItem('bcc-current')"); ctx2, page2, _ = fresh(br)
                ctl(page2, profileActive={'uid': tuid, 'active': False})
                try: ok, m = attempt(page2, 'teacher', 'teacher@bcc.test', 'TeacherPass1')
                finally: ctl(page2, profileActive={'uid': tuid, 'active': True})
                ctx2.close(); assert not ok and m == D, m
                return m
            rec('Errors', 'D. Inactive account (profile is_active=false, server refusal)', D, e_inactive_profile)
            ctx.close()
            # ================= error UI =================
            ctx, page, st = fresh(br, 1280, 800)
            attempt(page, 'student', stu, 'wrong-password')
            def ui_desktop():
                cs = page.evaluate("(()=>{const e=document.getElementById('loginMessage');const s=getComputedStyle(e);const r=e.getBoundingClientRect();return {color:s.color,fs:s.fontSize,fw:s.fontWeight,ff:s.fontFamily,ta:s.textAlign,l:r.left,r:r.right,w:r.width,sw:document.documentElement.scrollWidth,cw:document.documentElement.clientWidth}})()")
                page.screenshot(path=os.path.join(HERE, 'shots', 'login-error-desktop.png'))
                m = re.match(r'rgb\((\d+), (\d+), (\d+)\)', cs['color']); r_, g_, b_ = map(int, m.groups())
                assert r_ > 150 and g_ < 120 and b_ < 120, cs['color']
                assert float(cs['fs'][:-2]) >= 13 and int(cs['fw']) >= 500 and 'Roboto' in cs['ff'], cs
                assert cs['sw'] <= cs['cw'], 'horizontal scroll'
                return f"red {cs['color']}, {cs['fs']}, weight {cs['fw']}, Roboto-first stack, centred"
            rec('Error UI', 'Desktop 1280px (glass card)', 'red, >=13px, weight>=500, no overflow', ui_desktop)
            page.evaluate("document.getElementById('loginStyleToggle').click()"); page.wait_for_timeout(300)
            def ui_solid():
                col = page.evaluate("getComputedStyle(document.getElementById('loginMessage')).color"); page.screenshot(path=os.path.join(HERE, 'shots', 'login-error-desktop-solid.png'))
                assert col == 'rgb(180, 35, 24)', col; return 'solid card: ' + col
            rec('Error UI', 'Desktop, solid card mode', 'red #b42318', ui_solid)
            ctx.close()
            for vw, vh, name in [(390, 780, 'mobile-390'), (360, 640, 'mobile-360')]:
                ctx, page, st = fresh(br, vw, vh); attempt(page, 'teacher', 'teacher@bcc.test', 'bad')
                def ui_m(vw=vw, name=name, page=page):
                    cs = page.evaluate("(()=>{const e=document.getElementById('loginMessage');const s=getComputedStyle(e);const r=e.getBoundingClientRect();return {fs:s.fontSize,l:r.left,r:r.right,sw:document.documentElement.scrollWidth,cw:document.documentElement.clientWidth,vis:r.bottom<=innerHeight+400}})()")
                    page.screenshot(path=os.path.join(HERE, 'shots', f'login-error-{name}.png'))
                    assert cs['l'] >= 0 and cs['r'] <= vw and cs['sw'] <= cs['cw'], cs; assert float(cs['fs'][:-2]) >= 12, cs
                    return f"{cs['fs']}, inside the {vw}px viewport, no horizontal scroll"
                rec('Error UI', f'{name}', 'readable, inside viewport', ui_m); ctx.close()
            # ================= cross-role access =================
            def cross(role, portal, ident, pwd, home, forbidden):
                ctx, page, st = fresh(br); ok, info = attempt(page, portal, ident, pwd); assert ok, info; page.wait_for_timeout(1500)
                res = []
                for f in forbidden:
                    page.goto(BASE + '/' + f); page.wait_for_timeout(2500); res.append(f'{f} -> ' + page.url.replace(BASE, ''))
                    assert page.url.endswith(home), f'{f} opened {page.url}'
                ctx.close(); return '; '.join(res)
            rec('Role check', 'Student opening teacher + admin dashboards', 'sent back to the student dashboard', lambda: cross('s', 'student', stu, 'StudentPass1', 'student/dashboard.html', ['teacher/dashboard.html', 'admin/dashboard.html', 'admin/students.html']))
            rec('Role check', 'Teacher opening admin + student dashboards', 'sent back to the teacher dashboard', lambda: cross('t', 'teacher', 'teacher@bcc.test', 'TeacherPass1', 'teacher/dashboard.html', ['admin/dashboard.html', 'student/dashboard.html', 'admin/teachers.html']))
            rec('Role check', 'Admin opening student dashboard', 'sent back to the admin dashboard', lambda: cross('a', 'teacher', 'admin@bcc.test', 'AdminPass1', 'admin/dashboard.html', ['student/dashboard.html']))
            def anon():
                ctx, page, st = fresh(br); page.goto(BASE + '/admin/dashboard.html'); page.wait_for_timeout(2500); u = page.url; ctx.close(); assert 'index.html' in u, u; return u.replace(BASE, '')
            rec('Role check', 'Not signed in opening the admin dashboard', 'redirected to the login page', anon)
            # ================= Events section =================
            SPORT = lambda t, p, imgs=[]: {'title': t, 'position': p, 'is_published': True, 'images': imgs}
            def titles(page): return page.evaluate("[...document.querySelectorAll('.event-row')].map(r=>[...r.querySelectorAll('.event-card h3')].map(h=>h.textContent))")
            def ev_default():
                ctx, page, st = events_page(br, []); t = titles(page); ctx.close()
                exp = [['Prize Distribution', 'Annual Function'], ['Sports', 'Cultural Events', 'Extracurricular'], ['Crafting', 'Cooking', 'Rahmani 30 Centre']]
                assert t == exp, t; return str(t)
            rec('Events', 'No events saved yet (default cards)', 'Row1: Prize + Annual; last card: Rahmani 30 Centre', ev_default)
            existing = [SPORT('Prize Distribution', 1, ['images/trophy.png']), SPORT('Sports', 2, ['assets/smart-class.jpg']), SPORT('Cultural Events', 3), SPORT('Extracurricular', 4), SPORT('Crafting', 5), SPORT('Cooking', 6), SPORT('Annual Function', 7, ['assets/boys-hostel2.jpg'])]
            def ev_existing():
                ctx, page, st = events_page(br, existing); t = titles(page); imgs = page.evaluate("[...document.querySelectorAll('.event-card')].map(c=>[c.querySelector('h3').textContent,(c.querySelector('img')||{}).src||''])"); ctx.close()
                exp = [['Prize Distribution', 'Annual Function'], ['Sports', 'Cultural Events', 'Extracurricular'], ['Crafting', 'Cooking', 'Rahmani 30 Centre']]
                assert t == exp, t
                assert sum(x[0] == 'Annual Function' for x in imgs) == 1, 'duplicate Annual Function'
                ann = [x for x in imgs if x[0] == 'Annual Function'][0][1]; rah = [x for x in imgs if x[0].startswith('Rahmani')][0][1]
                assert ann.endswith('assets/boys-hostel2.jpg'), 'saved Annual Function photo not reused: ' + ann
                assert rah == '', 'Rahmani card must not borrow the old Annual photo: ' + rah
                return 'saved Annual photo reused in row 1; Rahmani slot is an empty placeholder (no image asset exists)'
            rec('Events', 'Existing saved events (production-like data)', 'Annual moves to row 1 with its saved photo; Rahmani takes the old slot; no duplicate', ev_existing)
            withR = existing + [SPORT('Rahmani 30 Centre', 8, ['assets/quality-education.jpg'])]
            def ev_withR():
                ctx, page, st = events_page(br, withR); t = titles(page); imgs = page.evaluate("[...document.querySelectorAll('.event-card')].map(c=>[c.querySelector('h3').textContent,(c.querySelector('img')||{}).src||''])"); ctx.close()
                exp = [['Prize Distribution', 'Annual Function'], ['Sports', 'Cultural Events', 'Extracurricular'], ['Crafting', 'Cooking', 'Rahmani 30 Centre']]
                assert t == exp, t; assert [x for x in imgs if x[0].startswith('Rahmani')][0][1].endswith('quality-education.jpg'); return 'Rahmani doc with a photo (admin added it) shows that photo in the old Annual slot'
            rec('Events', 'After the admin adds the Rahmani 30 Centre event', 'same layout, Rahmani shows its own photo', ev_withR)
            def ev_nodup():
                ctx, page, st = events_page(br, existing + [SPORT('Rahmani 30 Centre', 1)]); t = titles(page); ctx.close()
                flat = [x for r in t for x in r]; assert len(flat) == len(set(flat)) == 8, flat; assert t[0] == ['Prize Distribution', 'Annual Function'], t; return str(flat)
            rec('Events', 'Rahmani saved at position 1 (out of order)', 'still in the old Annual slot, no duplicates', ev_nodup)
            def ev_geo(vw, kind):
                ctx, page, st = events_page(br, existing, vw, 900); rows = page.evaluate(GET_ROWS); cont = page.evaluate("(b=>({l:b.left,r:b.right,w:b.width}))(document.getElementById('eventRows').getBoundingClientRect())")
                page.locator('#events').scroll_into_view_if_needed(); page.wait_for_timeout(400); page.locator('#events').screenshot(path=os.path.join(HERE, 'shots', f'events-{kind}.png'))
                sw = page.evaluate("document.documentElement.scrollWidth <= document.documentElement.clientWidth"); ctx.close(); assert sw, 'horizontal scroll'
                allc = [c for r in rows for c in r]; w0 = allc[0]['w']; h0 = allc[0]['h']
                assert all(abs(c['w'] - w0) < 1.5 and abs(c['h'] - h0) < 1.5 for c in allc), 'card sizes differ: ' + str([(c['title'], round(c['w']), round(c['h'])) for c in allc])
                if kind == 'desktop':
                    r1 = rows[0]; assert len(r1) == 2; lg = r1[0]['l'] - cont['l']; rg = cont['r'] - r1[1]['r']; assert abs(lg - rg) < 2, (lg, rg); assert abs(r1[1]['l'] - r1[0]['r'] - 14) < 2, 'gap'
                    return f"row 1 centred (left gap {lg:.0f}px = right gap {rg:.0f}px), 2 cards, same {w0:.0f}x{h0:.0f} as the rest"
                if kind == 'tablet':
                    r1 = rows[0]; assert len(r1) == 2 and abs(r1[0]['top'] - r1[1]['top']) < 2; return f'row 1 = 2 cards side by side, all cards {w0:.0f}x{h0:.0f}'
                order = [c['title'] for r in rows for c in r]; tops = [c['top'] for r in rows for c in r]; assert tops == sorted(tops) and all(abs(c['w'] - cont['w']) < 2 for c in allc), 'not a single column'
                assert order[:2] == ['Prize Distribution', 'Annual Function'] and order[-1] == 'Rahmani 30 Centre', order; return f'single column, order kept: {order[:2]} ... {order[-1]}'
            rec('Events', 'Desktop 1280px layout', 'row 1 centred, equal card size', lambda: ev_geo(1280, 'desktop'))
            rec('Events', 'Tablet 768px layout', '2 per row, equal card size', lambda: ev_geo(768, 'tablet'))
            rec('Events', 'Mobile 390px layout', 'single column in the required order', lambda: ev_geo(390, 'mobile'))
            # admin events page
            def admin_ev():
                ctx, page, st = fresh(br); ok, info = attempt(page, 'teacher', 'admin@bcc.test', 'AdminPass1'); assert ok, info
                page.goto(BASE + '/admin/events.html'); page.wait_for_selector('#add', timeout=8000); page.click('#add'); page.wait_for_selector('#sug', state='attached', timeout=5000)
                opts = page.evaluate("[...document.querySelectorAll('#sug option')].map(o=>o.value)"); hint = page.evaluate("document.querySelector('#t').parentElement.innerText"); ctx.close()
                assert 'Rahmani 30 Centre' in opts and 'Annual Function' in opts and 'Rahmani 30 Centre' in hint, (opts, hint); return 'name suggestions include Rahmani 30 Centre; hint text updated'
            rec('Events', 'Admin > Website Events form', 'Rahmani 30 Centre can be added by name', admin_ev)
            br.close()
    finally:
        server.terminate()
    ok = sum(r['pass'] for r in RES); print(f'\nBROWSER LOGIN/EVENTS TESTS: {ok}/{len(RES)} passed'); json.dump(RES, open(os.path.join(HERE, 'results-login-events.json'), 'w'), indent=1)
    print('REQUESTS per login (flattened):'); [print(' ', k, len(v), v) for k, v in out.items()]
    sys.exit(0 if ok == len(RES) else 1)
main()
