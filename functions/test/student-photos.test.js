// Synthetic photo authorization through the Authentication, Functions, Firestore and Storage emulators.
const assert = require("node:assert/strict");
const admin = require("firebase-admin");
const project = "demo-bcc-hardening";
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST;
const storageHost =
  process.env.FIREBASE_STORAGE_EMULATOR_HOST ||
  process.env.STORAGE_EMULATOR_HOST;
const local = (host) => /^127\.0\.0\.1:\d+$/.test(host || "");
assert.ok(
  local(authHost) && local(firestoreHost) && local(storageHost),
  "Local Auth, Firestore and Storage emulators are required",
);
assert.equal(
  process.env.GCLOUD_PROJECT,
  project,
  "Only the BCC demo project is permitted",
);

const app = admin.initializeApp(
  { projectId: project, storageBucket: project + ".appspot.com" },
  "photo-tests",
);
const db = app.firestore();
const auth = app.auth();
const bucket = app.storage().bucket();
const authUrl = `http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=x`;
const functionUrl = `http://127.0.0.1:5001/${project}/asia-south1/readStudentPhoto`;
const password = "SyntheticOnly!1";
const photo = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aE3sAAAAASUVORK5CYII=",
  "base64",
);
const sid = "phase12-session";

async function account(
  tag,
  profile,
  claims = {},
  session = { revoked_at: null },
) {
  const uid = `phase12-${tag}`;
  const email = `${uid}@example.test`;
  await auth.createUser({ uid, email, password });
  await auth.setCustomUserClaims(uid, { bsid: sid, ...claims });
  await db.doc(`users/${uid}`).set({ is_active: true, ...profile });
  if (session) await db.doc(`users/${uid}/sessions/${sid}`).set(session);
  const response = await fetch(authUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  assert.equal(response.status, 200, "Synthetic Auth emulator sign-in failed");
  const { idToken } = await response.json();
  assert.ok(idToken);
  return { uid, token: idToken, file: `${uid}.jpg` };
}

async function request(actor, data) {
  const response = await fetch(functionUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(actor ? { Authorization: `Bearer ${actor.token}` } : {}),
    },
    body: JSON.stringify({ data }),
  });
  const body = await response.json();
  return { status: response.status, body };
}
async function allows(actor, owner) {
  const { status, body } = await request(actor, { photoPath: owner.file });
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual(body.result, {
    contentType: "image/png",
    base64: photo.toString("base64"),
  });
}
async function denies(actor, data, status = 403, code = "PERMISSION_DENIED") {
  const result = await request(actor, data);
  assert.equal(result.status, status, JSON.stringify(result.body));
  assert.equal(result.body.error.status, code);
  assert.equal(result.body.result, undefined);
}

describe("Student photo authorization", () => {
  let owner,
    peer,
    other,
    assigned,
    unassigned,
    administrator,
    inactive,
    revoked,
    missingSession,
    invalidClass;
  const student = (classNo) => ({
    role: "student",
    student: { class_no: classNo },
  });
  before(async () => {
    [
      owner,
      peer,
      other,
      assigned,
      unassigned,
      administrator,
      inactive,
      revoked,
      missingSession,
      invalidClass,
    ] = await Promise.all([
      account("owner", student(10), { role: "student", classNo: 10 }),
      account("peer", student(10), { role: "student", classNo: 11 }),
      account("other", student(12), { role: "admin", classNo: 10 }),
      account(
        "assigned",
        { role: "teacher", teacher: { assignments: [{ class_no: 10 }] } },
        { role: "teacher", classes: [12] },
      ),
      account(
        "unassigned",
        { role: "teacher", teacher: { assignments: [{ class_no: 12 }] } },
        { role: "teacher", classes: [10] },
      ),
      account("admin", { role: "admin" }, { role: "admin" }),
      account("inactive", student(10), { role: "student" }),
      account("revoked", student(10), { role: "student" }),
      account("no-session", student(10), { role: "student" }, null),
      account("invalid-class", student("10"), { role: "student", classNo: 10 }),
    ]);
    await Promise.all(
      [owner, other, invalidClass].map((profile) =>
        bucket
          .file(`student-photos/${profile.file}`)
          .save(photo, { contentType: "image/png", resumable: false }),
      ),
    );
  });
  after(async () => {
    await app.delete();
  });

  it("allows an active student to read their own photo", () =>
    allows(owner, owner));
  it("allows a same-class student using the stored class", () =>
    allows(peer, owner));
  it("denies another-class student even when the token carries a different class and role", () =>
    denies(other, { photoPath: owner.file }));
  it("allows an assigned teacher using the stored assignments", () =>
    allows(assigned, owner));
  it("denies an unassigned teacher despite an outdated assignment claim", () =>
    denies(unassigned, { photoPath: owner.file }));
  it("allows an active authoritative administrator to read photos in both classes", async () => {
    await allows(administrator, owner);
    await allows(administrator, other);
  });
  it("denies unauthenticated reads", () =>
    denies(null, { photoPath: owner.file }, 401, "UNAUTHENTICATED"));
  it("denies an inactive student while their previously authorized session remains registered", async () => {
    await allows(inactive, owner);
    await db.doc(`users/${inactive.uid}`).update({ is_active: false });
    await denies(inactive, { photoPath: owner.file });
  });
  it("denies a student after revoking their previously authorized session", async () => {
    await allows(revoked, owner);
    await db
      .doc(`users/${revoked.uid}/sessions/${sid}`)
      .update({ revoked_at: "2026-01-15T00:00:00Z" });
    await denies(revoked, { photoPath: owner.file });
  });
  it("denies access with a missing session record", () =>
    denies(missingSession, { photoPath: owner.file }));
  it("denies a read when the owner record does not exist", () =>
    denies(administrator, { photoPath: "phase12-no-owner.jpg" }));
  it("denies a read when the owner class is invalid", () =>
    denies(administrator, { photoPath: invalidClass.file }));
  it("rejects class, role and owner overrides in request data", () =>
    denies(
      other,
      { photoPath: owner.file, classNo: 10, role: "admin", ownerId: other.uid },
      400,
      "INVALID_ARGUMENT",
    ));
  it("rejects photo selectors that include a folder path", () =>
    denies(
      owner,
      { photoPath: `student-photos/${owner.file}` },
      400,
      "INVALID_ARGUMENT",
    ));
});
