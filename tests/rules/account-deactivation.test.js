"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const { randomUUID } = require("node:crypto");
const {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} = require("@firebase/rules-unit-testing");
const {
  doc,
  getDocFromServer,
  setDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
} = require("firebase/firestore");
const { getBytes, ref, uploadBytes } = require("firebase/storage");

describe("Account deactivation authorization", () => {
  let env;
  const session = "device";
  const child = "step3-child";
  const files = {
    notes: "bcc-content/notes/10/step3.pdf",
    homework: "bcc-content/homework/10/step3.pdf",
    answer: `answer-sheets/${child}/step3.pdf`,
    super15: "bcc-content/super15/step3.pdf",
    fees: "bcc-content/fees/step3-qr.jpg",
    alumni: "alumni-photos/step3.jpg",
  };
  const fixtures = {
    student: {
      claims: { classNo: 10 },
      reads: [files.notes, files.homework, files.super15, files.fees],
      write: "student-photos/step3-student.jpg",
      type: "image/jpeg",
    },
    teacher: {
      claims: { classes: [10] },
      reads: [files.answer, files.notes, files.homework, files.super15],
      write: `answer-sheets/${child}/`,
      type: "application/pdf",
    },
    admin: {
      claims: {},
      reads: [files.super15, files.alumni],
      write: "bcc-content/super15-uploads/step3-admin/",
      type: "application/pdf",
    },
    parent: {
      claims: { children: [child] },
      reads: [files.answer, files.fees],
    },
  };
  const id = (role) => `step3-${role}`;
  const localDoc = (context, path) => doc(context.firestore(), path);
  const user = (role, uid = id(role)) =>
    env.authenticatedContext(uid, {
      role,
      bsid: session,
      ...fixtures[role].claims,
    });
  const read = (context, path) => getDocFromServer(localDoc(context, path));
  const download = (context, path) => getBytes(ref(context.storage(), path));
  const bytes = new Uint8Array([1]);
  const upload = (context, path, contentType) =>
    uploadBytes(ref(context.storage(), path), bytes, { contentType });

  before(async () => {
    env = await initializeTestEnvironment({
      projectId: "demo-bcc-hardening",
      firestore: {
        rules: fs.readFileSync("firestore.rules", "utf8"),
        host: "127.0.0.1",
        port: 8180,
      },
      storage: {
        rules: fs.readFileSync("storage.rules", "utf8"),
        host: "127.0.0.1",
        port: 9199,
      },
    });
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async (ctx) => {
      const batch = writeBatch(ctx.firestore());
      batch.set(localDoc(ctx, `users/${child}`), {
        role: "student",
        is_active: true,
        student: { class_no: 10 },
      });
      batch.set(localDoc(ctx, "classes/10"), { features: { notes: true } });
      batch.set(localDoc(ctx, `super15_members/${id("student")}`), {
        is_active: true,
      });
      for (const role of Object.keys(fixtures)) {
        batch.set(localDoc(ctx, `users/${id(role)}`), {
          role,
          is_active: true,
          storage_session_ids: [session],
          ...(role === "teacher"
            ? {
                teacher: {
                  super15: { read_materials: true },
                  assignments: [{ class_no: 10 }],
                  assigned_class_nos: [10],
                },
              }
            : {}),
        });
        batch.set(localDoc(ctx, `users/${id(role)}/sessions/${session}`), {
          revoked_at: null,
        });
      }
      await batch.commit();
      for (const path of Object.values(files)) {
        await upload(
          ctx,
          path,
          path.endsWith(".jpg") ? "image/jpeg" : "application/pdf",
        );
      }
    });
  });

  after(async () => {
    await env?.cleanup();
  });

  for (const [role, fixture] of Object.entries(fixtures)) {
    it(`allows active ${role} private reads and legitimate writes, then denies them while the session remains unrevoked`, async () => {
      const account = `users/${id(role)}`;
      const context = user(role);
      const status = `${account}/sessions/${session}`;
      const receipt = (label) =>
        localDoc(context, `${account}/notif_reads/${label}`);
      const uploadPath = () =>
        fixture.write.endsWith("/")
          ? `${fixture.write}${randomUUID()}.pdf`
          : fixture.write;
      await assertSucceeds(read(context, account));
      await assertSucceeds(
        setDoc(receipt("read-active"), { read_at: "today" }),
      );
      for (const path of fixture.reads)
        await assertFails(download(context, path)); // direct reads are closed; readContentFile serves them (tests/local/content-files.test.js)
      if (fixture.write)
        await assertSucceeds(upload(context, uploadPath(), fixture.type));
      else {
        await assertFails(
          upload(
            context,
            `answer-sheets/${child}/parent.pdf`,
            "application/pdf",
          ),
        );
        await assertFails(download(context, files.alumni));
      }
      await env.withSecurityRulesDisabled((ctx) =>
        updateDoc(localDoc(ctx, account), { is_active: false }),
      );
      await assertFails(read(context, account));
      await assertFails(
        setDoc(receipt("write-inactive"), { read_at: "today" }),
      );
      for (const path of fixture.reads)
        await assertFails(download(context, path));
      if (fixture.write)
        await assertFails(upload(context, uploadPath(), fixture.type));
      const state = await assertSucceeds(read(context, status));
      assert.equal(state.get("revoked_at"), null);
    });
  }

  it("denies missing profiles, missing and malformed activity, and a role mismatch", async () => {
    const uid = "step3-invalid";
    const context = user("student", uid);
    const account = `users/${uid}`;
    const status = `${account}/sessions/${session}`;
    for (const profile of [
      null,
      { role: "student" },
      { role: "student", is_active: "true" },
      { role: "teacher", is_active: true },
    ]) {
      await env.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(localDoc(ctx, status), { revoked_at: null });
        if (profile)
          await setDoc(localDoc(ctx, account), {
            ...profile,
            storage_session_ids: [session],
          });
        else await deleteDoc(localDoc(ctx, account));
      });
      await assertFails(read(context, "classes/10"));
      await assertFails(download(context, files.notes));
      await assertSucceeds(read(context, status));
    }
  });

  it("denies revoked sessions, including file access that uses the profile and a resource lookup", async () => {
    const uid = id("student");
    const context = user("student");
    await env.withSecurityRulesDisabled(async (ctx) => {
      const batch = writeBatch(ctx.firestore());
      batch.update(localDoc(ctx, `users/${uid}`), {
        is_active: true,
        storage_session_ids: [session],
      });
      batch.update(localDoc(ctx, `users/${uid}/sessions/${session}`), {
        revoked_at: null,
      });
      await batch.commit();
    });
    await assertSucceeds(read(context, "classes/10"));
    await assertFails(download(context, files.notes));
    await assertFails(download(context, files.super15)); // Direct browser reads are always blocked.
    await assertFails(
      updateDoc(localDoc(context, `users/${uid}`), { storage_session_ids: [] }),
    );
    await env.withSecurityRulesDisabled(async (ctx) => {
      const batch = writeBatch(ctx.firestore());
      batch.update(localDoc(ctx, `users/${uid}`), { storage_session_ids: [] });
      batch.update(localDoc(ctx, `users/${uid}/sessions/${session}`), {
        revoked_at: "2026-12-10T12:00:00Z",
      });
      await batch.commit();
    });
    await assertFails(read(context, "classes/10"));
    await assertFails(download(context, files.notes));
    await assertFails(download(context, files.super15));
    await assertSucceeds(read(context, `users/${uid}/sessions/${session}`));
  });
});
