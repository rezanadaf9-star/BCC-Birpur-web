"use strict";

const fs = require("node:fs");
const path = require("node:path");
const publicFiles = require("./hosting-files.json");

const root = path.resolve(__dirname, "..");
const destination = path.join(root, "hosting-dist");
const realRoot = fs.realpathSync(root);

// Only the public reCAPTCHA v3 site key belongs in the browser build.
const siteKey = process.env.BCC_APP_CHECK_SITE_KEY?.trim();
const config = fs.readFileSync(path.join(root, "js/config.js"), "utf8");
const placeholder = 'APP_CHECK_SITE_KEY: ""';
if (
  siteKey &&
  (!/^[A-Za-z0-9_-]{20,128}$/.test(siteKey) || !config.includes(placeholder))
) {
  throw new Error(
    "Check BCC_APP_CHECK_SITE_KEY and the empty site-key slot in js/config.js.",
  );
}

fs.rmSync(destination, { recursive: true, force: true });
fs.mkdirSync(destination);
for (const file of publicFiles) {
  const source = path.join(root, file);
  const target = path.join(destination, file);
  if (
    !fs.realpathSync(source).startsWith(realRoot + path.sep) ||
    !target.startsWith(destination + path.sep) ||
    !fs.lstatSync(source).isFile()
  ) {
    throw new Error("Invalid Hosting path: " + file);
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  if (file === "js/config.js" && siteKey) {
    fs.writeFileSync(
      target,
      config.replace(
        placeholder,
        "APP_CHECK_SITE_KEY: " + JSON.stringify(siteKey),
      ),
    );
  } else fs.copyFileSync(source, target);
}
console.log(`Prepared ${publicFiles.length} Hosting assets in hosting-dist.`);
