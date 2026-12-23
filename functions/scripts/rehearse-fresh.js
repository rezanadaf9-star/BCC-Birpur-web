"use strict";
// Restore into private process memory only. No SDK, logging of records or disk output.
const { plan, baseline, owner } = require("./fresh-plan");
const folder = "../../bcc-reset-backup-2026-12-19T09-21-25-077Z/";
require(folder + "check.cjs");
const read = require(folder + "verify.cjs");
const assert = require("node:assert/strict");
function fields(obj = {}) {
  return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, value(v)]));
}
function value(v) {
  if (v.mapValue) return fields(v.mapValue.fields);
  if (v.arrayValue) return (v.arrayValue.values || []).map(value);
  if ("integerValue" in v) return Number(v.integerValue);
  return Object.values(v)[0];
}
const docs = new Map(
  read("exact").documents.map((d) => {
    const data = fields(d.fields);
    return [d.name.split("/documents/")[1], { data: () => data }];
  }),
);
const accounts = new Map(
  read("auth").users.map((u) => [
    u.localId,
    { ...u, uid: u.localId, customClaims: JSON.parse(u.customAttributes) },
  ]),
);
const files = new Map(
  read("storage").objects.map((o) => [
    o.name,
    Buffer.from(o.bytesBase64, "base64"),
  ]),
);
const { targets, keep, remove } = plan(docs, accounts, files);
assert.deepEqual(
  [targets.length, keep.length, remove.length, files.size],
  [8, 17, 380, 53],
);
for (const p of remove) docs.delete(p);
for (const id of targets) accounts.delete(id);
for (const name of files.keys()) files.delete(name);
for (const [p, d] of baseline("2026-12-19")) docs.set(p, { data: () => d });
assert.ok(
  accounts.size === 1 &&
    accounts.has(owner) &&
    docs.get("users/" + owner).data().is_active,
);
assert.ok(
  docs.size === 43 &&
    !files.size &&
    docs.get("academic_sessions/fresh-2026").data().is_current,
);
assert.equal(
  [...docs.keys()].filter((p) => p.startsWith("classes/")).length,
  15,
);
console.log("Offline restoration and reset rehearsal passed");
