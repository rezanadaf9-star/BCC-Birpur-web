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

// Preflight the complete manifest before replacing the previous local build.
require("./hosting-guard.cjs").validate(root, publicFiles);
if (!config.includes('appId: "1:927417717695:web:2b97fc8e05d5f491cec70a"') ||
    !config.includes(placeholder)) throw new Error("Unexpected Web App Check configuration.");
if (process.env.BCC_REQUIRE_APP_CHECK_SITE_KEY === "true" && !siteKey)
  throw new Error("A registered public Web site key is required for this build.");
if (siteKey && [process.env.RECAPTCHA_SECRET_KEY, process.env.RECAPTCHA_SECRET,
    process.env.BCC_AUTH_API_KEY, process.env.WEB_API_KEY].includes(siteKey))
  throw new Error("A server credential cannot be used as the public site key.");
console.log(siteKey ? "Web App Check site key supplied." : "Web App Check inactive: no public site key.");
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
