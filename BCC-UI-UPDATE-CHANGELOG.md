# BCC lecture page – changelog (12 Dec 2026, revision 3)

## What changed (this revision)
Files changed (source + identical copy in `hosting-dist` after `npm run build:hosting`):
1. `js/pages/student-lectures.js`
   - Old lecture player removed completely and rebuilt as a new component: `.lp` > `.lp-stage` (true 16:9, full width, no side/top margin). Inside it: thumbnail + centre play button (deep yellow circle, deep navy icon) -> tap -> YouTube player (same controls/fullscreen as before). Drive/other embeds, "cancelled", "scheduled" and "open lecture" fallbacks are kept.
   - The iframe is created with a definite pixel size and kept in sync with the stage (ResizeObserver) plus a 1px re-measure nudge after load, to fix the video drawing in the top-left corner with black L-shaped space.
   - Subject, lecture type and Save are now three fixed slots on one row: subject left, lecture type centre, Save right.
2. `css/ui-refine.css`
   - Old `.bcc-player` / `.lecture-playback` rules deleted; new `.lp`, `.lp-stage`, `.lp-poster`, `.lp-play`, `.lp-msg` rules (same in light and dark).
   - Comment threads: curved elbow/curl connectors removed. One straight 3px line with rounded ends now runs from under the parent avatar down to its replies (also shortens to the "Hide replies" row when collapsed). Very deep replies (flat level) have no line.
   - Light mode: Post button = yellow background + navy text, tags yellow + navy, @mention highlight yellow. Dark mode unchanged (dark slate Post button).
3. `css/portal-fixes.css` - removed the old player rules (`.lecture-playback`, `.lecture-play*`) that conflicted with the new stage.

## Deploy (Hosting only)
`css/ui-refine.css`, `css/portal-fixes.css`, `js/pages/student-lectures.js`
(`firebase deploy --only hosting`). No Functions, Firestore or Storage deployment needed. Hard-refresh / clear cache after deploying.

## Tested / not tested
Actually executed (headless Chromium via Playwright, local files, no network):
- `node --check js/pages/student-lectures.js` passed; CSS brace balance passed for `ui-refine.css` and `portal-fixes.css`; `npm run build:hosting` passed and the three changed files are byte-identical in `hosting-dist`.
- Player code (extracted from the page script, run in a test page with the real CSS): poster is exactly 16:9 at x=0,y=0, full width; play button centred (0px offset); clicking it creates the iframe with the expected YouTube URL parameters, `sandbox`, `allow` list and `allowfullscreen`; iframe size equals the stage in portrait (412px), landscape (900px) and desktop (1280px) and follows the stage after the viewport is resized; cancelled / not-started messages, generic embed iframe and the "Open lecture" button (calls the viewer) all work; no page errors.
- Comment thread CSS on a synthetic 6-level thread at 360px in light and dark and with a collapsed thread: straight rounded line shown for levels 0 and 1, none on flat deep levels, no horizontal overflow.
- Lecture layout screenshots at 412px in light and dark (earlier in this revision).
- Security scan of the project folder: no `.env`, `.pem`, `.key`, service-account or private-key content found.

NOT performed (could not be tested here):
- Real YouTube playback, controls, fullscreen and the corner/2-3-size bug: no internet in the test environment, so the embedded YouTube player never loaded. Only the iframe's size and attributes were verified, NOT that YouTube renders correctly inside it. I did not switch to the YouTube IFrame API because it is not shown to be necessary and would need a CSP change; decide after a real-phone test.
- Google Drive embeds with real files, Firebase login/data, posting/replying to comments, Save (logic untouched, not exercised), the Hide/Show replies click handler (untouched, not exercised), real desktop shell layout, Firebase emulator tests.

## Known limitations
- If the video still draws small on a real phone, report it with a screenshot taken on the actual device.
- Removed from the delivered ZIP only: `.firebase/` hosting cache and `firestore-debug.log` (generated files). Everything else, including `_.git`, is as uploaded.

---

# Earlier revisions

## Revision 1-2 summary

