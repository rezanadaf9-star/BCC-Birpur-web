// Guest page (index.html) glue. This file only
//  1) connects the login card to Firebase,  2) loads toppers + hero images + events from the database,
//  3) sends an already-signed-in user to their dashboard. Public content uses the plain Firestore REST API (no SDK, no CDN),
//  so the guest page never depends on a script host. The security rules only allow published public documents to be read.
import { CONFIG } from '../config.js';
const FB = CONFIG.FIREBASE;
const DOCS = `https://firestore.googleapis.com/v1/projects/${FB.projectId}/databases/(default)/documents`;
const dec = v => {
    if (v == null) return null;
    const [k, x] = Object.entries(v)[0];
    if (k === 'nullValue') return null;
    if (k === 'integerValue') return Number(x);
    if (k === 'doubleValue') return x;
    if (k === 'arrayValue') return (x.values || []).map(dec);
    if (k === 'mapValue')
        return Object.fromEntries(Object.entries(x.fields || {}).map(([a, b]) => [a, dec(b)]));
    return x;
};
const plain = d => Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, dec(v)]));
const pub = p => !p
    ? ''
    : /^(https?:|assets\/|images\/)/.test(p)
        ? p
        : `https://firebasestorage.googleapis.com/v0/b/${FB.storageBucket}/o/${encodeURIComponent('site-public/' + p)}?alt=media`;
/** Run a structured query: only published rows, as the rules require. */
const run = async (collectionId, filters, order, limit) => {
    const sq = {
        from: [{ collectionId }],
        where: filters.length > 1 ? { compositeFilter: { op: 'AND', filters } } : filters[0],
        limit
    };
    if (order) sq.orderBy = order.map(([f, d]) => ({ field: { fieldPath: f }, direction: d }));
    const r = await fetch(`${DOCS}:runQuery`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ structuredQuery: sq })
    });
    if (!r.ok) throw new Error(r.status);
    return (await r.json()).filter(x => x.document).map(x => plain(x.document));
};
const eq = (f, v) => ({
    fieldFilter: {
        field: { fieldPath: f },
        op: 'EQUAL',
        value: typeof v === 'boolean' ? { booleanValue: v } : { stringValue: v }
    }
});
const get = async path => {
    const r = await fetch(`${DOCS}/${path}`);
    if (!r.ok) throw new Error(r.status);
    return (await r.json()).documents?.map(plain) || [];
};

// ---- 1. login. The sign-in code (Firebase Auth, Firestore, Functions) is loaded in the background as soon as the visitor
// shows interest in logging in (opens the login card), so nothing has to be downloaded after the Login button is pressed.
const MSG_LOAD = 'The sign-in files could not be loaded. Please refresh the page and try again.';
const MSG_OFFLINE = 'No Sufficient Internet, Try Again....';
let authModule = null;
const loadAuth = () => (authModule ||= import('../core/auth.js').catch(e => {
    authModule = null; // allow a retry on the next click
    throw e;
}));
const warmLogin = () => {
    loadAuth().catch(() => {});
};
// Only people who show interest in logging in pay for the download (pointerdown works for mouse and touch, and fires before the click).
const warmOn = (type, sel) => {
    const h = e => {
        if (!(e.target.closest && e.target.closest(sel))) return; // other clicks do not use up the listener
        document.removeEventListener(type, h, true);
        warmLogin();
    };
    document.addEventListener(type, h, { capture: true, passive: true });
};
warmOn('pointerdown', '[data-open-login="true"]');
// Also load the sign-in code once the landing page has finished and the browser is idle, so the first tap on Continue never waits for a download.
window.addEventListener('load', () => (window.requestIdleCallback || (f => setTimeout(f, 1500)))(warmLogin, { timeout: 4000 }), { once: true });
warmOn('focusin', '#loginForm');

window.bccDoLogin = async (portal, id, password) => {
    let auth;
    try {
        auth = await loadAuth();
    } catch {
        // Only a browser that is really offline gets the Internet message; otherwise the sign-in files (a script host or a stale cache) failed to load.
        throw new Error(navigator.onLine === false ? MSG_OFFLINE : MSG_LOAD);
    }
    let me;
    try {
        me = await auth.login(portal, id, password);
    } catch (e) {
        // login() already throws friendly, accurately classified text; this is only a last guard so a raw error can never reach the screen
        throw e && e.name === 'LoginError' ? e : new Error('Sign-in failed. Please try again.');
    }
    location.replace(auth.HOME[me.role] || auth.ROOT + 'index.html');
};
if (location.hash === '#session-ended')
    setTimeout(() => alert('You were signed out because your account was used on another device.'), 300);

