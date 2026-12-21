# BCC release: login reliability, secure file access, public quizzes, UI refresh

Baseline: your `BCC web final` project (git HEAD, matches the hosted site). Nothing was deployed, committed or pushed. No private keys or `.env` files are in this package.

**Read section 9 (what was NOT tested) before deploying.** Everything below was checked in a sandbox with no Firebase emulator, no live project and no real phone.

---

## 1. Root causes found and fixed

### Login says "No Sufficient Internet. Try Again." on good Wi-Fi
| # | Cause (file) | Fix |
|---|---|---|
| 1 | `classifyLoginError` (`js/core/login-errors.js`) returned "network" for **every** error it did not recognise: server crashes, `token_signing` (IAM), cold starts, timeouts, claim mismatches. | New classification with 15 separate meanings. The Internet message is shown **only** for real connectivity evidence (`auth/network-request-failed`, a function call that got no reply at all, a fetch `TypeError`, or the browser reporting offline). |
| 2 | `guest-content.js` and `script.js` each had a second "default to Internet message" fallback. | Removed. Real message is shown; offline is detected with `navigator.onLine`. |
| 3 | Pressing Continue before the sign-in module finished loading (`window.bccDoLogin` not yet defined) showed the Internet message. | `script.js` waits up to 10 s for it, then says "Sign-in is still loading". If the module genuinely cannot load (blocked host, stale cache) the message says so. |
| 4 | `registerSession` was not idempotent: any retry after a lost reply created a second session and could sign another device out. | Client sends one `attemptId` per sign-in; the server uses it as the session id, so a repeat returns the **same** session. |
| 5 | A reply lost after the session was created left an orphan session counting against the 2-device limit. | New `cancelAttempt` call closes it. It is sent only when the outcome was ambiguous (no reply / timeout / server error), never after a clear refusal. |
| 6 | `registerSession` used a raw `onCall`: unexpected crashes became a bare `internal`. Transaction aborts surfaced as unknown errors. | Uses `safe-call` (logs a reference id), maps Firestore aborted/unavailable/deadline to a retryable `busy`, always attaches a machine-readable `details.reason`. |
| 7 | Nothing bounded the steps: a stuck request could spin forever. | 20 s per request, 25 s / 55 s / 25 s budgets per phase, 90 s watchdog in `script.js`. UI always restored. |
| 8 | Token returned by the server was never checked. | After custom-token sign-in the client verifies `bsid` and `role` in the token; mismatch -> clean abort. |
| 9 | **Admin alias missing.** The original commit had `ADMIN_EMAIL` and the `ADMIN` shortcut; the 10 Dec release removed both. | Restored: `ADMIN`/`admin` on the **Teacher** card -> `CONFIG.ADMIN_EMAIL`. Value `zaq00850@gmail.com` taken from the first project commit (`a492711`) and matches the e-mail you told me earlier. **I could not confirm it against your live Firebase Authentication user.** Please check. The alias is only a typing shortcut: Firebase password sign-in and the server's admin-role check are unchanged. |

Likely **live** cause still outside the code: if Cloud Logging shows `registerSession: createCustomToken failed`, the function's service account lacks **Service Account Token Creator** (section 7). Code cannot grant that.

### Notes / Homework do not open
I could not reproduce this against your live project. Code-level fragilities I found in the old direct-read design (`getBlob` from Storage):
* Needs the bucket **CORS** setting for `https://bccbirpur.in` (listed in `docs/SETUP.md` as manual; I cannot see whether it was ever applied). Without it every private file fails in every portal.
* Student notes needed a Firestore cross-service lookup of `classes/{n}.features.notes`; a class document without a `features` map makes the rule error, which denies.
* Every read depended on three moving parts (token claim, session list, rules), and all failures were shown as "check your internet connection".

Replacement: reads no longer touch Storage Rules or CORS at all (section 3).

