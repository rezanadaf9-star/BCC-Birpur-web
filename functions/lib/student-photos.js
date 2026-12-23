"use strict";

const { onCall } = require("firebase-functions/v2/https");
const { admin, db, callOpts, HttpsError } = require("./common");

const photoName = /^([A-Za-z0-9_-]{1,128})\.jpg$/;
const sessionId = /^[A-Za-z0-9_-]{1,128}$/;
const imageTypes = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
]);
const maxBytes = 1024 * 1024;
const validClass = (value) =>
  Number.isInteger(value) && value >= -3 && value <= 12 && value !== 0;
const denied = () =>
  new HttpsError("permission-denied", "This profile photo is unavailable.");

function canRead(requester, owner, ownPhoto) {
  if (!owner) return false;
  if (owner.role !== "student") {
    // Staff can still display their own profile picture from the shared photo folder.
    return (
      ownPhoto &&
      ["teacher", "admin"].includes(requester.role) &&
      requester.role === owner.role
    );
  }
  const classNo = owner.student?.class_no;
  if (!validClass(classNo)) return false;
  if (requester.role === "admin") return true;
  if (requester.role === "teacher") {
    const assignments = requester.teacher?.assignments;
    return (
      Array.isArray(assignments) &&
      assignments.some((assignment) => assignment?.class_no === classNo)
    );
  }
  return (
    requester.role === "student" && requester.student?.class_no === classNo
  );
}

exports.readStudentPhoto = onCall(callOpts, async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Please sign in.");
  const sid = request.auth.token.bsid;
  if (typeof sid !== "string" || !sessionId.test(sid)) throw denied();

  const data = request.data;
  const match =
    typeof data?.photoPath === "string" && photoName.exec(data.photoPath);
  if (!match || Object.keys(data).length !== 1) {
    throw new HttpsError(
      "invalid-argument",
      "A valid profile photo name is required.",
    );
  }

  const uid = request.auth.uid;
  const ownerId = match[1];
  const requesterRef = db.doc(`users/${uid}`);
  const [requesterSnapshot, sessionSnapshot] = await db.getAll(
    requesterRef,
    requesterRef.collection("sessions").doc(sid),
  );
  const requester = requesterSnapshot.data();
  if (
    requester?.is_active !== true ||
    requester.role !== request.auth.token.role ||
    !sessionSnapshot.exists ||
    sessionSnapshot.get("revoked_at") !== null
  )
    throw denied();

  const ownPhoto = ownerId === uid;
  const owner = ownPhoto
    ? requester
    : (await db.doc(`users/${ownerId}`).get()).data();
  if (!canRead(requester, owner, ownPhoto)) throw denied();

  const bucket = admin.storage().bucket();
  const path = `student-photos/${ownerId}.jpg`;
  try {
    const [metadata] = await bucket.file(path).getMetadata();
    const size = Number(metadata.size);
    if (!imageTypes.has(metadata.contentType) || !(size > 0 && size < maxBytes))
      return null;
    const [bytes] = await bucket
      .file(path, { generation: metadata.generation })
      .download();
    if (bytes.length !== size) return null;
    return {
      contentType: metadata.contentType,
      base64: bytes.toString("base64"),
    };
  } catch (error) {
    if (Number(error?.code) === 404) return null;
    throw new HttpsError("unavailable", "Could not load the profile photo.");
  }
});
