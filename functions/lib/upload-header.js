"use strict";

// Only for immutable, create-only PDF and image uploads. Header checks do not scan for malware.
const formats = {
  pdf: ["application/pdf", "255044462d"],
  jpg: ["image/jpeg", "ffd8ff"],
  jpeg: ["image/jpeg", "ffd8ff"],
  png: ["image/png", "89504e470d0a1a0a"],
};
async function validUpload(file, meta, ext) {
  const format = formats[ext];
  if (!Array.isArray(format) || meta.contentType !== format[0]) return false;
  const signature = Buffer.from(format[1], "hex");
  if (!Number.isSafeInteger(Number(meta.size)) || Number(meta.size) < signature.length) return false;
  const [header] = await file.download({ start: 0, end: signature.length - 1, validation: false });
  return header.subarray(0, signature.length).equals(signature);
}
module.exports = { validUpload };