### Principal signature not printing on the grade sheet
`getGradesheets` (`functions/lib/exams.js`) attached the signature only if `print_settings/main.use_digital_signatures === true`. **Nothing in the app ever creates that document**, so the signature was silently never sent. The PNG itself is fine (708x308 transparent, shipped in `functions/private-assets/`, not excluded from deploy). Fix: the signature is now sent by default and skipped only if an admin explicitly sets the flag to `false`. Requires redeploying `getGradesheets`.

### AI Study Hub
In this baseline AI Study Hub stores **external links only** (NotebookLM / Gemini / Drive URLs in the `notebooklm_resources` Firestore collection). It uses **no Firebase Storage**, so it is not affected by the file-opening problem and there is nothing to migrate. I did not change it. Its Firestore rules already limit reading to the class and the `ai_study_hub` feature switch. If you later add file uploads to it, route them through `readContentFile` the same way.

---

## 2. Login flow (new)
1. **Password sign-in**: retried only on a network failure (max 3 tries).
2. **`registerSession`** with `attemptId`: retried only for no-reply / timeout / busy / server error (max 3 tries, 0.8 s then 1.6 s back-off with jitter, hard 55 s budget).
3. **Custom-token sign-in**: retried once on network failure with the same token (no new session).

Never retried: wrong credentials, paused account, wrong portal, no profile, permission/verification, session problems, rate limit. Token-signing failures get one retry only.

Messages (none contain codes, stack traces or backend detail; server-made 6-hex reference id is appended only to "server" errors): credentials, not found, paused, wrong portal, too many attempts, timeout, busy, server, service unavailable, token, session, account changed, verification, files not loaded, still loading, unknown, and the genuine Internet message.

Speed: `<link rel="preconnect">` hints for Auth, token, Cloud Functions and SDK hosts in `index.html`; sign-in module is pre-loaded when the landing page is idle. Optional: `MIN_INSTANCES_LOGIN=1` in `functions/.env` removes login cold starts for `registerSession` only (small monthly cost; default unchanged = 0).

---

## 3. Storage authorisation architecture
**Callable `readContentFile`** (`functions/lib/private-files.js`) is the only way a browser reads private files. Storage Rules now deny every direct client read of these paths (admin included) and old download-token URLs cannot be created or used.

Checks on **every request** (every 4 MiB piece): authenticated -> valid `bsid` claim -> profile exists and `is_active` -> role in token equals role in profile -> session document not revoked -> then:
* **Student**: class from the trusted profile; path class must equal it; class feature `notes`/`homework` must be on; the file must belong to a published item of that class. Parents and other roles are refused for notes/homework.
* **Teacher**: live assignments from the profile (not the login token); path class must be assigned.
* **Admin**: token role and stored role both admin, active, session valid. Typing ADMIN proves nothing.
* Path must match one strict pattern (no `..`, no other buckets). Refusals use one identical message, so a missing and a forbidden file look the same.

**Response size.** Confirmed from Google's Cloud Functions quotas: 2nd-gen functions allow a 32 MB non-streaming response (10 MB for 1st gen / streaming). A 15 MB file as base64 is about 20 MB of JSON held in memory several times, too close to the limit. So files are served in **4 MiB pieces** (~5.6 MB each), pinned to the object version, each piece re-authorised, retried individually. 15 MB = 4 calls. Limit per file: 15 MB. Function runs 512 MiB with concurrency 8.

**Storage Rules** (`storage.rules`): reads `false` for notes, homework, fees QR, Super 15, answer sheets, alumni photos. Uploads: admin, or a teacher whose **current** assignments (read from the account document) include the class. Overwrite and delete: nobody from the browser; replace/delete stay admin-only server functions. Server-written Word preview files cannot be forged. Public site images stay public.

