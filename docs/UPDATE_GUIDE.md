# BCC website: setup and deploy guide (30 November 2026)

## 1. Deploy this version

1. **Website files.** Copy the contents of the project folder over your local repository (keep your `.git` folder and `functions/.env`), then:
   ```
   git add .
   git commit -m "Restored design, learning and connecting centers, mobile layout"
   git push
   ```
   GitHub Pages updates in 1 to 2 minutes. Hard refresh (Ctrl+Shift+R). On phones, close the tab or clear the site data once so the new CSS loads.
2. **Cloud Functions (required this time).** A new callable `classStudents` and a changed student dashboard were added.
   ```
   cd functions
   npm install
   firebase deploy --only functions
   ```
3. **Database rules.** Nothing new in this version. If you never deployed the rules of the previous update (collections `site_events` and `app_settings`), run once: `firebase deploy --only firestore:rules`.
4. **Indexes.** None added.

**Delete these old files from your repository** (copying over does not remove them):
- `login.css` (its styles are inside `style.css` again)
- `student/faculty.html` and `js/pages/student-faculty.js` (Faculty & Mentors page removed)
- any `*.backup` or `*.before-*` files and `docs/BCC-Update-Deploy-Guide.pdf` (replaced by this guide)

## 2. Check that login works

Use the regular homepage login in a local Firebase Emulator environment or approved staging site with synthetic accounts. Check that each account reaches its expected portal and can sign out. Keep the diagnostic page in source for local troubleshooting. The Hosting build excludes it.

## 3. New or changed pieces and what they need

| Feature | Where | Needs |
|---|---|---|
| Learning Center / Connecting Center | floating Learn / Connect buttons | Class feature switches (Admin > Classes & Features) decide which items each class sees |
| Class rank `1 / N`, top performers, Class Students | student dashboard | At least one declared exam; the `classStudents` function |
| Events on the welcome page | Admin > Website Events | Add events and photos; until then 6 placeholder cards show |
| Attendance on/off | Admin > Portal Settings, or `ATTENDANCE` in `js/config.js` | Off by default |
| Saved lectures | Lectures > Saved | Stored on the student's device (browser), no database |
| Dark mode | moon button in the header | Light is default; choice is remembered per browser |

## 4. Start fresh (remove test or demo data)

Run on your computer, inside the `functions` folder, with a service-account key:
```
export GOOGLE_APPLICATION_CREDENTIALS=/path/to/serviceAccount.json
npm run reset-data              # preview only, deletes nothing
npm run reset-data -- --yes     # deletes
npm run reset-data -- --yes --website   # also clears toppers, events, hero, faculty
```
It removes all student and teacher accounts and everything that belongs to them (marks, exams, attendance, fees, lectures, notes, homework, quizzes, announcements, meetings, Super 15, notifications, leaderboards). It keeps the admin account, classes, subjects, the session, the grading scale and portal settings. Afterwards add real data from the admin panel (Admission, Teachers, Examinations, ...).

## 5. What changed for users

- Faculty & Mentors page removed from every portal. Admin > Teachers still creates and manages teacher accounts.
- "Academic Performance" is now "Marks".
- The old "Our Faculty" section is gone from the welcome page and its menu.

## 6. Not carried over from the original static project

- "My Goal and Dedication" box on the profile page (no database field exists for it).
- "Downloaded lectures" (offline files). Replaced by Saved Lectures (a bookmark list on the device).
- Static demo content. The portal shows empty states until real data is added. Test-only demo names (Meezan Alam and others) exist only in `tests/`.
- AI Tutor keeps its own legacy page; the live quiz screen keeps its original look (`css/quiz-frozen`).

## 7. Honest notes

- Pages were checked in a real browser against a local test backend at desktop and phone sizes (no sideways scrolling, no script errors on any of the 66 portal pages). I could not test against your live Firebase project.
- Font Awesome icons load from a CDN, so they appear on your devices; my preview had no internet and showed blank icon squares.
- Two older logic tests (attendance percentage, fee running totals) fail only because they assume a recent session start date. The test harness itself was updated for the new `portal` login parameter.
- Code is formatted VS Code style (4 spaces). In VS Code, "Format Document" on a file keeps this look.
