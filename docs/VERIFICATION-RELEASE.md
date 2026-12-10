# BCC release verification

## UI and offline logic

- Chromium at 1440, 980, 390 and 320 px verified the restored homepage, campus gallery, Study Notes link, Continue pulse, input validation, duplicate-submit prevention, failure recovery, Escape, focus return and reduced motion. Sign-in was a controlled promise in this check.
- A synthetic browser backend also verified student, teacher and administrator sign-in, the student drawer, attendance with the feature on and off, Board Results, Timetable, Answer Sheets, Announcements, fullscreen profile dialog, saved theme switching and Super 15 conversation.
- The business-logic suite passed 61 of 61 checks using synthetic records. The login suite passed 29 of 29. The attendance test fixture uses a stable date and an explicit one-day test range.
- The Hosting preparation check found the homepage and public assets. The generated folder omitted the diagnostic, rules, configuration and backend source. Local HTTP returned 404 for the diagnostic and Hosting configuration.
- The Functions runtime dependency audit reported zero known advisories after updating a transitive package. The portal development tools report separately because they are absent from Hosting and the Functions runtime. Browser CDN dependencies are outside npm audit coverage.

- The Firebase Emulator Suite passed 61 Firestore and Storage rule checks using an isolated demo project. It covered role, class assignment, ownership and registered-session access. The restoration passed 19 Authentication and Functions emulator tests, including public and student Board Results field filtering. The emulator used local Node 24. The Functions deployment target remains Node 22.
- A synthetic DOCX passed conversion for English, Hindi and Urdu text. A non-DOCX sample was refused. This check did not cover multilingual pagination or all Word formatting.
- The developer-tool dependency audit reported advisories at checkout. No broad Firebase CLI downgrade or major update was applied. These developer tools are outside release Hosting and Functions runtime.

## Performance observations

The repository load harness used the real handler code with the project's in-memory Firestore substitute. Each cohort followed synthetic login, dashboard, attendance, report-card and quiz workflows. It did not contact a Firebase project.

| Students | Workflows with operation errors | Quiz leaderboard rows |
|---|---:|---:|
| 1,000 | 0 | 1,000 |
| 2,500 | 0 | 2,500 |
| 5,000 | 0 | 2,500 |

The leaderboard uses the existing 2,500-row display cap. The number of underlying attempts is separate from that cap. The workload generated approximately 1,604 simulated reads per student, mostly dashboard and attendance work. This is a staging performance priority. The simulation does not establish production throughput, latency, cost, network behavior or Firestore transaction contention.