## Modified files (source + identical copy in hosting-dist)
1. `css/ui-refine.css`
   - Loading dots: light-mode middle dot changed from white to deep yellow `#e0a800`. Dark mode unchanged (white / pale yellow `#fff9a6` / white). Animation, size, spacing untouched.
   - Alumni Story (dark): removed the double navy scrim (`rgba(8,6,32,.62)` + tint). Backdrop is now `rgba(6,20,27,.62)` with the same 3px blur; modal icon box uses dark-theme surface/border/text colours.
   - Dark-mode navy leftovers shared by Admin/Teacher/Student: `.modal-bg` scrim, document viewer `.vw` and `.vw-bar`, `.ev-thumb button` now use the portal dark palette (#06141B / #11212D / #4A5C6A).
   - Lecture page layout CSS (appended): fixed upper block (player, title, badges, date) with a scrolling discussion underneath (z-index layering), edge-to-edge 16:9 player on mobile, short-landscape fallback to normal page scroll, desktop layout with Back to Lectures, large rounded player, title block and docked "write a comment" bar.
2. `js/pages/student-lectures.js`
   - Lecture detail markup reorganised: player, bold title, Subject + Recorded lecture + Save in one row (Save keeps its existing localStorage logic), date/time, then "Ask Your Doubt" (simple message icon), composer, threaded comments (existing logic unchanged).
   - YouTube/embed iframe gets explicit 100% width/height and a resize nudge after load so the player re-measures to the full 16:9 area.
   - Teacher name removed from the date line (date/time only, as requested).

## Generated
`hosting-dist/css/ui-refine.css`, `hosting-dist/js/pages/student-lectures.js` (via `npm run build:hosting`). All other hosting files are byte-identical to before.

## Created
`BCC-UI-UPDATE-CHANGELOG.md` only.

## Untouched
Functions, Firebase config, rules, indexes, other pages. `js/config.js` and `firebase-messaging-sw.js` were already modified in the uploaded zip (before my work) and were not edited by me.

## Tests performed
- `node --check` on student-lectures.js: passed. CSS brace balance: passed. Hosting build: passed (319 assets; only the two files above differ).
- NOT performed: browser/visual testing, YouTube playback, fullscreen, Firebase emulator tests (no browser or emulator available here).

## Open items / limitations
- Video 2/3-size bug: cause could not be reproduced without a browser; the fix is defensive. Please verify on a real device and tell me if it persists.
- Delete on comments: the backend `deleteLectureComment` is admin-only and the student page never had a Delete button; adding it for students needs a Functions/rules change, so it was NOT done. Needs your approval.
- Mobile website has no bottom navbar on this page (the page already replaces the shell); the navbar in your reference is the Android app's.
- Admin/Teacher dark mode: fixed the concrete navy leftovers found in code (above). I had no admin/teacher screenshots, so other mismatches may remain; send screenshots.
- Commenter avatars remain initials (no photos), as before.

## Deployment
Hosting only: `css/ui-refine.css` and `js/pages/student-lectures.js`. No Functions, Firestore or Storage rules deployment needed.


## Revision 2 (12 Dec 2026) – additional changes
Modified (source + hosting-dist copy): `css/ui-refine.css`, `css/portal-fixes.css`, `js/pages/student-lectures.js`, `js/shared/shell.js`.
- `js/shared/shell.js`: one line, sets `<html data-role="admin|teacher|student">` so Admin/Teacher dark styles can be scoped (Student unchanged).
- `css/portal-fixes.css` (loaded by every portal): new Admin/Teacher dark-mode block – neutral graphite palette (bg #121416, surface #1a1d20, raised #23272b, border #3a4046, text #e4e6e7, muted #a3a8ad, yellow accent kept) replacing the navy/blue-slate tokens and 51 hard-coded dark rules, plus neutral modal scrim/viewer colours. Loading-dot colours also added here so Admin/Teacher get them too (they do not load ui-refine.css, so my first-round scrim/viewer fixes in ui-refine never reached them – now covered here).
- `css/ui-refine.css`: comment thread restyled like the reference (larger avatars, connector lines, dash before "Hide replies", plain bold Reply); dark-mode Post button text is soft light grey on a dark slate button.
- `js/pages/student-lectures.js`: player resize nudge now uses `!important` (the first version was overridden by CSS and did nothing).
Not done / uncertain: Delete on comments (backend admin-only, needs approval). Video-in-corner: see report – likely a DevTools DPR artefact; verify on a real phone.
Tests: node --check on both JS files, CSS brace balance, hosting build. No browser test.
Deploy (Hosting only): css/ui-refine.css, css/portal-fixes.css, js/pages/student-lectures.js, js/shared/shell.js.

## 2026-12-14
Bug fixes and UI refinements prepared (not yet deployed). See docs/RELEASE-2026-12-14.md.
