"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { protect, prefixes } = require("../../functions/lib/download-tokens");
const source = (path) =>
  fs.readFileSync(require.resolve("../../" + path), "utf8");

test("private-only token cleanup, preview, version conflict and idempotence", async () => {
  for (const prefix of prefixes) {
    let writes = 0,
      token = "synthetic";
    const file = {
      name: prefix + "sample",
      getMetadata: async () => [
        {
          generation: "10",
          metageneration: "2",
          metadata: { firebaseStorageDownloadTokens: token, keep: "yes" },
        },
      ],
      async setMetadata(patch, options) {
        assert.deepEqual(options, {
          ifGenerationMatch: "10",
          ifMetagenerationMatch: "2",
        });
        assert.deepEqual(patch, {
          metadata: { firebaseStorageDownloadTokens: null },
        });
        if (++writes === 1) throw { code: 412 };
        token = null;
      },
    };
    assert.equal(await protect(file), true);
    assert.equal(writes, 0);
    assert.equal(await protect(file, true), true);
    assert.equal(await protect(file, true), false);
    assert.equal(writes, 2);
  }
  for (const name of [
    "site-public/banner",
    "other/file",
    "bcc-content/notes-extra/file",
  ])
    assert.equal(await protect({ name }, true), false);
});
test("external shares only contain login ID, full local copy retained", async () => {
  for (const label of ["Student ID", "Login (email)"]) {
    let html, shared, copied;
    const buttons = {};
    const ctx = {
      esc: String,
      toast() {},
      navigator: {
        share: async (obj) => {
          shared = obj.text;
        },
        clipboard: {
          writeText: async (text) => {
            copied = text;
          },
        },
      },
      modal(markup) {
        html = markup;
        return { querySelector: (key) => (buttons[key] = {}) };
      },
    };
    vm.runInNewContext(
      source("js/shared/credentials.js")
        .replace(/^import .*$/m, "")
        .replace("export ", ""),
      ctx,
    );
    ctx.showCredentials("test", [
      [label, "example+id"],
      ["Password", "secret1"],
      ["New password", "secret2"],
      ["Other", "secret3"],
    ]);
    await buttons["[data-c]"].onclick();
    await buttons["[data-s]"].onclick();
    const url = new URL(html.match(/href="([^"]+)"/)[1]);
    assert.equal(url.searchParams.get("text"), shared);
    assert.match(shared, /example\+id/);
    assert.doesNotMatch(shared, /secret/);
    assert.match(copied, /secret1.*secret2/s);
  }
});
test("App Check initializes only once per named app and remains optional", () => {
  const apps = new Map();
  let calls = 0;
  const ctx = {
    CONFIG: {},
    getApps: () => [...apps.values()],
    initializeApp: (_, name) => apps.set(name, { name }).get(name),
    ReCaptchaV3Provider: class {},
    initializeAppCheck: (_, opts) => {
      assert.equal(opts.isTokenAutoRefreshEnabled, true);
      calls++;
    },
  };
  const code = source("js/core/firebase-client.js");
  vm.runInNewContext(
    "const checkedApps = new WeakSet();" +
      code.slice(code.indexOf("function open("), code.indexOf("/** Point")),
    ctx,
  );
  ctx.open("first");
  assert.equal(calls, 0);
  ctx.CONFIG.APP_CHECK_SITE_KEY = "synthetic";
  ctx.open("first");
  ctx.open("first");
  ctx.open("second");
  assert.equal(calls, 2);
});

test("admin password verification keeps legacy behavior until explicit secret cutover", async () => {
  const s = source("functions/lib/users.js");
  for (const enabled of [false, true]) {
    const env = {
      BCC_USE_AUTH_SECRET: String(enabled),
      WEB_API_KEY: "old",
      BCC_AUTH_API_KEY: "new",
      ALLOWED_ORIGINS: "https://example.org",
    };
    const ctx = {
      process: { env },
      callOpts: {},
      HttpsError: Error,
      fetch: async (url, opts) => {
        assert.equal(
          new URL(url).searchParams.get("key"),
          enabled ? "new" : "old",
        );
        assert.equal("Referer" in opts.headers, !enabled);
        return { ok: true };
      },
    };
    vm.runInNewContext(
      s.slice(
        s.indexOf("const dedicatedKey"),
        s.indexOf("async function nextAdmissionNo"),
      ),
      ctx,
    );
    assert.ok(await ctx.verifyAdminPassword("a@example.org", "test"));
    if (enabled) {
      delete env.BCC_AUTH_API_KEY;
      await assert.rejects(ctx.verifyAdminPassword("a@example.org", "test"));
    }
  }
});

test("publication verifies file signatures and rejects false MIME claims", async () => {
  const { validUpload } = require("../../functions/lib/upload-header");
  for (const [ext, contentType, hex] of [
    ["pdf", "application/pdf", "255044462d"],
    ["png", "image/png", "89504e470d0a1a0a"],
    ["jpg", "image/jpeg", "ffd8ff"],
  ]) {
    const meta = { size: 50, contentType };
    const file = { download: async () => [Buffer.from(hex, "hex")] };
    assert.equal(await validUpload(file, meta, ext), true);
    assert.equal(await validUpload(file, { ...meta, contentType: "text/html" }, ext), false);
    assert.equal(await validUpload({ download: async () => [Buffer.from("<html>")] }, meta, ext), false);
  }
});

test("App Check provider errors do not block the account slot", () => {
  const app = { name: "main" };
  const ctx = {
    CONFIG: { APP_CHECK_SITE_KEY: "synthetic" },
    getApps: () => [app],
    ReCaptchaV3Provider: class {},
    initializeAppCheck: () => { throw new Error("provider unavailable"); },
    console: { warn() {} },
  };
  const code = source("js/core/firebase-client.js");
  vm.runInNewContext("const checkedApps = new WeakSet();" +
    code.slice(code.indexOf("function open("), code.indexOf("/** Point")), ctx);
  assert.equal(ctx.open("main"), app);
});