// ---- 2a. toppers: rank = marks (highest first); ties broken by newer batch
async function toppers() {
    try {
        const response = await fetch('/api/public-results');
        if (!response.ok) throw new Error('Results unavailable');
        const rows = await response.json();
        clearTimeout(window.bccToppersTimer);
        const shape = items => items.map(item => ({ ...item, photo_path: pub(item.photo_path) }));
        window.renderToppers('matricToppers', shape(rows.matric));
        window.renderToppers('interToppers', shape(rows.intermediate));
    } catch {
        clearTimeout(window.bccToppersTimer);
        window.bccToppersFallback?.();
    } // the lists are empty if the database cannot be reached
}
// ---- 2b. hero images: slots 1-4 replace the matching slide; missing slots keep the default image
async function hero() {
    try {
        const rows = (await get('site_hero')).filter(r => r.is_active !== false).sort((a, b) => a.slot - b.slot);
        const images = document.querySelectorAll('.hero-slide img');
        rows.forEach(r => {
            const img = images[r.slot - 1];
            const url = pub(r.image_path);
            if (!img || !url) return;
            // Keep responsive delivery when a published slot points to its bundled photo.
            if (url === `assets/hero/hero-${r.slot}.png`) return;
            img.removeAttribute('srcset');
            img.removeAttribute('sizes');
            img.src = url;
        });
    } catch {
        /* keep default images */
    }
}
// ---- events: cards with swipeable photo albums (added by the admin in Website Events). First row: Prize Distribution + Annual Function (centred), then rows of 3 (Sports, Cultural, Extracurricular / Crafting, Cooking, Rahmani 30 Centre).
const DEFAULT_EVENTS = [
    ['Prize Distribution', 'fa-trophy'],
    ['Sports', 'fa-futbol'],
    ['Cultural Events', 'fa-masks-theater'],
    ['Extracurricular', 'fa-puzzle-piece'],
    ['Crafting', 'fa-scissors'],
    ['Cooking', 'fa-utensils'],
    ['Annual Function', 'fa-award'],
    ['Rahmani 30 Centre', 'fa-school']
];
const esc = x => String(x ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function eventCard(ev) {
    const imgs = (ev.images || []).filter(Boolean);
    const slides = imgs.length
        ? imgs.map(
            (p, i) => `<div class="event-slide"><img src="${esc(pub(p))}" alt="${esc(ev.title)} photo ${i + 1}" ${i ? 'loading="lazy"' : ''} draggable="false"></div>`
        ).join('')
        : `<div class="event-slide placeholder"><i class="fa-solid ${esc(ev.icon || 'fa-images')}" aria-hidden="true"></i></div>`;
    const sub = esc(ev.description || (imgs.length ? '' : 'Photos coming soon'));
    return `<article class="event-card${imgs.length ? '' : ' no-photo'}" aria-label="${esc(ev.title)}">
    <div class="event-slider" tabindex="0"><div class="event-track">${slides}</div></div>
    ${imgs.length > 1 ? `<div class="ev-dots">${imgs.map((_, i) => `<i class="${i ? '' : 'on'}"></i>`).join('')}</div>
    <button class="ev-nav prev" type="button" aria-label="Previous photo" disabled><i class="fa-solid fa-chevron-left"></i></button>
    <button class="ev-nav next" type="button" aria-label="Next photo"><i class="fa-solid fa-chevron-right"></i></button>` : ''}
    <div class="event-cap"><div><h3>${esc(ev.title)}</h3>${sub ? `<small>${sub}</small>` : ''}</div>${imgs.length > 1 ? `<span class="event-count">1 / ${imgs.length}</span>` : ''}</div>
  </article>`;
}
function wireSlider(card) {
    const slider = card.querySelector('.event-slider');
    const track = slider.querySelector('.event-track');
    const dots = [...card.querySelectorAll('.ev-dots i')];
    const total = track.childElementCount;
    if (total < 2) return;

    const previous = card.querySelector('.ev-nav.prev');
    const next = card.querySelector('.ev-nav.next');
    const count = card.querySelector('.event-count');
    let active = 0;
    const move = (offset = 0) => {
        track.style.transform = `translateX(calc(${-active * 100}% + ${offset}px))`;
    };
    const go = index => {
        active = Math.max(0, Math.min(total - 1, index));
        move();
        dots.forEach((dot, i) => dot.classList.toggle('on', i === active));
        previous.disabled = active === 0;
        next.disabled = active === total - 1;
        count.textContent = `${active + 1} / ${total}`;
    };
    previous.addEventListener('click', () => go(active - 1));
    next.addEventListener('click', () => go(active + 1));
    slider.addEventListener('keydown', event => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        go(active + (event.key === 'ArrowRight' ? 1 : -1));
    });

    // Keep vertical touch gestures native. There is no nested scroll container to consume them.
    let drag = null;
    slider.addEventListener('pointerdown', event => {
        if (!event.isPrimary || event.button !== 0) return;
        drag = { id: event.pointerId, x: event.clientX, y: event.clientY, offset: 0 };
    });
    slider.addEventListener('pointermove', event => {
        if (!drag || event.pointerId !== drag.id) return;
        const dx = event.clientX - drag.x;
        const dy = event.clientY - drag.y;
        if (!drag.horizontal) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return;
            if (Math.abs(dy) >= Math.abs(dx)) { drag = null; return; }
            drag.horizontal = true;
            slider.classList.add('grabbing');
            slider.setPointerCapture(event.pointerId);
        }
        drag.offset = dx;
        const atEdge = (active === 0 && dx > 0) || (active === total - 1 && dx < 0);
        move(atEdge ? dx * .2 : dx);
    });
    const end = event => {
        if (!drag || event.pointerId !== drag.id) return;
        const { horizontal, offset } = drag;
        drag = null;
        if (!horizontal) return;
        slider.classList.remove('grabbing');
        go(event.type === 'pointerup' && Math.abs(offset) >= 35 ? active + (offset < 0 ? 1 : -1) : active);
    };
    slider.addEventListener('pointerup', end);
    slider.addEventListener('pointercancel', end);
    slider.addEventListener('lostpointercapture', event => {
        if (event.target === slider) end(event);
    });
}

