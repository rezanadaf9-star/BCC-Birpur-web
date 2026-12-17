// Node ESM loader hooks for tests: replaces the Firebase web SDK modules that the browser loads from gstatic.com with thin stubs
// that delegate to globalThis.__fb (set by the test). Used ONLY by tests/local/login-e2e.test.js. Nothing here touches the network.
const NAMES = {
    'firebase-app': ['initializeApp', 'getApps', 'deleteApp'],
    'firebase-auth': ['getAuth', 'onAuthStateChanged', 'signInWithEmailAndPassword', 'signInWithCustomToken'],
    'firebase-firestore': ['getFirestore', 'doc', 'getDoc', 'onSnapshot'],
    'firebase-functions': ['getFunctions', 'httpsCallable'],
    'firebase-storage': ['getStorage', 'ref', 'uploadBytes', 'uploadBytesResumable', 'deleteObject'],
    'firebase-app-check': ['initializeAppCheck']
};
const GS = 'https://www.gstatic.com/firebasejs/';
export async function resolve(specifier, context, next) {
    if (specifier.startsWith(GS)) return { url: specifier, shortCircuit: true };
    return next(specifier, context);
}
export async function load(url, context, next) {
    if (!url.startsWith(GS)) return next(url, context);
    const mod = url.split('/').pop().replace('.js', '');
    const lines = (NAMES[mod] || []).map(n => `export const ${n} = (...a) => globalThis.__fb.${n}(...a);`);
    if (mod === 'firebase-app-check') lines.push('export class ReCaptchaV3Provider { constructor(k) { this.k = k; } }');
    return { format: 'module', shortCircuit: true, source: lines.join('\n') };
}
