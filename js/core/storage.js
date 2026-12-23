import { tracked } from "../shared/feedback.js";
import * as FB from "./firebase-client.js";
import {
  ref,
  uploadBytes,
  uploadBytesResumable,
  deleteObject,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js";
const urls = new Map();
const pendingUrls = new Map();

/** Private images (fee QR, alumni previews): read through the authorised server reader, cached as short-lived object URLs. */
export async function signed(path, seconds = 3600, bucket = "bcc-content") {
  if (!path) return null;
  const key = FB.slot + ":" + bucket + "/" + path;
  const hit = urls.get(key);
  if (hit && hit.exp > Date.now()) return hit.url;
  if (hit) URL.revokeObjectURL(hit.url);
  if (pendingUrls.has(key)) return pendingUrls.get(key);
  const request = readStoredFile(path, bucket)
    .then((blob) => {
      const url = URL.createObjectURL(blob);
      urls.set(key, { url, exp: Date.now() + seconds * 1000 });
      return url;
    })
    .catch(() => null)
    .finally(() => pendingUrls.delete(key));
  pendingUrls.set(key, request);
  return request;
}

/** Compress an image in the browser before upload (max 800px, JPEG). */
export function compressImage(file, max = 800, quality = 0.82) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = img.width * k;
      c.height = img.height * k;
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      c.toBlob(
        (b) => (b ? res(b) : rej(new Error("Could not process the image."))),
        "image/jpeg",
        quality,
      );
    };
    img.onerror = () => rej(new Error("That file is not a valid image."));
    img.src = URL.createObjectURL(file);
  });
}
/** Student / teacher profile photos. */
export async function photo(path) {
  if (!path) return null;
  const key = FB.slot + ":student-photos/" + path;
  if (pendingUrls.has(key)) return pendingUrls.get(key);
  const request = FB.call("readStudentPhoto", { photoPath: path })
    .then((image) =>
      image ? `data:${image.contentType};base64,${image.base64}` : null,
    )
    .catch(() => null)
    .finally(() => pendingUrls.delete(key));
  pendingUrls.set(key, request);
  return request;
}
const extOf = (f) =>
  (f.name.split(".").pop() || "bin").toLowerCase().replace(/[^a-z0-9]/g, "");
/** Upload a file; returns { path, ext }. Folder example: "answer-sheets/10". */
async function uploadRaw(bucket, file, folder) {
  const ext = extOf(file),
    path = `${folder}/${crypto.randomUUID()}.${ext}`;
  await uploadBytes(ref(FB.storage, `${bucket}/${path}`), file, {
    contentType: file.type || undefined,
  });
  return { path, ext };
}
export const removeFile = (bucket, path) =>
  path
    ? deleteObject(ref(FB.storage, `${bucket}/${path}`)).catch(() => {})
    : null;
/** Upload with a progress bar. onProgress(0..100). */
async function uploadWithProgressRaw(bucket, file, folder, onProgress) {
  const ext = extOf(file),
    path = `${folder}/${crypto.randomUUID()}.${ext}`;
  await new Promise((res, rej) => {
    const contentType =
      ext === "docx" && bucket === "bcc-content"
        ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        : file.type || undefined;
    const t = uploadBytesResumable(ref(FB.storage, `${bucket}/${path}`), file, {
      contentType,
    });
    t.on(
      "state_changed",
      (s) =>
        onProgress?.(Math.round((s.bytesTransferred * 100) / s.totalBytes)),
      () => rej(new Error("Upload failed. Check your internet connection.")),
      res,
    );
  });
  return { path, ext };
}
export function encodePhoto(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
/** Upload a compressed JPEG through the private, server-managed photo writer. */
export async function uploadProfilePhoto(uid, blob) {
  return FB.call("uploadWebProfilePhoto", {
    user_id: uid,
    image_b64: await encodePhoto(blob),
  });
}
// ---- private file reads -------------------------------------------------------------------------------------------------
// Storage Rules no longer allow the browser to read these files directly. Every read goes through the readContentFile Cloud Function, which
// re-checks the account, the login session, the role and the class on every request. Big files arrive in 4 MiB pieces (see functions/lib/private-files.js).
const PIECE_TIMEOUT = 30_000;
const fileError = (code, message) =>
  Object.assign(new Error(message), { code, userMessage: message });
/** Turn a callable failure into the storage-style code the viewers already understand, plus a message that matches the real cause. */
function fileFailure(e) {
  const code = String((e && e.code) || ""),
    reason = (e && e.details && e.details.reason) || "";
  if (code === "functions/not-found" || reason === "file_missing")
    return fileError(
      "storage/object-not-found",
      "This file is missing from storage. Please ask your teacher to upload it again.",
    );
  if (code === "functions/permission-denied")
    return fileError(
      "storage/unauthorized",
      "You do not have permission to open this file.",
    );
  if (code === "functions/unauthenticated")
    return fileError(
      "storage/unauthenticated",
      "Your login session is no longer valid. Please sign in again.",
    );
  if (e && e.noResponse)
    return fileError(
      "storage/network",
      "The file could not be loaded. Check your internet connection and try again.",
    );
  if (code === "functions/deadline-exceeded")
    return fileError(
      "storage/timeout",
      "The server took too long to send this file. Please try again.",
    );
  return fileError(
    "storage/unknown",
    "The file server is busy or had a problem. Please try again in a moment.",
  );
}
const TRANSIENT = [
  "functions/unavailable",
  "functions/deadline-exceeded",
  "functions/aborted",
  "functions/internal",
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function readPiece(full, offset, generation) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await FB.call(
        "readContentFile",
        generation
          ? { path: full, offset, generation }
          : { path: full, offset },
        { timeout: PIECE_TIMEOUT },
      );
    } catch (e) {
      const transient = e && (e.noResponse || TRANSIENT.includes(e.code));
      if (!transient || attempt >= 2) throw fileFailure(e); // permission, session and missing-file answers are final: never retried
      await sleep(600 * (attempt + 1));
    }
  }
}
const toBytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
/** Private files (notes, homework, answer sheets...): fetched through the authorised reader, never through a shareable link. */
export async function readStoredFile(path, bucket = "bcc-content") {
  const full = bucket + "/" + path;
  const parts = [];
  let offset = 0,
    generation,
    type = "application/octet-stream",
    size = Infinity;
  for (let guard = 0; offset < size && guard < 8; guard++) {
    const r = await readPiece(full, offset, generation);
    if (!r || typeof r.base64 !== "string" || r.offset !== offset)
      throw fileError(
        "storage/unknown",
        "The file could not be loaded. Please try again.",
      );
    generation = r.generation;
    type = r.contentType || type;
    size = r.size;
    if (r.length) parts.push(toBytes(r.base64));
    offset += r.length;
    if (r.done) break;
  }
  if (offset !== size)
    throw fileError(
      "storage/unknown",
      "The file could not be loaded completely. Please try again.",
    );
  return new Blob(parts, { type });
}
export async function fileBlobUrl(path, bucket = "bcc-content") {
  return URL.createObjectURL(await readStoredFile(path, bucket));
}

export const upload = tracked(uploadRaw);

export const uploadWithProgress = tracked(uploadWithProgressRaw);