async function events() {
    const host = document.getElementById('eventRows');
    if (!host) return;
    let rows = [];
    try {
        rows = await run('site_events', [eq('is_published', true)], null, 60);
    } catch {
        /* shows the placeholder cards below */
    }
    rows.sort((a, b) => (a.position ?? 999) - (b.position ?? 999));
    // First row: Prize Distribution, then Annual Function, both centred.
    // The old Annual Function slot (last card of the grid) now shows "Rahmani 30 Centre".
    // Existing photos stay where the admin put them: the saved "Annual Function" event keeps its own photos in the first row;
    // "Rahmani 30 Centre" shows its own photos once the admin adds that event (Admin > Website Events); until then it is an empty, ready slot.
    const isPrize = ev => /prize/i.test(ev.title || '');
    const isAnnual = ev => /annual/i.test(ev.title || '');
    const isRahmani = ev => /rahmani/i.test(ev.title || '');
    const prize = rows.find(isPrize) || { title: 'Prize Distribution', icon: 'fa-trophy', images: [] };
    const pool = rows.length ? rows.filter(ev => ev !== prize) : DEFAULT_EVENTS.slice(1).map(([title, icon]) => ({ title, icon, images: [] }));
    const annual = pool.find(isAnnual) || { title: 'Annual Function', icon: 'fa-award', images: [] };
    const rahmani = pool.find(isRahmani) || { title: 'Rahmani 30 Centre', icon: 'fa-school', images: [] };
    const annualAt = pool.indexOf(annual); // where the old Annual Function card sat (-1 if it was never added)
    const rest = pool.filter(ev => ev !== annual && ev !== rahmani);
    const slot = annualAt < 0 ? rest.length : pool.slice(0, annualAt).filter(ev => ev !== rahmani).length;
    rest.splice(slot, 0, rahmani);
    const chunks = [[prize, annual]];
    for (let i = 0; i < rest.length; i += 3) chunks.push(rest.slice(i, i + 3));
    host.innerHTML = chunks
        .filter(c => c.length)
        .map(c => `<div class="event-row">${c.map(eventCard).join('')}</div>`)
        .join('');
    host.querySelectorAll('.event-card').forEach(wireSlider);
}
toppers();
hero();
events();

// ---- 3. already signed in? go straight to the dashboard (same behaviour as the original page)
if (!location.search.includes('add=1') && localStorage.getItem('bcc-current')) {
    import('../core/auth.js').then(async a => {
        const me = await a.getMe();
        if (me && me.is_active !== false) location.replace(a.HOME[me.role]);
    }).catch(() => {});
}
