import { fn } from './api.js';
import { modal, esc } from './ui.js';
import { soundOn } from './celebrate.js';

/** Plays both celebration clips from the same instant, once per popup. If the browser blocks autoplay, the first tap or key starts them. */
function celebrateOnce(popup) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx || !soundOn() || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const ctx = new Ctx();
    const clips = Promise.all(['popper.wav', 'celebration.wav'].map(name =>
        fetch(new URL(`../../bcc-assets/sounds/${name}`, import.meta.url))
            .then(r => r.arrayBuffer()).then(data => ctx.decodeAudioData(data))));
    const events = ['pointerup', 'keyup'];
    let played = false;
    const stopWaiting = () => events.forEach(n => document.removeEventListener(n, onGesture, true));
    const play = buffers => {
        if (played || ctx.state !== 'running') return;
        played = true;
        stopWaiting();
        const at = ctx.currentTime + 0.05;
        buffers.forEach(buffer => {
            const source = ctx.createBufferSource();
            source.buffer = buffer;
            source.connect(ctx.destination);
            source.start(at);
        });
    };
    function onGesture(e) {
        if (!popup.isConnected && !e.target.closest?.('#ml')) return stopWaiting();
        if (e.target.closest?.('#vr')) return;   // leaving the page
        ctx.resume().then(() => clips).then(play).catch(() => {});
    }
    events.forEach(n => document.addEventListener(n, onGesture, true));
    clips.then(play).catch(stopWaiting);
}

/** One celebration per declared exam per student (stored in result_popup_acks). */
export async function maybeShowResultPopup(me) {
    let data;
    try {
        data = (await fn('pendingResultPopup', {})).exam;
    } catch {
        return;
    }
    if (!data || !data.id) return;
    const ack = () => fn('ackResultPopup', { exam_id: data.id }).catch(() => {});
    const m = modal(
        `<div style="text-align:center"><div style="font-size:54px">🎉</div><h2 style="margin:8px 0">Your result is out!</h2><p style="color:var(--muted);margin-bottom:16px">${esc(data.exam_name)}</p>
    <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap"><a class="btn y" href="marks.html" id="vr">View My Result</a><button class="btn ghost" id="ml">Maybe Later</button></div></div>`
    );
    celebrateOnce(m);
    m.querySelector('#vr').onclick = () => ack();
    m.querySelector('#ml').onclick = async () => {
        await ack();
        m.remove();
    };
}
