// Quiz-result celebration sound. Generated in the browser with the Web Audio API (no audio file, no external service).
// Called only right after a quiz has been submitted and its result is on screen. Browsers allow sound here because the student has just
// clicked Submit; if a browser still blocks it, nothing happens. The student can mute it from the result card (remembered in this browser).
const KEY = 'bcc-quiz-sound';
export const soundOn = () => { try { return localStorage.getItem(KEY) !== 'off'; } catch (e) { return true; } };
export const setSound = on => { try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch (e) { /* ignore */ } };
export function playCelebration(good = true) {
    if (!soundOn()) return false;
    try {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return false;
        const ctx = new Ctx();
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
        const notes = good ? [523.25, 659.25, 783.99, 1046.5] : [392, 523.25];   // C5 E5 G5 C6 for a good score, a softer two-note chime otherwise
        const t0 = ctx.currentTime + 0.03;
        notes.forEach((f, i) => {
            const o = ctx.createOscillator(), g = ctx.createGain();
            o.type = 'sine';
            o.frequency.value = f;
            const t = t0 + i * 0.11;
            g.gain.setValueAtTime(0.0001, t);
            g.gain.exponentialRampToValueAtTime(0.09, t + 0.02);      // quiet: peak gain 0.09
            g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
            o.connect(g).connect(ctx.destination);
            o.start(t);
            o.stop(t + 0.6);
        });
        setTimeout(() => ctx.close().catch(() => {}), 1500);
        return true;
    } catch (e) {
        return false;
    }
}
