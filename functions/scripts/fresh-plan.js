"use strict";
const { FEATURES, JUNIOR_OFF, CLASSES, GRADES } = require("./defaults");
const { eligible } = require("./reset-scope");
const owner = "6HoY3tdryRh7gNrlxbgcKbmWCvH2";
function baseline(now) {
  const year = Number(now.slice(0, 4)) - (Number(now.slice(5, 7)) < 4 ? 1 : 0);
  const data = new Map();
  CLASSES.forEach(([no, label], i) =>
    data.set("classes/" + no, {
      class_no: no,
      label,
      sort_order: i + 1,
      is_active: [10, 12].includes(no),
      class_teacher_id: null,
      features: Object.fromEntries(
        FEATURES.map((k) => [k, no >= 9 || !JUNIOR_OFF.includes(k)]),
      ),
      created_at: now,
    }),
  );
  GRADES.forEach(([min_pct, max_pct, grade, remark], i) =>
    data.set("grade_rules/default-" + i, { min_pct, max_pct, grade, remark }),
  );
  data.set("academic_sessions/fresh-" + year, {
    label: year + "-" + String(year + 1).slice(-2),
    starts_on: year + "-04-01",
    ends_on: year + 1 + "-03-31",
    is_current: true,
  });
  for (const key of ["admission", "attendance_report", "receipt"])
    data.set("counters/" + key, { n: key === "receipt" ? 1000 : 0 });
  return data;
}
function plan(docs, accounts, files) {
  const keep = [],
    remove = [],
    targets = [];
  for (const [uid, u] of accounts) {
    if (uid === owner) continue;
    const p = docs.get("users/" + uid)?.data();
    if (
      !p ||
      !eligible(uid, p, u, owner) ||
      docs.get("login_ids/" + p.login_id)?.data().uid !== uid
    )
      throw Error("Account mismatch");
    targets.push(uid);
  }
  for (const p of docs.keys()) {
    const [root, id, child] = p.split("/");
    if (root === "users" && id === owner && (!child || child === "sessions"))
      keep.push(p);
    else {
      if (root === "users" && !targets.includes(id))
        throw Error("Unknown profile");
      remove.push(p);
    }
  }
  for (const name of files.keys()) {
    if (
      !/^(answer-sheets|student-photos|alumni-photos|bcc-content\/(fees|homework|notes)|bcc-enotes\/source|site-public\/(events|toppers))\//.test(
        name,
      )
    )
      throw Error("Unknown file");
  }
  return { keep, remove, targets };
}
module.exports = { baseline, plan, owner };
