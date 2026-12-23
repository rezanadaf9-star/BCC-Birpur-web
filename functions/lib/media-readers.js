"use strict";

const { randomUUID } = require("node:crypto");
const { onCall } = require("./safe-call");
const {
  admin,
  db,
  HttpsError,
  callOpts,
  requireSession,
  currentClassAccess,
  validSessionId,
  bad,
} = require("./common");

const legacyImage = /^bcc-enotes\/images\/[0-9a-f-]{36}\.(?:png|jpg|gif|webp)$/;
const stagedImage =
  /^bcc-enotes\/private-images\/([0-9a-f-]{36})\/[0-9a-f-]{36}\.(?:png|jpg|gif|webp)$/;
const imageTypes = [
  "image/webp",
  "image/gif",
  "image/jpeg",
  "image/png",
  "image/avif",
];
const denied = () =>
  new HttpsError("permission-denied", "This image is unavailable.");

function imagePaths(blocks) {
  const paths = new Set();
  function visit(items) {
    for (const block of Array.isArray(items) ? items : []) {
      if (block?.type === "image" && typeof block.path === "string")
        paths.add(block.path);
      if (block?.type === "wordTable") {
        for (const row of block.rows || [])
          for (const cell of row.cells || []) visit(cell.blocks);
      }
    }
  }
  visit(blocks);
  return paths;
}

async function bytesFor(path, max) {
  const bucket = admin.storage().bucket();
  try {
    const [metadata] = await bucket.file(path).getMetadata();
    const size = Number(metadata.size);
    if (
      !(size > 0 && size <= max) ||
      !imageTypes.includes(metadata.contentType)
    )
      return null;
    const [buffer] = await bucket
      .file(path, { generation: metadata.generation })
      .download();
    return buffer.length === size
      ? { contentType: metadata.contentType, base64: buffer.toString("base64") }
      : null;
  } catch (error) {
    if (Number(error?.code) === 404) return null;
    throw new HttpsError("unavailable", "This image could not be loaded.");
  }
}

function jpegBytes(data) {
  const limit = 1024 * 1024;
  if (
    typeof data !== "string" ||
    data.length > Math.ceil(limit / 3) * 4 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(data)
  )
    throw bad("Use a JPEG image under 1 MB.");
  const bytes = Buffer.from(data, "base64");
  if (
    bytes.length < 4 ||
    bytes.length >= limit ||
    bytes[0] !== 255 ||
    bytes[1] !== 216 ||
    bytes.at(-2) !== 255 ||
    bytes.at(-1) !== 217
  )
    throw bad("Use a JPEG image under 1 MB.");
  return bytes;
}

exports.uploadAlumniPhoto = onCall(callOpts, async (request) => {
  await requireSession(request, ["admin"]);
  const path = `p/${randomUUID()}.jpg`;
  await admin
    .storage()
    .bucket()
    .file(`alumni-photos/${path}`)
    .save(jpegBytes(request.data?.image_b64), {
      resumable: false,
      metadata: {
        contentType: "image/jpeg",
        cacheControl: "private, no-store",
      },
    });
  return { path };
});

exports.readAlumniPhoto = onCall(callOpts, async (request) => {
  const me = await requireSession(request, ["admin", "student"]);
  const id = request.data?.id;
  if (!validSessionId(id)) throw denied();
  const record = await db.doc(`alumni/${id}`).get();
  if (
    !record.exists ||
    (me.role !== "admin" && record.get("is_published") !== true)
  )
    throw denied();
  if (me.role === "student") {
    // Matches the existing portal feature gate, with the class taken from the live profile.
    const classNo = me.profile.student?.class_no;
    if (
      !Number.isInteger(classNo) ||
      (await db.doc(`classes/${classNo}`).get()).get("features.alumni") !== true
    )
      throw denied();
  }
  const path = record.get("photo_path");
  if (
    typeof path !== "string" ||
    !/^(?:p\/)?[A-Za-z0-9_-]{1,128}\.(?:jpeg|jpg|png|gif|webp|avif)$/.test(path)
  )
    return null;
  return bytesFor(`alumni-photos/${path}`, 1024 * 1024);
});

exports.readEnoteImage = onCall(callOpts, async (request) => {
  const { path, id, preview } = request.data || {};
  if (
    typeof path !== "string" ||
    !(legacyImage.test(path) || stagedImage.test(path))
  )
    throw denied();
  if (validSessionId(id)) {
    const ref = db.doc(`bcc_enotes_articles/${id}`);
    const [article, content] = await db.getAll(
      ref,
      ref.collection("content").doc("body"),
    );
    if (article.exists && imagePaths(content.get("blocks")).has(path)) {
      if (article.get("visibility") !== "public") {
        const me = await requireSession(request, [
          "student",
          "teacher",
          "admin",
        ]);
        const cls = article.get("class_no");
        const studentAllowed =
          me.role === "student" &&
          article.get("visibility") === "students" &&
          me.profile.student?.class_no === cls;
        if (!studentAllowed && !currentClassAccess(me, cls)) throw denied();
      }
      return bytesFor(path, 6 * 1024 * 1024);
    }
  }
  const staged = stagedImage.exec(path);
  if (preview !== true || !staged) throw denied();
  const me = await requireSession(request, ["teacher", "admin"]);
  const draft = await db.doc(`bcc_enotes_imports/${staged[1]}`).get();
  if (
    !draft.exists ||
    draft.get("article_id") ||
    !draft.get("paths")?.includes(path) ||
    (me.role !== "admin" &&
      (draft.get("owner_uid") !== me.uid ||
        !currentClassAccess(me, draft.get("class_no"))))
  )
    throw denied();
  return bytesFor(path, 6 * 1024 * 1024);
});

exports.imagePaths = imagePaths;
exports.legacyImage = legacyImage;
exports.stagedImage = stagedImage;

exports.jpegBytes = jpegBytes;
