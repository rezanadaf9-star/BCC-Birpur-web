"use strict";
// No SDK access here. Unknown records are retained, including future collections.
const academic = new Set([
  "notes",
  "homework",
  "lectures",
  "answer_sheets",
  "notebooklm_resources",
  "quizzes",
  "quiz_sessions",
  "quiz_dirty",
  "quiz_boards",
  "class_boards",
  "quiz_totals",
  "exams",
  "exam_leaderboards",
  "gradesheets",
  "conduct",
  "super15_materials",
  "super15_members",
  "discussion_messages",
  "bcc_enotes_articles",
]);
const children = {
  users: [
    "attendance",
    "enrollments",
    "sessions",
    "notif_reads",
    "push_tokens",
    "result_acks",
  ],
  quizzes: ["questions", "attempts"],
  "quizzes/attempts": ["private_review"],
  exams: ["marks", "marks_audit"],
  lectures: ["comments"],
  bcc_enotes_articles: ["content"],
};
const roots = ["users", "login_ids", ...academic];
function selected(kind, id, record, targets) {
  switch (kind) {
    case "users":
      return targets.has(id) && record.role === targets.get(id);
    case "login_ids":
      return targets.has(record.uid);
    case "quizzes":
      return record.audience === "bcc";
    case "bcc_enotes_articles":
      return ["students", "draft"].includes(record.visibility);
    case "answer_sheets":
      return targets.get(record.student_id) === "student";
    case "super15_members":
      return targets.get(id) === "student";
    default:
      return academic.has(kind) && !quizRoots.has(kind);
  }
}
function selectedFile(name, targets) {
  const photo = /^student-photos\/([a-zA-Z0-9_-]+)\.jpg$/.exec(name);
  if (photo) return targets.has(photo[1]);
  const answer = /^answer-sheets\/([a-zA-Z0-9_-]+)\/[^/]+$/.exec(name);
  if (answer) return targets.get(answer[1]) === "student";
  // Public and restricted eNotes can share assets. Leave those for reference review.
  return /^bcc-content\/(?:notes|homework|super15|super15-uploads)\/.+/.test(
    name,
  );
}
function eligible(id, profile, auth, adminId) {
  return (
    id !== adminId &&
    ["teacher", "student"].includes(profile.role) &&
    auth?.uid === id &&
    auth.customClaims?.role === profile.role &&
    auth.customClaims.admin !== true
  );
}
module.exports = { roots, children, selected, selectedFile, eligible };

// These dependency groups are review-only unless separately approved.
// A missing legacy audience does not prove a quiz was private.
const { createHash } = require("node:crypto");
const hash = (text) => createHash("sha256").update(text).digest("hex");
const ownerPin =
  "84c08ee8667941a6579317eefb8b39f7e9df5a380830e1aa43b43c6096d27b47";
function ownerMatches(
  uid,
  account,
  profile,
  mapping,
  configuredEmail,
  pin = ownerPin,
) {
  return (
    hash(uid) === pin &&
    account?.uid === uid &&
    account.disabled === false &&
    account.customClaims?.role === "admin" &&
    profile?.role === "admin" &&
    profile.is_active === true &&
    !!account.email &&
    !!configuredEmail &&
    account.email.toLowerCase() === configuredEmail.toLowerCase() &&
    profile.login_id === account.email.toLowerCase() &&
    (mapping === undefined || mapping?.uid === uid)
  );
}

const reviewChildren = {
  ...children,
  users: [...children.users, "attendance_sessions", "cache"],
  meetings: ["participants", "invitees"],
};
const quizRoots = new Set([
  "quizzes",
  "quiz_packs",
  "quiz_boards",
  "quiz_sessions",
  "quiz_dirty",
  "quiz_totals",
  "class_boards",
]);
const references = {
  lecture: "lectures",
  note: "notes",
  homework: "homework",
  result: "exams",
  quiz: "quizzes",
  meeting: "meetings",
  announcement: "announcements",
};
const parts = (path, i) => path.split("/")[i];
const ids = (docs, root) =>
  [...docs.keys()]
    .filter((p) => p.startsWith(root + "/") && p.split("/").length === 2)
    .map((p) => parts(p, 1))
    .sort();
