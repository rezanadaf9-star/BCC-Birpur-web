# Phase 2 reset inventory — preparation only

No Firebase inventory, backup or deletion has been run. This is a source-based scope. The local source archive cannot restore production data.

| Group | Proposed handling |
|---|---|
| Auth and users | Only students and teachers with matching UID, profile role, custom claims and login mapping. Include their sessions, attendance, enrollment, notification reads, push tokens and result acknowledgements. |
| Academic | Notes, homework, lectures/comments, notebook resources, targeted answer sheets, exams, marks/history, gradesheets, conduct, exam boards, discussion, Super 15 materials and targeted memberships. |
| Quizzes | Enrolled-only quizzes with questions, attempts, private reviews and packs. Clear enrolled quiz sessions, totals, dirty markers and boards. Retain public quizzes and their packs. |
| eNotes | Student-only articles and drafts with body documents. Keep public articles. Hold all eNotes Storage objects for reference review. |
| Storage | Target-account photos, student answer sheets, private notes, homework and Super 15 folders including staged uploads. Preserve site-public, alumni, fee QR, admin photos and unknown files. |
| Retain | All administrators, parents, linked parent records, billing and receipt data, audit history, current academic session, classes, subjects, schedules, settings, public website, Auth configuration, rules and unrelated counters. |
| Review separately | Orphaned subcollections, unlinked accounts or login reservations, announcements, notifications, meetings, stale statistics, parent links, shared eNotes assets, historical financial records, object versions and retained backups. These can contain personal information. |
| Admission | Only counters/admission.n becomes zero at the end. Next allocation is BCC/YY/0001. Failed registration after allocation can consume a number. Leave counters/receipt unchanged. |

## Gates before any production run

1. Obtain separate approval to inventory. Isolate a staging copy first and test recovery. Verify the expected project and administrator UID independently. The script is pinned to the BCC project and bucket and rejects emulator variables. Use a separate isolated test harness for a future end-to-end rehearsal.
2. With read-only credentials and BCC_KEEP_ADMIN_UID set securely, the no-argument mode of functions/scripts/reset-data.js inventories counts and computes a fingerprint. Listing can incur charges. Do not post output publicly. No list of real records is stored here.
3. Review every category and retained data above. Reconcile admin mappings, legacy profiles, public dependencies, pending jobs and orphaned records. Inventory nested data separately for retained or missing parents. Unknown nested collections under selected records stop preparation.
4. Before any write, require final written authorization, encrypted recoverable Firestore, Auth (including claims and password recovery material) and Storage backups, and a proven restore. Pause admissions, logins, other writers and scheduled tasks. Repeat the preview under maintenance. Any unexpected counts block the operation.
5. Write mode requires an explicit apply argument, exact reviewed SHA-256 fingerprint, verified administrator UID, exact project acknowledgement and backup/maintenance attestation. Attestation is an operator declaration, not automatic verification. A fingerprint is a drift check, not access control. Keep write credentials separate and temporary.
6. Cross-service deletion is not atomic. It removes selected Auth accounts, then version-checked objects and documents, then checks the administrator and updates admission numbering last. A failure can leave partial state. Stop and reconcile against the restore point. Never automatically retry.
7. Verify admin login, retained configuration, public pages, receipts, deleted private data, stale links, login reservations and the counter before reopening. Test first admission in staging so production number 0001 stays available.
