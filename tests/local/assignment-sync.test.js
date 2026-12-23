"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { db, authApi } = require("./fake-firebase").install();
const { adminUsers } = require("../../functions/lib/users");
const { currentClassAccess, requireSession } = require("../../functions/lib/common");

for (const failing of ["revokeRefreshTokens", "setCustomUserClaims"]) {
  test("assignment stays closed to stale sessions if " + failing + " fails", async () => {
    const teacher = db.doc("users/staff");
    const old = teacher.collection("sessions").doc("old");
    await db.doc("users/admin").set({ is_active: true, role: "admin" });
    await db.doc("users/admin/sessions/owner").set({ revoked_at: null });
    await teacher.set({ role: "teacher", is_active: true, storage_session_ids: ["old"],
      teacher: { assignments: [{ class_no: 10 }], assigned_class_nos: [10] } });
    await old.set({ revoked_at: null });
    authApi.revokeRefreshTokens = authApi.setCustomUserClaims = async () => {};
    authApi[failing] = async () => { throw new Error("synthetic Auth failure"); };
    await assert.rejects(adminUsers({
      auth: { uid: "admin", token: { role: "admin", bsid: "owner" } },
      data: { action: "set-teacher-classes", user_id: "staff", assignments: [{ class_no: 12 }] }
    }), { code: "unavailable" });
    const profile = (await teacher.get()).data();
    assert.deepEqual(profile.storage_session_ids, []);
    assert.deepEqual(profile.teacher.assigned_class_nos, [12]);
    assert.ok((await old.get()).get("revoked_at"));
    const token = { role: "teacher", classes: [10], bsid: "old" };
    assert.equal(currentClassAccess({ role: "teacher", token, profile }, 10), false);
    await assert.rejects(requireSession({ auth: { uid: "staff", token } }), { code: "unauthenticated" });
    const audit = await db.collection("audit_log").where("action", "==", "teacher_auth_sync_failed").get();
    assert.ok(audit.docs.length);
  });
}
