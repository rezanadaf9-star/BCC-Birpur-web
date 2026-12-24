import { tracked } from "../shared/feedback.js";
// The one place that talks to the Firebase SDK. Each signed-in account on a device lives in its own named Firebase app
// ("slot"), so several accounts can stay signed in side by side without any token ever being copied into localStorage.
import {
  initializeApp,
  getApps,
  deleteApp,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import {
  getFunctions,
  httpsCallable,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-functions.js";
import { getStorage } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js";
import {
  initializeAppCheck,
  ReCaptchaV3Provider,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app-check.js";
import { CONFIG } from "../config.js";

const checkedApps = new WeakSet();
const SLOT_KEY = "bcc-slot";
export let slot = localStorage.getItem(SLOT_KEY) || "acct-0";
export let app, auth, db, functions, storage;

function open(name) {
  const a =
    getApps().find((x) => x.name === name) ||
    initializeApp(CONFIG.FIREBASE, name);
  if (CONFIG.APP_CHECK_SITE_KEY && !checkedApps.has(a)) {
    try {
      initializeAppCheck(a, {
        provider: new ReCaptchaV3Provider(CONFIG.APP_CHECK_SITE_KEY),
        isTokenAutoRefreshEnabled: true,
      });
      checkedApps.add(a);
    } catch {
      console.warn(
        "[BCC] App Check initialization failed. Check site registration and browser policy.",
      );
    }
  }
  return a;
}
/** Point every export at another account slot. Pages reload after switching, so this mostly runs once per page. */
export function useSlot(name, remember = true) {
  slot = name;
  app = open(name);
  auth = getAuth(app);
  db = getFirestore(app);
  storage = getStorage(app);
  functions = getFunctions(app, CONFIG.FUNCTIONS_REGION);
  if (remember) localStorage.setItem(SLOT_KEY, name);
}
export const newSlotName = () => "acct-" + Date.now().toString(36);
export async function dropSlot(name) {
  const a = getApps().find((x) => x.name === name);
  if (a) await deleteApp(a).catch(() => {});
}
useSlot(slot, false);

/** Resolves with the signed-in user (or null) once Firebase has restored the saved login. */
export const authReady = () =>
  new Promise((res) => {
    const un = onAuthStateChanged(auth, (u) => {
      un();
      res(u);
    });
  });

/** Call a Cloud Function and return a readable error.
 *  `opts.timeout` (ms) bounds one attempt, so a stuck request can never leave a spinner running forever.
 *  The error keeps its machine-readable parts: `code`, `details`, and `noResponse` (true only when the browser got NO answer at all from the
 *  server: offline, blocked, or the connection dropped). Callers use these to tell a network problem from a server problem. */
async function runCall(name, data = {}, opts = {}) {
  try {
    const callable = opts.timeout
      ? httpsCallable(functions, name, { timeout: opts.timeout })
      : httpsCallable(functions, name);
    try {
      return (await callable(data)).data;
    } catch (e) {
      // Some phones or networks cannot reach cloudfunctions.net. Sign-in retries once through this website's own address
      // (Hosting rewrite). Safe to repeat: registerSession is keyed by attemptId.
      if (name !== "registerSession" || e?.message !== "internal" || e.details)
        throw e;
      try {
        const sameSite = getFunctions(app, location.origin);
        return (await httpsCallable(sameSite, name, opts)(data)).data;
      } catch (again) {
        throw again?.details ? again : e;
      }
    }
  } catch (e) {
    // The Functions SDK reports "no answer from the server" (offline, CORS block, dropped connection) as code internal with the lowercase message "internal".
    // A real server-side failure carries the server's own text (uppercase INTERNAL, or our message with a reference id).
    const noResponse =
      !!e &&
      e.code === "functions/internal" &&
      e.message === "internal" &&
      !e.details;
    const bare = !e || !e.message || e.message === "internal";
    if (bare)
      console.error("[BCC] Cloud Function call failed:", name, e && e.code, e);
    const err = new Error(
      !bare
        ? e.message
        : `The server could not finish this request (${name}). Check your connection and try again; if it keeps happening, tell the administrator.`,
    );
    // keep the machine-readable parts so callers (the login) can tell a paused account from a server failure
    err.code = e && e.code;
    err.details = e && e.details;
    err.noResponse = noResponse;
    throw err;
  }
}

const READS = /^(get|read|list|check|fetch|register|resolve)/i;
export const call = tracked(runCall, (name) => !READS.test(name));
