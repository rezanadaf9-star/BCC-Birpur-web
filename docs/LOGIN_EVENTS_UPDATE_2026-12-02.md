# BCC update: login fix, login speed, login error messages, Events section (2026-12-02)

Nothing was deployed, pushed or changed in Firebase. Everything below was tested locally only (see section 7).

## 1. Files changed
| File | Status | Why |
|---|---|---|
| `functions/lib/sessions.js` | modified | `registerSession`: (a) the sign-in token is now created BEFORE any session is written, so a signing failure can no longer sign the person out of their other devices or leave an orphan session; (b) errors carry a machine-readable `details.reason` (`inactive`, `wrong_portal`, `no_profile`, `token_signing`); (c) the real signing error goes to Cloud Logging only; (d) old-session housekeeping runs in parallel with the session write. Authentication, role and session rules are unchanged. |
| `js/core/login-errors.js` | NEW | Pure function that turns any sign-in failure into one friendly message. No imports, testable in Node. |
| `js/core/auth.js` | modified | `login()` uses the mapping; throws friendly errors only; records that the session was just verified. |
| `js/core/firebase-client.js` | modified | `call()` now keeps `code` and `details` on the error it throws (message unchanged for all other callers). |
| `js/core/accounts.js` | modified | `sessionIsActive()` skips re-reading the session document for 30 s after login, same slot + same session id only (the live session watcher still runs). |
| `js/pages/guest-content.js` | modified | Login code is pre-loaded when the visitor opens/focuses the login card; last-resort message guard; Events layout (section 5). |
| `script.js` | modified | Two fallback messages use the "Unable to log in right now..." wording. |
| `index.html` | modified | `role="alert" aria-live="polite"` on the message line (screen readers). |
| `style.css` | modified | Error message style appended at the end of the file (section 4). |
| `js/pages/admin-events.js` | modified | Name suggestions + hint text mention Annual Function / Rahmani 30 Centre. |
| `tests/local/fake-firebase.js`, `tests/browser/server.js`, `tests/browser/shim-core.js` | modified (test only) | Harness now reports Firebase-like error codes/details and can simulate a token-signing failure. |
| `tests/local/login-flow.test.js`, `tests/browser/run_login_events.py` | NEW (test only) | New tests. |
| `tests/**/results*.json`, `tests/browser/shots/*` | refreshed | Output of the runs. |
| `docs/LOGIN_EVENTS_UPDATE_2026-12-02.md`, `docs/ENOTES_HANDOVER.md` | NEW | This report and the eNotes handover. |
No file was removed. No rules, indexes, package files or Firebase config were touched.

## 2. Root cause (what is proven and what is not)
I had no access to your live Firebase project, so I could NOT reproduce the Teacher-portal error live. Findings from the code, each proven by a test that fails on the original code:
1. **Every failure was shown as "Incorrect ID or password."** Offline, a Firebase outage and a *paused account* (Pause disables the Firebase Auth user, `auth/user-disabled`) all looked like a wrong password. Other failures showed raw server text (including, in the test, the text of an IAM permission error).
2. **A failed token signing damaged other sessions.** `registerSession` wrote the new session and revoked the oldest one first, and only then asked Firebase to sign the token. If signing failed, the person's other devices were signed out and an unusable session remained.
3. **Most likely cause of the "server request" error (NOT confirmed):** `registerSession` calls `createCustomToken`, which needs the function's service account to hold `Service Account Token Creator` (`iam.serviceAccounts.signBlob`). If that role is missing every login that reaches this step fails with a generic server error. Code cannot grant it. See section H. Caveat: students use the same function, so if only teachers fail, also check (a) that teacher's Auth user is not disabled and that `users/<uid>` exists with `role: teacher`, and (b) `ALLOWED_ORIGINS` in `functions/.env` (CORS) includes every address the site is opened from. Cloud Logging for `registerSession` will now show `registerSession: createCustomToken failed: ...` if signing is the cause.

