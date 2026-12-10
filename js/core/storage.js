import * as FB from './firebase-client.js';
import { ref, getBlob, uploadBytes, uploadBytesResumable, deleteObject } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js';
const urls = new Map();
const pendingUrls = new Map();

/** Private images use authenticated byte downloads. */
export async function signed(path, seconds = 3600, bucket = 'bcc-content') {
    if (!path) return null;
    const key = FB.slot + ':' + bucket + '/' + path;
    const hit = urls.get(key);
    if (hit && hit.exp > Date.now()) return hit.url;
    if (hit) URL.revokeObjectURL(hit.url);
    if (pendingUrls.has(key)) return pendingUrls.get(key);
    const request = getBlob(ref(FB.storage, bucket + '/' + path))
        .then(blob => {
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
export function compressImage(file, max = 800, quality = .82) {
    return new Promise((res, rej) => {
        const img = new Image();
        img.onload = () => {
            const k = Math.min(1, max / Math.max(img.width, img.height));
            const c = document.createElement('canvas');
            c.width = img.width * k;
            c.height = img.height * k;
            c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
            c.toBlob(b => b ? res(b) : rej(new Error('Could not process the image.')), 'image/jpeg', quality);
        };
        img.onerror = () => rej(new Error('That file is not a valid image.'));
        img.src = URL.createObjectURL(file);
    });
}
/** Student / teacher profile photos. */
export async function photo(path) {
    if (!path) return null;
    const key = FB.slot + ':student-photos/' + path;
    if (pendingUrls.has(key)) return pendingUrls.get(key);
    const request = FB.call('readStudentPhoto', { photoPath: path })
        .then(image => image ? `data:${image.contentType};base64,${image.base64}` : null)
        .catch(() => null)
        .finally(() => pendingUrls.delete(key));
    pendingUrls.set(key, request);
    return request;
}
const extOf = f => (f.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '');
/** Upload a file; returns { path, ext }. Folder example: "answer-sheets/10". */
export async function upload(bucket, file, folder) {
    const ext = extOf(file),
          path = `${folder}/${crypto.randomUUID()}.${ext}`;
    await uploadBytes(ref(FB.storage, `${bucket}/${path}`), file, { contentType: file.type || undefined });
    return { path, ext };
}
export const removeFile = (bucket, path) => path ? deleteObject(ref(FB.storage, `${bucket}/${path}`)).catch(() => {}) : null;
/** Upload with a progress bar. onProgress(0..100). */
export async function uploadWithProgress(bucket, file, folder, onProgress) {
    const ext = extOf(file),
          path = `${folder}/${crypto.randomUUID()}.${ext}`;
    await new Promise((res, rej) => {
        const contentType = ext === 'docx' && bucket === 'bcc-content'
            ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
            : file.type || undefined;
        const t = uploadBytesResumable(ref(FB.storage, `${bucket}/${path}`), file, { contentType });
        t.on(
            'state_changed',
            s => onProgress?.(Math.round(s.bytesTransferred * 100 / s.totalBytes)),
            () => rej(new Error('Upload failed. Check your internet connection.')),
            res
        );
    });
    return { path, ext };
}
export function encodePhoto(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1]);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
    });
}
/** Upload a compressed JPEG through the private, server-managed photo writer. */
export async function uploadProfilePhoto(uid, blob) {
    return FB.call('uploadWebProfilePhoto', { user_id: uid, image_b64: await encodePhoto(blob) });
}
/** Private files (notes, homework): fetched through the SDK so the storage rules are checked every time. No shareable link is ever created. */
export function readStoredFile(path, bucket = 'bcc-content') {
    return getBlob(ref(FB.storage, bucket + '/' + path));
}
export async function fileBlobUrl(path, bucket = 'bcc-content') {
    return URL.createObjectURL(await readStoredFile(path, bucket));
}
