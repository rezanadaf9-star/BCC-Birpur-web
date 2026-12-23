"use strict";
// Synthetic data only. Never import the reset entry point.
const test = require("node:test");
const assert = require("node:assert/strict");
const {
  roots,
  children,
  selected,
  selectedFile,
  eligible,
} = require("../../functions/scripts/reset-scope");
const targets = new Map([
  ["s", "student"],
  ["t", "teacher"],
]);
test("administrator, parent, missing and mismatched claims are protected", () => {
  const account = (uid, role) => ({ uid, customClaims: { role } });
  for (const role of ["admin", "parent", "unknown"])
    assert.ok(!eligible("other", { role }, account("other", role), "a"));
  for (const [id, role] of targets) {
    assert.ok(eligible(id, { role }, account(id, role), "a"));
    assert.ok(!eligible(id, { role }, account(id, role), id));
    assert.ok(!eligible(id, { role }, account(id, "admin"), "a"));
    assert.ok(!eligible(id, { role }, null, "a"));
  }
});
test("scope excludes public, unrelated, admin and financial data", () => {
  for (const kind of [
    "audit_log",
    "fee_payments",
    "fee_invoices",
    "app_settings",
    "classes",
    "subjects",
    "academic_sessions",
    "site_hero",
    "counters",
    "future",
  ])
    assert.ok(!roots.includes(kind) && !selected(kind, "s", {}, targets));
  assert.ok(!selected("login_ids", "s", { uid: "a" }, targets));
  assert.ok(!selected("quizzes", "x", { audience: "public" }, targets));
  assert.ok(selected("quizzes", "x", { audience: "bcc" }, targets));
  assert.ok(
    !selected("bcc_enotes_articles", "x", { visibility: "public" }, targets),
  );
  assert.ok(children["quizzes/attempts"].includes("private_review"));
  for (const path of [
    "site-public/a",
    "student-photos/a.jpg",
    "bcc-content/fees/qr.png",
    "bcc-enotes/private-images/i/a",
    "answer-sheets/a/x",
    "alumni-photos/x",
  ])
    assert.ok(!selectedFile(path, targets));
  for (const path of [
    "student-photos/t.jpg",
    "answer-sheets/s/x",
    "bcc-content/notes/10/a.pdf",
  ])
    assert.ok(selectedFile(path, targets));
});
