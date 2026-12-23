"use strict";
// readContentFile: the ONLY way a browser reads private files (notes, homework, answer sheets, Super 15 material, fee QR, alumni previews).
// Storage Rules deny every direct client read of these paths; this function re-checks everything from trusted Firestore data on EVERY request:
//   signed in -> session claim valid -> account exists and is active -> session not revoked -> role -> class / ownership / membership -> path belongs to that scope.
// Nothing is taken from the browser except the Storage path being asked for (and, for large files, which part of it).
//
// Size: a callable answers with JSON, so bytes travel as base64 (+33%). Cloud Run functions (2nd gen) allow a 32 MB non-streaming response
// (10 MB on 1st gen / possibly lower in new regions), and a 15 MB file would be ~20 MB of JSON held in memory several times over.
// So files are served in CHUNK-byte pieces (4 MiB -> ~5.6 MB per reply): every piece is authorised again, well under any limit, retryable on its own,
// and a 15 MB file is four small requests. The browser stitches the pieces together (js/core/storage.js).
const { onCall } = require("./safe-call");
const {
  admin,
  db,
  HttpsError,
  callOpts,
  throttle,
  requireSession,
  assignedClasses,
  validSessionId,
} = require("./common");

const CHUNK = 4 * 1024 * 1024;
const MAX_FILE = 15 * 1024 * 1024;
const TYPES = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  doc: "application/msword",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  json: "application/json",
};
// Every readable path shape. Anything else is refused before any lookup.
const NOTE_FILE =
  /^bcc-content\/(notes|homework)\/(-?\d{1,2})\/([A-Za-z0-9_-]{1,100})\.(pdf|jpg|jpeg|png|docx|docx\.json)$/;
const FEE_FILE =
  /^bcc-content\/fees\/([A-Za-z0-9_-]{1,100}\.(?:jpg|jpeg|png|webp|gif|avif))$/;
const SUPER15_FILE =
  /^bcc-content\/super15\/([A-Za-z0-9_-]{1,100}\.(?:pdf|jpg|jpeg|png|doc|docx|xls|xlsx|ppt|pptx))$/;
const ANSWER_SHEET =
  /^answer-sheets\/([A-Za-z0-9_-]{1,128})\/([A-Za-z0-9_-]{1,100}\.(?:pdf|jpg|jpeg|png))$/;
const ALUMNI_PHOTO =
  /^alumni-photos\/(?:p\/)?[A-Za-z0-9_-]{1,128}\.(?:jpeg|jpg|png|gif|webp|avif)$/;

const denied = () =>
  new HttpsError("permission-denied", "This file is unavailable.", {
    reason: "file_denied",
  });
const bad = (message) => new HttpsError("invalid-argument", message);
const validClass = (n) => Number.isInteger(n) && n >= -3 && n <= 12;

/** Decide whether `me` (verified by requireSession: active account, unrevoked session, role matches the profile) may read `path`. Throws denied() otherwise. */
async function authorise(me, path) {
  let m;
  if ((m = NOTE_FILE.exec(path))) {
    const type = m[1];
    const classNo = Number(m[2]);
    if (!validClass(classNo)) throw denied();
    if (me.role === "admin") return;
    if (me.role === "teacher") {
      if (!assignedClasses(me.profile).includes(classNo)) throw denied(); // live assignments, not the login-time token
      return;
    }
    if (me.role !== "student") throw denied();
    const own = me.profile.student && me.profile.student.class_no;
    if (!Number.isInteger(own) || own !== classNo) throw denied();
    const cls = await db.doc(`classes/${classNo}`).get();
    if (!cls.exists || cls.get(`features.${type}`) !== true) throw denied();
    // the object must belong to published content of that class (a Word preview file maps to its .docx record)
    const recorded =
      m[4] === "docx.json"
        ? `${type}/${m[2]}/${m[3]}.docx`
        : `${type}/${m[2]}/${m[3]}.${m[4]}`;
    const rec = await db
      .collection(type)
      .where("class_no", "==", classNo)
      .where("file_path", "==", recorded)
      .limit(1)
      .get();
    if (rec.empty) throw denied();
    return;
  }
  if (FEE_FILE.test(path)) return; // fee QR: any active signed-in account (students, parents, staff), exactly as the old rule
  if (SUPER15_FILE.test(path)) {
    if (me.role === "admin") return;
    if (me.role === "teacher") {
      if (
        me.profile.teacher &&
        me.profile.teacher.super15 &&
        me.profile.teacher.super15.read_materials === true
      )
        return;
      throw denied();
    }
    const member = await db.doc(`super15_members/${me.uid}`).get();
    if (member.exists && member.get("is_active") === true) return;
    throw denied();
  }
  if ((m = ANSWER_SHEET.exec(path))) {
    const studentId = m[1];
    if (me.role === "admin" || me.uid === studentId) return;
    if (me.role === "parent") {
      const kids = me.profile.parent && me.profile.parent.children;
      if (Array.isArray(kids) && kids.includes(studentId)) return;
      throw denied();
    }
    if (me.role === "teacher") {
      const owner = await db.doc(`users/${studentId}`).get();
      const classNo =
        owner.exists && owner.get("role") === "student"
          ? owner.get("student.class_no")
          : null;
      const classes = assignedClasses(me.profile);
      if (!classes.includes(classNo)) throw denied();
      // A transferred student's former class may differ from the current roster.
      const sheets = await db.collection("answer_sheets")
        .where("file_path", "==", studentId + "/" + m[2]).limit(2).get();
      if (!sheets.empty && sheets.docs.every((sheet) =>
        sheet.get("student_id") === studentId && classes.includes(sheet.get("class_no"))))
        return;
    }
    throw denied();
  }
  if (ALUMNI_PHOTO.test(path)) {
    if (me.role === "admin") return;
    throw denied();
  }
  throw denied();
}

