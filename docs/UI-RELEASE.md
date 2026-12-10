# BCC baseline restoration

The visual base is deployed revision `dc40fea404301147210f263125c09375e412774a`. The baseline homepage sections, gallery, navigation, footer, login card styling, and light/dark portal themes are restored. The existing `style.css` and all baseline CSS files under `css/` match that revision byte for byte. The requested interaction and page-specific rules live in `css/loading.css` and `css/portal-fixes.css`.

## Page and behavior fixes

- Board Results uses its baseline batch cards and now loads published batch history through an authenticated function. It shows ranks, marks and percentages. Exam roll numbers are restricted to the existing admin workflow.
- Timetable, Answer Sheets and Announcements use their baseline layouts and workflows. Load failures show an error, and empty results show the appropriate empty state.
- The existing Attendance setting governs navigation and direct attendance routes. The signed-in student must also have the class feature enabled. The monthly calendar ignores stale responses when the selected month changes.
- The student dashboard has separate Latest Lecture, Next Quiz and Library cards, the three academic metrics, actual Library counts and the requested mobile quote with the repository's illustration. Settings use a responsive grid with the existing actions.
- Super 15 keeps its realtime conversation, scrollable messages and composer. Authenticated photo requests use stored photos where available, with initials as fallback. A previous tab cannot overwrite the active conversation. The directory profile dialog uses the browser's top layer for a full-viewport blur. Mobile drawer layering and tap feedback fixes stay scoped to the portal.
- The homepage sign-in button pulses during a pending sign-in. Reduced-motion mode keeps the dots still. Study Notes links directly to the existing library from the Welcome navigation, and the reader starts with the stored content blocks.

## Local setup

Run `npm run build:hosting` and serve `hosting-dist/` over HTTP. A plain static preview covers the layout. Board Results and sign-in require Firebase, and public result cards require the Hosting rewrite and function described in `SECURITY-RELEASE.md`.

Supply only the public Firebase web setup values expected by `js/config.js` and `firebase-messaging-sw.js` when configuring a test project. The release uses placeholders for the web API key and push key. Administrators sign in with their existing Firebase email through the Teacher sign-in form.

## Later work from the handover

- Compare the five requested page bodies and their cards directly against ZIP1 once an extract or split archive can be transferred. The executor rejected the original archive above 32 MiB. The deployed revision supplies the visual fallback. The original five Alumni icon colours also need that visual reference for an exact comparison.
- The source contains the public DOCX Study Notes conversion flow. The handover's separate DOCX reader and upload requirements for official Student Notes and Homework, richer Word layout fidelity, optional sub-subject/topic navigation and the immersive lecture-player changes are separate work.
- Keep the restored styling as the reference for future page changes. Update the relevant page and its scoped fixes without introducing another global theme.
