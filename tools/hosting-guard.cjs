"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const publicDir = /^(admin|student|teacher|print|js|css|images|assets|bcc-assets|bcc-enotes)\//;
const permitted = /\.(html|js|css|jpg|png|webp|ico|wav|webmanifest|xml|txt)$/;
const privateName = /signature|backup|credential|service[-_]?account|private[-_]?key|\.env|\.pem|\.key|\.jks|\.p12|\.bak|\.zip|\.tar/i;
const sensitive = /-----BEGIN [A-Z ]*PRIVATE KEY-----|["']type["']\s*:\s*["']service_account["']|(?:recaptcha[_-]?secret(?:[_-]?key)?|private_key|client_secret|refresh_token|BCC_AUTH_API_KEY)["']?\s*[:=]\s*["'][^"']+["']|gh[pousr]_[\w]{30,}/i;

function validate(root, files) {
  if (new Set(files).size !== files.length || !files.includes("js/config.js") ||
      !files.includes("index.html")) throw new Error("Incomplete or duplicate Hosting manifest.");
  const signature = path.join(root, "functions/private-assets/principal-signature.png");
  const digest = bytes => createHash("sha256").update(bytes).digest("hex");
  const signatureHash = fs.existsSync(signature) ? digest(fs.readFileSync(signature)) : null;
  for (const file of files) {
    if (!permitted.test(file) || (file !== "js/shared/credentials.js" && privateName.test(file)) || file.includes("\\") ||
        file.split("/").some(part => !part || part.startsWith(".")) ||
        (file.includes("/") && !publicDir.test(file))) throw new Error("Forbidden Hosting path.");
    const source = path.join(root, file);
    if (fs.realpathSync(source) !== path.join(fs.realpathSync(root), file) ||
        !fs.lstatSync(source).isFile()) throw new Error("Unsafe Hosting source.");
    const bytes = fs.readFileSync(source);
    if (!bytes.length || digest(bytes) === signatureHash || sensitive.test(bytes.toString("latin1")))
      throw new Error("Empty or sensitive Hosting source: " + file);
  }
}
module.exports = { validate };
