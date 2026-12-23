"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { baseline, plan, owner } = require("../../functions/scripts/fresh-plan");
test("preserve Admin sessions and reject unexpected accounts or uploads", () => {
  const docs = new Map([
    ["users/" + owner, {}],
    ["users/" + owner + "/sessions/s", {}],
  ]);
  const accounts = new Map([[owner, { uid: owner }]]);
  const files = new Map([["bcc-content/fees/qr", {}]]);
  for (const role of ["student", "teacher"]) {
    accounts.set(role, { uid: role, customClaims: { role } });
    docs.set("users/" + role, { data: () => ({ role, login_id: role }) });
    docs.set("login_ids/" + role, { data: () => ({ uid: role }) });
    docs.set("users/" + role + "/cache/x", {});
  }
  docs.set("quizzes/q/attempts/a/private_review/r", {});
  const result = plan(docs, accounts, files);
  assert.deepEqual(result.targets, ["student", "teacher"]);
  assert.equal(result.keep.length, 2);
  assert.equal(result.remove.length, 7);
  assert.throws(() => plan(docs, accounts, new Map([["infra/x", {}]])));
  accounts.get("student").customClaims.role = "admin";
  assert.throws(() => plan(docs, accounts, files));
});
test("April rollover and clean defaults", () => {
  for (const date of ["2026-04-01", "2027-03-31"]) {
    const seed = baseline(date);
    assert.equal(seed.size, 26);
    assert.equal(
      seed.get("academic_sessions/fresh-2026").ends_on,
      "2027-03-31",
    );
    assert.equal(seed.get("classes/-3").label, "Nursery");
    assert.equal(seed.get("classes/12").features.lectures, true);
    assert.equal(seed.get("counters/receipt").n, 1000);
  }
});
