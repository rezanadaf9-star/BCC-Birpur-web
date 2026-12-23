"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { spawnSync } = require("node:child_process");
const { validate } = require("../../tools/hosting-guard.cjs");
const root = path.resolve(__dirname, "../..");
const base = ["index.html", "js/config.js"];

test("public manifest rejects private paths and traversal", () => {
  for (const file of [".env", "assets/../index.html", "service-account.json",
    "functions/index.js", "assets/principal-signature.png", "backup.zip", "tests/local/run.js"])
    assert.throws(() => validate(root, [...base, file]), /Forbidden/);
  validate(root, require("../../tools/hosting-files.json"));
});

test("synthetic Hosting and signature preflight in a new private directory", () => {
  const dir = fs.mkdtempSync(path.join(root, ".build-test-"));
  try {
    for (const folder of ["tools", "js", "functions"]) fs.mkdirSync(path.join(dir, folder));
    for (const name of ["prepare-hosting.cjs", "hosting-guard.cjs", "provision-signature.cjs"])
      fs.copyFileSync(path.join(root, "tools", name), path.join(dir, "tools", name));
    fs.writeFileSync(path.join(dir, "tools/hosting-files.json"), JSON.stringify(base));
    fs.copyFileSync(path.join(root, "js/config.js"), path.join(dir, "js/config.js"));
    const index = path.join(dir, "index.html");
    fs.writeFileSync(index, "<title>test</title>");
    const run = (tool, env, input = "") => spawnSync(process.execPath, [path.join(dir, "tools", tool + ".cjs")],
      { input, cwd: dir, env: { NODE_OPTIONS: process.env.NODE_OPTIONS || "", ...env } }).status;
    const key = "synthetic-public-key-1234567890";
    const build = env => run("prepare-hosting", env);
    assert.notEqual(build({ BCC_REQUIRE_APP_CHECK_SITE_KEY: "true" }), 0);
    assert.notEqual(build({ BCC_APP_CHECK_SITE_KEY: "malformed" }), 0);
    assert.notEqual(build({ BCC_APP_CHECK_SITE_KEY: key, RECAPTCHA_SECRET_KEY: key }), 0);
    assert.equal(build({ BCC_APP_CHECK_SITE_KEY: key }), 0);
    assert.ok(fs.readFileSync(path.join(dir, "hosting-dist/js/config.js"), "utf8").includes(key));
    fs.writeFileSync(index, 'client_secret = "synthetic"');
    assert.notEqual(build({}), 0);
    const bytes = Buffer.from("89504e470d0a1a0a1234", "hex");
    const creds = {
      BCC_SIGNATURE_SHA256: createHash("sha256").update(bytes).digest("hex") };
    assert.notEqual(run("provision-signature", {}), 0);
    assert.notEqual(run("provision-signature", creds, Buffer.alloc(128)), 0);
    assert.equal(run("provision-signature", creds, bytes), 0);
    assert.notEqual(run("provision-signature", creds, bytes), 0);
    fs.writeFileSync(index, bytes);
    assert.notEqual(build({}), 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
