# BCC fresh reset, 19 December 2026

The one-time production reset superseded the partial maintenance preview in BCC-reset-inventory.md. Do not replay it. The script requires the private snapshot, matching production inventory and an exclusive journal. The partial maintenance tools are for a different scope.

After other edits stopped, the verified inventory was 390 documents, nine accounts and 50 objects. The original authenticated backup contained 397 documents, nine accounts and 53 objects. Three objects were already absent. The transaction removed or replaced 373 old records including quiz dependencies, fee data, legacy content and nested records. It preserved the Admin profile and 16 sessions and installed 26 fresh defaults. Auth and Storage cleanup followed. Verification found 43 documents, one unchanged Admin and zero live uploads.

## Private recovery set

Keep the original backup, its separate recovery key, the current encrypted supplement and the maintenance journal together in the recovery inventory. Keep key custody separate. The supplement depends on the original for Storage bytes and Auth hash configuration. Use Node 22 and the archive reader in fresh-reset.js with the original recovery key, AES-256-GCM, first 12 bytes IV, next 16 bytes tag, associated data fresh, then V8 deserialize the authenticated plaintext. Document entries contain relative paths, Firestore wire fields and original update times. The ordered targets and objects correspond to zero-based journal entries. Reconcile live state before recovery. Restore only into isolation for testing. The offline rehearsal exercises in-memory reconstruction of the original snapshot, not a managed Firebase import.