function classify(docs, targets) {
  const result = new Map();
  const quizzes = ids(docs, "quizzes");
  const entireClass = (n) =>
    quizzes.filter((id) => docs.get("quizzes/" + id).class_no === n);
  function quizGroup(id) {
    const q = docs.get("quizzes/" + id);
    if (!q) return "decision:orphan";
    if (q.audience === "public") return "preserve:public";
    return q.audience === "bcc"
      ? "candidate:enrolled"
      : "decision:legacy-quizzes";
  }
  for (const [path, row] of docs) {
    const keys = path.split("/"),
      [root, id, sub] = keys,
      parent = docs.get(root + "/" + id);
    let tag = "preserve:retained";
    if (keys.length > 2 && !docs.has(keys.slice(0, -2).join("/"))) {
      result.set(path, "decision:missing-parent");
      continue;
    }
    if (
      keys.length > 2 &&
      (roots.includes(root) || quizRoots.has(root) || root === "meetings")
    ) {
      const hierarchy = keys
        .slice(0, -2)
        .filter((_, i) => i % 2 === 0)
        .join("/");
      if (
        !Object.hasOwn(reviewChildren, hierarchy) ||
        !reviewChildren[hierarchy].includes(keys.at(-2))
      ) {
        result.set(path, "decision:unknown-child");
        continue;
      }
    }
    if (quizRoots.has(root)) {
      if (
        ["quiz_totals", "class_boards"].includes(root) ||
        (root === "quiz_dirty" && !row.quiz_id)
      ) {
        const group = entireClass(row.class_no).map(quizGroup);
        tag =
          group.length && group.every((g) => g === group[0])
            ? group[0]
            : "decision:shared-board";
      } else {
        const qid = ["quiz_sessions", "quiz_dirty"].includes(root)
          ? row.quiz_id
          : id;
        tag = quizGroup(qid);
        if (
          (row.quiz_id && row.quiz_id !== qid) ||
          (row.student_id && targets.get(row.student_id) !== "student")
        )
          tag = "decision:quiz-link";
      }
    } else if (root === "notifications") {
      const ref = references[row.kind];
      if (!ref || !docs.has(ref + "/" + row.ref_id))
        tag = "decision:notification-link";
      else if (ref === "quizzes") tag = quizGroup(row.ref_id);
      else if (ref === "meetings") tag = "decision:meeting";
      else if (ref !== "announcements") tag = "candidate:linked-notices";
    } else if (root === "meetings" || root === "meeting_rooms") {
      tag = "decision:meeting";
    } else if (root === "class_timetable" && targets.has(row.teacher_id)) {
      tag = "decision:unassign-teacher";
    } else if (root === "stats_cache") tag = "candidate:derived-cache";
    else if (
      ["attendance", "class_attendance_days", "attendance_reports"].includes(
        root,
      )
    ) {
      tag = "candidate:root-attendance";
      if (
        (root === "attendance_reports" &&
          targets.get(row.student_id) !== "student") ||
        (root === "attendance" &&
          Object.keys(row.marks || {}).some(
            (uid) => targets.get(uid) !== "student",
          ))
      )
        tag = "decision:shared-attendance";
    } else if (roots.includes(root) && selected(root, id, parent, targets)) {
      tag =
        root === "users" && ["attendance_sessions", "cache"].includes(sub)
          ? "candidate:student-children"
          : "candidate:original";
    }
    result.set(path, tag);
  }
  return result;
}

// Keep expanded groups outside the original allowlist. A decision blocks the entire run.
function gate(plan, approvals, archiveVerified) {
  const blocked = new Set();
  for (const tag of plan.values()) {
    if (
      tag.startsWith("decision:") ||
      (tag.startsWith("candidate:") &&
        tag !== "candidate:original" &&
        !approvals.has(tag))
    )
      blocked.add(tag);
  }
  if (!archiveVerified) blocked.add("receipt-archive");
  return [...blocked].sort();
}
function mode(args) {
  if (!args.length) return "preview";
  if (
    args.length === 2 &&
    args[0] === "--apply" &&
    /^[a-f0-9]{64}$/.test(args[1])
  )
    return "apply";
  throw Error("Invalid arguments");
}
function fingerprint(value) {
  return hash(
    JSON.stringify(value, (_, v) =>
      v && typeof v === "object" && !Array.isArray(v)
        ? Object.fromEntries(
            Object.keys(v)
              .sort()
              .map((k) => [k, v[k]]),
          )
        : v,
    ),
  );
}
function authorize(args, digest, blockers, confirmed) {
  if (mode(args) === "preview") return false;
  if (!confirmed || args[1] !== digest || blockers.length)
    throw Error("Reset blocked");
  return true;
}
async function stages(steps, report) {
  for (const [name, action] of steps) {
    report("starting", name);
    try {
      await action();
    } catch {
      report("uncertain", name);
      throw Error("Reconcile with backup before any retry");
    }
    report("confirmed", name);
  }
}
Object.assign(module.exports, {
  ownerMatches,
  classify,
  gate,
  mode,
  fingerprint,
  authorize,
  stages,
  ids,
});
