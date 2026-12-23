"use strict";
// Pure access rules for private Storage files (no Firebase imports, so they are unit-tested in plain Node).
// `me` is the verified caller: { uid, role, profile }, where role and profile come from Firestore (never from token claims).

const SAFE_NAME = "[A-Za-z0-9][A-Za-z0-9._-]{0,119}";
const validClass = (n) => Number.isInteger(n) && n >= -3 && n <= 12 && n !== 0;

/** Turns the (bucket, path) the browser asks for into a checked target, or null when it is not a file this function may serve. */
function parseTarget(bucket, path) {
  if (
    typeof bucket !== "string" ||
    typeof path !== "string" ||
    path.length > 300 ||
    path.includes("..") ||
    path.includes("//")
  )
    return null;
  let m;
  if (bucket === "bcc-content") {
    if (
      (m = new RegExp(`^(notes|homework)/(-?\\d{1,2})/(${SAFE_NAME})$`).exec(
        path,
      ))
    ) {
      const classNo = Number(m[2]);
      if (
        !validClass(classNo) ||
        !/\.(pdf|jpe?g|png|docx|docx\.json)$/i.test(m[3])
      )
        return null;
      return {
        area: m[1],
        classNo,
        object: `bcc-content/${path}`,
        filePath: path.replace(/\.json$/i, ""),
      };
    }
    if ((m = new RegExp(`^fees/(${SAFE_NAME})$`).exec(path)))
      return { area: "fees", object: `bcc-content/${path}` };
    if ((m = new RegExp(`^super15/(${SAFE_NAME})$`).exec(path)))
      return { area: "super15", object: `bcc-content/${path}` };
    return null;
  }
  if (
    bucket === "answer-sheets" &&
    (m = new RegExp(`^([A-Za-z0-9_-]{1,128})/(${SAFE_NAME})$`).exec(path))
  )
    return {
      area: "answer-sheets",
      studentId: m[1],
      object: `answer-sheets/${path}`,
    };
  return null;
}

const teacherClasses = (profile) => {
  const a = profile && profile.teacher && profile.teacher.assignments;
  return Array.isArray(a)
    ? a.map((x) => x && x.class_no).filter(validClass)
    : [];
};

/**
 * ctx holds facts the caller already read from Firestore:
 *   notesEnabled (classes/{n}.features.notes), contentClassNo (class_no of the published notes/homework document for this file, or null),
 *   studentClassNo (class_no of the answer-sheet owner), super15Member (super15_members/{uid}.is_active).
 */
function canRead(me, target, ctx = {}) {
  if (!me || !target) return false;
  const { role, profile = {} } = me;
  switch (target.area) {
    case "notes":
    case "homework": {
      // The file must belong to a published item of the SAME class as its folder (no orphan or mislabelled uploads).
      if (ctx.contentClassNo !== target.classNo) return false;
      if (role === "admin") return true;
      if (role === "teacher")
        return teacherClasses(profile).includes(target.classNo);
      if (role === "student")
        return (
          Number(profile.student && profile.student.class_no) ===
            target.classNo &&
          (target.area === "homework" || ctx.notesEnabled === true)
        );
      return false;
    }
    case "fees":
      return ["student", "teacher", "admin", "parent"].includes(role);
    case "answer-sheets":
      if (role === "admin") return true;
      if (role === "student") return me.uid === target.studentId;
      if (role === "parent")
        return (
          Array.isArray(profile.parent && profile.parent.children) &&
          profile.parent.children.includes(target.studentId)
        );
      if (role === "teacher")
        return (
          validClass(ctx.studentClassNo) &&
          teacherClasses(profile).includes(ctx.studentClassNo)
        );
      return false;
    case "super15":
      if (role === "admin") return true;
      if (role === "teacher")
        return !!(
          profile.teacher &&
          profile.teacher.super15 &&
          profile.teacher.super15.read_materials === true
        );
      return ctx.super15Member === true;
    default:
      return false;
  }
}

module.exports = { parseTarget, canRead, teacherClasses, validClass };