exports.readContentFile = onCall(
  { ...callOpts, memory: "512MiB", concurrency: 8, timeoutSeconds: 60 },
  async (request) => {
    const data = request.data || {};
    if (
      typeof data.path !== "string" ||
      data.path.length > 300 ||
      data.path.includes("..")
    )
      throw bad("A valid file path is required.");
    // requireSession: authenticated, valid bsid claim, profile exists and is_active, role in the token matches the profile, session not revoked.
    if (request.auth && !validSessionId(request.auth.token.bsid))
      throw new HttpsError("unauthenticated", "Please sign in again.");
    const me = await requireSession(request);
    throttle(me.uid, "content-chunks", 180, 60000);
    const offset = data.offset === undefined ? 0 : data.offset;
    if (!Number.isInteger(offset) || offset < 0)
      throw bad("Invalid file position.");
    if (
      data.generation !== undefined &&
      !/^\d{1,20}$/.test(String(data.generation))
    )
      throw bad("Invalid file version.");

    await authorise(me, data.path);

    const bucket = admin.storage().bucket();
    let meta;
    try {
      [meta] = await bucket
        .file(
          data.path,
          data.generation ? { generation: String(data.generation) } : undefined,
        )
        .getMetadata();
    } catch (e) {
      if (Number(e && e.code) === 404)
        throw new HttpsError(
          "not-found",
          "This file is missing. Please ask your teacher to upload it again.",
          { reason: "file_missing" },
        );
      console.error("readContentFile: metadata failed", e && e.code);
      throw new HttpsError(
        "unavailable",
        "The file could not be loaded. Please try again.",
        { reason: "busy" },
      );
    }
    const size = Number(meta.size);
    if (!Number.isFinite(size) || size < 0 || size > MAX_FILE)
      throw new HttpsError(
        "failed-precondition",
        "This file is too large to open here.",
        { reason: "file_too_large" },
      );
    const ext = data.path.endsWith(".docx.json")
      ? "json"
      : data.path.split(".").pop().toLowerCase();
    const contentType = TYPES[ext] || "application/octet-stream";
    const generation = String(meta.generation || "");
    if (size === 0)
      return {
        contentType,
        size,
        offset: 0,
        length: 0,
        done: true,
        generation,
        base64: "",
      };
    if (offset >= size) throw bad("Invalid file position.");
    const end = Math.min(offset + CHUNK, size) - 1;
    let bytes;
    try {
      [bytes] = await bucket
        .file(data.path, generation ? { generation } : undefined)
        .download({ start: offset, end });
    } catch (e) {
      if (Number(e && e.code) === 404)
        throw new HttpsError(
          "not-found",
          "This file is missing. Please ask your teacher to upload it again.",
          { reason: "file_missing" },
        );
      console.error("readContentFile: download failed", e && e.code);
      throw new HttpsError(
        "unavailable",
        "The file could not be loaded. Please try again.",
        { reason: "busy" },
      );
    }
    if (bytes.length !== end - offset + 1)
      throw new HttpsError(
        "unavailable",
        "The file could not be loaded. Please try again.",
        { reason: "busy" },
      );
    return {
      contentType,
      size,
      offset,
      length: bytes.length,
      done: end + 1 >= size,
      generation,
      base64: bytes.toString("base64"),
    };
  },
);

exports.CHUNK = CHUNK;
exports.authorise = authorise;