## 3. Login speed
- Firebase SDK modules (auth, firestore, functions, storage, app-check, all from gstatic) used to start downloading only when Login was pressed. They are now fetched as soon as the visitor opens or focuses the login card, so they are ready by the time Login is pressed. Visitors who never touch login download nothing extra.
- After login the dashboard no longer sends an immediate `touchSession` call and no longer re-reads the session document. Measured locally: requests from click to a settled dashboard Student 20 -> 18, Teacher 12 -> 10, Admin 13 -> 11; `touchSession` 1 -> 0.
- Server: housekeeping query runs in parallel with the session write.
- Spinner: unchanged and not time-limited; it stops only when sign-in succeeds (redirect) or fails (message). The dashboard still opens only after sign-in, the server's portal/role/active/session check and the custom-token sign-in have all succeeded.
- Optional (costs money): cold starts of `registerSession` are usually the largest delay. Setting `MIN_INSTANCES_HOT=1` in `functions/.env` keeps one instance warm.
- Local timings are not real-network timings. I cannot claim a measured speed-up on production.

## 4. Error handling and look
| Situation | Shown |
|---|---|
| Wrong password; also unknown ID (see note) | Incorrect Login ID or Password. Please check your credentials and try again. |
| Auth user without a BCC profile (`not-found`) | No account found. Please check your Login ID and try again. |
| Offline, server error, signing/IAM problem, timeout, any unknown error | Unable to log in right now. Please check your internet connection and try again. |
| Paused account (Auth disabled, or profile `is_active=false`) | This account is inactive. Please contact the administrator. |
| Right account, wrong card (e.g. student on Teacher card) | This account is not registered for this login portal. Please choose the correct portal and try again. |
| Too many attempts | Too many attempts. Please wait a few minutes and try again. |
**Note on "No account found":** Firebase's default *email enumeration protection* returns the same code for an unknown ID and a wrong password, so the browser cannot tell them apart; both show the first message. Turning that protection off would allow exact messages but lets anyone test which IDs exist; I did not change it. Unknown errors are never classified as wrong password; no Firebase code, stack trace or server text can reach the screen.
Look: red text (#ff5a5f on the glass card, #b42318 on the solid card), Roboto first then system sans-serif (no new font download), 13 px / weight 500 desktop, 12 px on phones, wraps inside the card. One login card serves Student, Teacher and Admin (Admin = Teacher card), so all share it.

## 5. Events section
Row 1: Prize Distribution + Annual Function, centred. The last card (old Annual Function position) is now Rahmani 30 Centre. CSS needed no change: row 1 uses the same card size as the others; two per row on tablets; one column on phones in the same order.
**Images: no Rahmani 30 Centre image exists in the project, and none was invented or downloaded.** Events are stored in Firestore (`site_events`) with photos in Storage, which I cannot see. Result with your existing data: the already-saved "Annual Function" event, with its existing photos, now shows in row 1 (the reuse you asked for); the Rahmani slot shows a ready, empty "Photos coming soon" card. **Action for you:** Admin > Website Events > Add event > name `Rahmani 30 Centre` > upload the real photo. It appears automatically in the old Annual slot whatever position you give it. No Firestore data was edited.

## 6. Preservation
No change to Parent features, dashboards, rules, indexes, Firebase config, users or data. Reset/cleanup scripts were not run. Backup files in the project were left alone.

## 7. Testing (all LOCAL; no live Firebase, no emulator, no real phone)
| Suite | Result |
|---|---|
| `node tests/local/login-flow.test.js` (message mapping + real `registerSession`) | 29/29 pass. On the original `sessions.js` 6 of these fail. |
| `node tests/local/run.js` (existing logic tests) | 58/59. The 1 failure (Attendance percentage) fails identically on the original code. Not touched (out of scope). |
| `python3 tests/browser/run_login_events.py` (real Chromium) | 38/38 pass. Same suite on the original project: 11/38. Covers valid Student/Teacher/Admin login, session created, wrong password, unknown ID, no profile, offline (sign-in and session step), server INTERNAL, token-signing failure, paused (both ways), wrong portal, error styling on desktop/solid/390px/360px, cross-role dashboard access, not-signed-in access, Events order, centring, equal card size at 1280/768/390, no duplicate Annual card, admin events form. |
| `python3 tests/browser/run_browser.py` (existing page loads) | admin 42, teacher 32, student 34 checks; only `/student/quiz.html` opened without a quiz id reports an error, same as in your shipped results. |
| `python3 tests/browser/run_flows.py` (existing flows) | 9/12, the same 3 fail on the original (stale test expectations, e.g. it looks for a student named "Asha" while the test data creates "Meezan Alam"). |
Not executed: Firebase Emulator tests (`npm run test:rules`, `test:functions`), anything against production, real network speed, real phones. Visual look was checked only in a test browser whose icon CSS/fonts are stubbed and which does not draw the glass blur, so please eyeball the login card and Events on a real device. Admin sign-in via the `ADMIN` shortcut was not run (needs the real admin account); the same code path was tested with an admin e-mail.

## A-L. Deployment
**E. Hosting:** redeploy required. `firebase deploy --only hosting --project brilliant-coaching-centr-ef15b`
**F. Functions:** only `registerSession` changed. `firebase deploy --only functions:registerSession --project brilliant-coaching-centr-ef15b` (deploying all functions is unnecessary).
**G. Firestore / Storage:** rules and indexes unchanged; no update required.
**H. Google Cloud IAM (manual, not done by code, not run by me):** In Cloud Console > IAM, find the service account your functions run as (for 2nd-gen functions normally the Compute Engine default account `<PROJECT_NUMBER>-compute@developer.gserviceaccount.com`; from your config the number looks like 927417717695, verify it in Console > Cloud Run > registerSession > Security). Give it `Service Account Token Creator`, e.g.
`gcloud iam service-accounts add-iam-policy-binding <that-account> --member="serviceAccount:<that-account>" --role="roles/iam.serviceAccountTokenCreator" --project=brilliant-coaching-centr-ef15b`
If the role is already there, this is not your cause; read the `registerSession` logs. Also confirm `ALLOWED_ORIGINS` in `functions/.env` (if set) lists your site origins.
**Firebase Console:** nothing required. Optional: Authentication > Settings > email enumeration protection (see section 4 trade-off).
**I. GitHub (review, do not run blindly):**
```
git status
git diff
git add functions/lib/sessions.js index.html script.js style.css js/core/login-errors.js js/core/auth.js js/core/accounts.js js/core/firebase-client.js js/pages/guest-content.js js/pages/admin-events.js tests docs
git commit -m "Login: friendly errors, faster login, safer registerSession; Events: Annual Function + Rahmani 30 Centre"
git push origin <your-branch>
```
**J. Dependencies:** none.
**K. Safest order:** (1) set the IAM role if needed; (2) deploy `registerSession`; (3) deploy hosting; (4) verify. (Either order of 2/3 is safe: old pages still work with the new function, and new pages still work with the old one.)
**L. Verify:** Student, Teacher and Admin each: correct login reaches its dashboard; wrong password shows message 1; turn Wi-Fi off and try -> "Unable to log in right now..."; pause a test student in Admin and try -> "inactive" message, then reactivate; open `/admin/dashboard.html` while signed in as student -> sent back. Home page > Events: row 1 = Prize Distribution + Annual Function centred; last card = Rahmani 30 Centre; check phone width.

| Component | Needs update? | What exactly | Command / steps |
|---|---|---|---|
| Frontend | Required | index.html, script.js, style.css, js/core/*, js/pages/* | in Hosting |
| Cloud Functions | Required | `registerSession` only | `firebase deploy --only functions:registerSession` |
| Firebase Hosting | Required | all changed web files | `firebase deploy --only hosting` |
| Firestore Rules | No change | - | - |
| Storage Rules | No change | - | - |
| Firestore Indexes | No change | - | - |
| Google Cloud IAM | Required only if logs show signing denied | Token Creator role on the functions' service account | section H |
| Firebase Console | Required: add the Rahmani 30 Centre event with its photo (Admin panel). Optional: enumeration protection | - | Admin > Website Events |
| GitHub | Required after you approve | commit above | section I |
| Dependencies | No change | - | - |
Optional: `MIN_INSTANCES_HOT=1` in `functions/.env` (faster, costs money).

## Remaining limitations
Live behaviour unverified; root cause 3 is a most-likely suspect, not a confirmed finding; Rahmani image missing; "No account found" only for an Auth user without a profile (section 4); eNotes (Prompt 2) not started.
