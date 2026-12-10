# Deploy the BCC update to the existing Firebase project

This is an update for the live BCC site at bccbirpur.in. Use the existing Firebase project and Hosting site after staging verification. The release work made no production deployments or data changes. This guide supersedes the initial setup and GitHub Pages instructions in the historical documentation for this rollout.

## 1. Prepare a test release

- Use Node.js 22 with npm. Extract the ZIP and run the commands from its project directory. Keep the ZIP and the current deployed revision as release records.
- In a clean, trusted deployment environment, sign in through Firebase CLI. Verify the project and active custom domain in Firebase Console. Use a least-privilege deploy identity. The security PDF lists unresolved development-tool advisories. Use a reviewed, patched CLI when available and verify its version before granting production credentials.
- Set the isolated test project's public Firebase web config in `js/config.js` and `firebase-messaging-sw.js`. Replace both web API key placeholders. Also update project identifiers, Auth domain, app ID, Storage bucket, messaging sender ID, and Function region as appropriate. Set the public VAPID key in `js/config.js` if web push is used.
- Preserve the existing `AUTH_EMAIL_DOMAIN` in both Function runtime and client configuration. Changing it can break student or teacher sign-in. Preserve and review `WEB_API_KEY` in the Functions runtime for administrator password re-verification, plus `ALLOWED_ORIGINS` for approved web origins. Test password re-verification with the runtime key's provider restrictions. Keep Function runtime configuration out of Hosting and the ZIP.
- In Firebase Console, verify Auth authorized domains and provider protections. Review the Storage bucket CORS rules against approved site origins. Start by monitoring App Check, register all supported clients, and enforce it only after sign-in, portal data and uploads work for those clients.
- Back up the live Firestore database and private Storage assets to restricted destinations. Record the live Hosting release, Rules versions, Functions configuration, and source revision. Review legacy Storage download tokens and active scheduled quizzes. Confirm any deployed Android client supports the active-session claims required by these rules.

```sh
npm ci
npm --prefix functions ci
npm run build:hosting
npm run test:rules
npm run test:functions
npx --no-install firebase login
npx --no-install firebase projects:list
```

Deploy all release components to an isolated staging project first. Configure staging App Check, bucket CORS and test accounts. Smoke-test student, teacher and administrator sign-in, session revocation, class isolation, public results, Word and PDF access, attendance, fees, quiz submit and review, and push notifications if enabled. Confirm that the public site sends only published data. Test with synthetic or approved de-identified records.

## 2. Update the live site

Set the existing production app's public Firebase configuration in both client files and rebuild. Verify the Firebase Console identifies project `brilliant-coaching-centr-ef15b` and the Hosting site serves bccbirpur.in. The custom domain and DNS can stay in place when updating that site. Deploy new indexes first and wait for them to be ready. If the CLI prompts to remove an existing index or Function, review the difference and abort until it is understood.

```sh
npx --no-install firebase deploy --only firestore:indexes --project brilliant-coaching-centr-ef15b
npx --no-install firebase deploy --only functions,firestore:rules,storage,hosting --project brilliant-coaching-centr-ef15b
```

Deploy the release components in the same maintenance window. The Functions rewrite for `/api/public-results` and the tighter data rules are coupled to the Hosting build. Firebase deploys these targets independently, so review the result for each target. Run the same smoke checks at bccbirpur.in, monitor permission denials, authentication errors, Function errors, quota usage, and spend. For a rollback, restore the matching previous Hosting, Functions and rules versions. Avoid restoring a data backup during a code rollback unless data recovery is required.

## What belongs outside the website

- Keep local `.env*` files, Secret Manager values, service-account JSON and private keys, the VAPID private key, third-party provider keys, database credentials, deployment tokens, Firebase ID and refresh tokens, App Check debug tokens, passwords, backups and private records in restricted storage. Prefer managed workload identities and server-side secret bindings for actual secrets.
- Firebase web API keys, app IDs, auth domains, reCAPTCHA site keys, and public VAPID keys are designed for browser use. Limit web API keys to needed APIs and compatible origins, and verify the provider settings. Browser API requests are observable. Firebase rules and server checks enforce access to records and actions.
- Publish only `hosting-dist` through Firebase Hosting. The project ZIP contains backend source, tests, and deployment materials. If any earlier secret or reusable private file link was exposed, revoke or rotate it through the owner account and review access logs.

## Changes in this ZIP

- The login glass picks up the picture and page colours inside the card, while a light backdrop keeps the main page sharp. Both login styles use borderless input states with a visible fill change on focus. Continue shows a pulsing busy state while sign-in is pending.
- A centred Brilliant Coaching Centre loader uses the saved light or dark theme on portal and public entry waits and print preparation. A delayed-response message appears after eight seconds when a page has not resolved. A cached page restored by browser Back can display immediately.
- The bundled hero photos use WebP and responsive sources. Desktop variants total 1,069,588 bytes across four slides, compared with 14,542,010 bytes for the PNGs, a 92.6% reduction. Smaller variants total 484,206 bytes. Separately uploaded hero images are served from their published URLs and can vary in size.
- The mobile Contact layout and Events gestures carry forward, along with DOCX formatting in Study Notes, Notes, and Homework. See `WORD-AND-MOBILE-UPDATE.md` for Word-format limits.

## Portal visual baseline

The deployed baseline revision is `dc40fea404301147210f263125c09375e412774a`. The original global portal layout, colours, header and sidebar styling are used with the baseline eNotes navigation label. The student dashboard keeps the baseline welcome card and rotating quotes, with a horizontal 3:1 split between the wrapping quote and the fully visible illustration. The illustration uses the baseline transparent PNG. The Continue Learning cards and other requested page-body fixes remain scoped to their pages. Mobile drawer accessibility, full-screen overlay behavior, and Attendance authorization carry forward.

The ezyZip reference and separate timetable and notices styles were used for the Board Results, Timetable, Answer Sheets, Attendance and Announcements bodies. Alumni retains the reference orbit icons and the requested yellow badge. The reference dashboard motivation card now appears in every sidebar rendered by the portal shell. The loader uses navy, yellow and navy in light mode and the dark sidebar active colour, pale yellow and the sidebar active colour in dark mode.

Existing Firebase routes and authorization are used throughout. The reference sample names, exam roll numbers, student images and static notices were excluded. The answer-sheet preview uses a document icon until the authorized student opens the file. See the bundled security PDF for verification and production deployment checks.