**Other features with Storage rules** (done as you asked): answer sheets (owner, linked parent, admin, teacher of the student's class), Super 15 material (admin, permitted teacher, active member), fee QR (any active signed-in account), alumni photo previews (admin). All go through the same function, same checks as the old rules but with live data. `student-photos` and eNotes images already used callables.

`saveContent` now checks the teacher's **current** assignments instead of the login-token list.

Browser side: `js/core/storage.js` (`readStoredFile`, `fileBlobUrl`, `signed`) now calls the function, so no page that opens files needed changes. Errors keep the codes `viewer.js` understands and show accurate messages.

---

## 4. New: Public quizzes on the Study Notes page
* Create/edit quiz (admin and teacher) has **"Who can take this quiz?"**: BCC students / Public students. Default BCC. Public quizzes send no class notification and never appear in BCC students' quiz list, dashboard "Next quiz" or leaderboards; `startQuiz` refuses them.
* `enotes.html` shows a **Practice Quizzes** panel at the top: cards with Class, Subject, title, time, question count, language, and a Start button. Upcoming quizzes show "Opens ...".
* `quiz-public.html` is the same quiz screen as the BCC student quiz (timer, question grid, language switch, review, result with answers and explanations), no login.
* New callables `listPublicQuizzes`, `startPublicQuiz`, `submitPublicQuiz`. Nothing is stored per attempt; grading is on the server; questions never include answers until submit; per-IP rate limits.
* **Honest limits:** the countdown runs in the visitor's browser and there is no leaderboard or attempt history for public quizzes (no accounts). Tab-switch auto-submit is not applied to public quizzes. Per-IP limits are per function instance (same as other BCC limits).

## 5. UI changes (both light and dark)
* Dashboard **Today's Attendance** card: percentage with progress bar, today's Present/Absent chip in the same row, "View Attendance" button -> attendance page. Percentage comes from `attendanceSummary`.
* Announcements, Notifications, Class Schedule, Settings and **Active devices** redesigned with larger type and theme-aware cards. Active devices shows "Chrome on Linux" / "BCC app · Pixel 9 Pro" instead of the raw browser string.
* File viewer (PDF, JPG, PNG, notes, homework, every portal): purple background -> pale yellow (light) / `#1a2d3b`, a lighter shade of the dark sidebar (dark).
* Dark mode, all three portals: 1 px light line on the sidebar's right edge and header's bottom edge.
* Login card blur 25px -> 18px (both glass and solid styles).
* Report-card cover: academic session now uses the tagline's serif (Noto Serif, loaded from Google Fonts); student name, roll no. and class use Inter Medium 500. Rendered and checked here; please test-print one.
* **Notification count**: Notifications tab marks non-announcement items as seen; Announcements tab marks announcement items; the bell updates immediately. Viewing both = 0; viewing one leaves the other counted. The Notifications tab no longer lists announcement-type items (they live under Announcements).

---

## 6. Files changed (37 modified, 14 new). All inspected; no unrelated edits.
**Login:** `js/core/login-errors.js`, `js/core/auth.js`, `js/core/firebase-client.js`, `js/pages/guest-content.js`, `script.js`, `js/config.js` (one line: `ADMIN_EMAIL`), `index.html` (preconnect), `functions/lib/sessions.js`, `style.css` (blur).
**Files:** `functions/lib/private-files.js` (new), `functions/index.js`, `functions/lib/content.js`, `storage.rules`, `js/core/storage.js`, `js/shared/viewer.js`.
**Grade sheet / cover:** `functions/lib/exams.js`, `css/print.css`, `print/cover.html`.
**Public quiz:** `functions/lib/public-quizzes.js` (new), `functions/lib/quizzes.js`, `js/pages/public-quiz-player.js` (new), `quiz-public.html` (new), `enotes.html`, `js/pages/bcc-enotes-public.js`, `js/pages/staff-quizzes.js`, `js/pages/student-quizzes.js`, `student-dashboard.js`, `student-leaderboard.js`, `css/bcc-enotes-main.css`, `tools/hosting-files.json` (two new assets).
**UI:** `css/ui-refine.css`, `css/portal-fixes.css`, `js/pages/student-announcements.js`, `student-settings.js`, `js/shared/shell.js`.
**Tests:** see section 8.
Not changed: Firestore rules, Firestore indexes, Firestore data, `.github` workflow, `functions/lib/common.js`, `safe-call.js`.

---

## 7. Required Google Cloud / Firebase configuration
1. **Token signing (login).** Check Cloud Logging for `registerSession: createCustomToken failed`. If present, give the function's runtime service account the role on **itself** (find the account in Console > Cloud Run > registerSession > Security; normally `927417717695-compute@developer.gserviceaccount.com`, verify the number):
   `gcloud iam service-accounts add-iam-policy-binding SA_EMAIL --member="serviceAccount:SA_EMAIL" --role="roles/iam.serviceAccountTokenCreator" --project=brilliant-coaching-centr-ef15b`
   Also confirm the **IAM Service Account Credentials API** (`iamcredentials.googleapis.com`) is enabled.
2. Confirm `ALLOWED_ORIGINS` in `functions/.env` includes every address the site is opened from (`https://bccbirpur.in`, the www host, and the GitHub Pages host if still used).
3. Optional `MIN_INSTANCES_LOGIN=1` in `functions/.env`.
4. Bucket CORS is **no longer needed** for private files. Leave it as is.
5. Firestore: set nothing. (Signature prints by default; to switch it off create `print_settings/main` with `use_digital_signatures: false`.)

## 8. Tests
**Executed and passed (local, in-memory fakes + real code, no emulator):**
| Suite | Result |
|---|---|
| `node tests/local/run.js` (existing) | 61/61 |
| `node tests/local/login-flow.test.js` | 40/40 |
| `node tests/local/login-e2e.test.js` (real `auth.js` + real `registerSession`) | 32/32 |
| `node tests/local/content-files.test.js` (real `readContentFile` + real `storage.js`) | 41/41 |
| `node tests/local/public-quizzes.test.js` | 8/8 |
| `node --check` on every changed JS file; hosting build in a scratch copy (325 assets, new files included) | OK |
| Chromium run of the real landing-page login form: reader files unreachable -> accurate message, button restored in 0.3 s; browser offline -> Internet message | OK |
| Chromium renders of cover, cards, attendance, notifications, schedule, devices in light and dark | looked correct (icons absent only because Font Awesome loads from a CDN unreachable here) |
Mutation check: deliberately removing the student-class check and the teacher-class check made 5 and 4 tests fail; restored.

Covered by the login/file suites: Admin alias, correct and wrong admin credentials, alias cannot bypass role, active/deactivated teacher and student, wrong ID/password, network failure, function timeout, cold start, `registerSession` failure, token-signing failure, bad claims, session limit, retry creates no duplicate session, lost-reply recovery, correct dashboard per role. Files: Class 10 student opens 10 but not 9/11, deactivated and revoked users denied, teacher assigned / unassigned / assignment removed after login / deactivated / revoked, admin all classes, forged "admin" token denied, anonymous denied, 15 MB reassembled byte-for-byte, per-piece re-authorisation, answer sheets / Super 15 / fee QR / alumni matrices, unauthorised upload/replace/delete denied (server side).

**Existing tests changed (not deleted):**
* `tests/local/login-flow.test.js`: 8 expectations encoded the bug (server/token/timeout errors -> "network", paused Auth user -> "credentials"). Replaced by accurate expectations; 10+ new cases added.
* `tests/rules/*` (emulator): the assertions that a student/teacher/admin **can read** a file directly were inverted to **cannot** (reads are intentionally closed); teacher fixtures gained `assigned_class_nos`. The "before revoke succeeds, after revoke fails" contrast is now covered by `content-files.test.js` (deactivated and revoked users denied).

**Executed and failed:** none.

**NOT executed (environment limits):**
* **All Firebase-emulator tests**: `tests/rules/*` (including the new `storage-private-files.test.js`) and `functions/test/*` (including the new signature assertions). The sandbox cannot download the emulator and cannot compile Storage Rules. **`storage.rules` has been reviewed by eye but never compiled.** Run on your Mac: `npm run test:rules` and `npm run test:functions`.
* Live IAM, CORS, App Check, real cold starts, real phones/Android app, real printing.

## 9. Manual tests required on your machine (before and after deploy)
1. `npm run test:rules` and `npm run test:functions` (all must pass; tell me any failure).
2. After functions deploy, **before** Storage rules: Admin (type `ADMIN`), a Teacher and a Student each sign in; correct dashboard opens; wrong password shows the credentials message.
3. Open a Notes PDF, a Homework PDF, a Word note and a JPG as Class 10 student; as the assigned teacher; as Admin. Open a ~15 MB file on phone data.
4. Answer sheet (student + teacher), Super 15 material, fee QR, alumni preview (admin).
5. Print a grade sheet: signature above the principal line.
6. Print one report-card cover: check the three student fields and the academic-session line sit on the printed lines.
7. Create a **Public** quiz, open `enotes.html` in a private window, take it; confirm it is absent from a BCC student's Quizzes.
8. Notifications: with unseen items of both kinds, open Notifications (count drops by those), then Announcements (count 0).
9. **Android app / other native clients:** if any reads Storage directly it will stop working after step 5 below; it must call `readContentFile`.

## 10. Safe deployment order (nothing existing is closed before its replacement is live)
Run from the project root. Do **not** run the GitHub workflow (it deploys every function).
```
# 0. IAM / .env (section 7), then:
# 1. Functions: ONLY the ones that changed or are new
firebase deploy --only functions:registerSession,functions:readContentFile,functions:saveContent,functions:getGradesheets,functions:createQuiz,functions:updateQuiz,functions:startQuiz,functions:listPublicQuizzes,functions:startPublicQuiz,functions:submitPublicQuiz
# 2. Hosting (predeploy builds hosting-dist from tools/hosting-files.json)
firebase deploy --only hosting
# 3. Smoke test items 2-8 in section 9. Old Storage rules are still active, so nothing can break yet.
# 4. LAST: close direct reads
firebase deploy --only storage
```
Do not deploy Firestore rules or indexes: none changed.

## 11. Rollback
* Storage: `git checkout HEAD -- storage.rules && firebase deploy --only storage` (reopens direct reads; the old client code is not needed because the old rules plus the new client both work, but pages from the previous hosting release would need the old rules).
* Hosting: `firebase hosting:rollback` (or redeploy the previous commit).
* Functions: `git checkout HEAD -- functions && firebase deploy --only functions:registerSession,functions:saveContent,functions:getGradesheets,functions:createQuiz,functions:updateQuiz,functions:startQuiz`. The three new quiz/file functions can stay deployed unused, or `firebase functions:delete readContentFile listPublicQuizzes startPublicQuiz submitPublicQuiz --region asia-south1`.
* Order for a full rollback: Storage rules first, then Hosting, then Functions.

## 12. Remaining limitations and risks
* Everything in section 8 "NOT executed". Most important: the Storage Rules file is uncompiled and the emulator suites have not run.
* If a native/Android client reads Storage directly, closing the rules breaks it (section 9, item 9).
* A reply lost on **every** retry still leaves one session that is then cancelled, but a device the first call already signed out (limit 2) is not restored.
* Private-file reads cost about 4-5 Firestore reads per 4 MiB piece (class of 500 opening a PDF: a few thousand reads).
* `readContentFile` returns files over the callable channel: slower than a direct download on very weak networks (pieces retry individually).
* Public quizzes: client-side timer, no attempt history, per-instance rate limits.
* Notifications tab hides announcement-type items by design; if you want them in both lists say so.
* The cover-page fonts use Google Fonts; offline printing falls back to Georgia/Arial.
* Whether `zaq00850@gmail.com` is your live admin account is unverified.
* Orphan files from a failed teacher upload still cannot be removed by the browser (unchanged behaviour).
