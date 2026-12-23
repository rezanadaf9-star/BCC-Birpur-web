"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { ownerMatches } = require("./reset-scope");
const admin = require("firebase-admin");
const projectId = "brilliant-coaching-centr-ef15b";
const owner = "6HoY3tdryRh7gNrlxbgcKbmWCvH2";
const root = path.resolve(__dirname, "../..");
const folder = path.join(root, "bcc-reset-backup-2026-12-19T09-21-25-077Z");
const check = (ok, reason) => {
  if (!ok) throw Object.assign(Error(reason), { safe: true });
};
async function inventory(db) {
  const docs = new Map();
  let collections = await db.listCollections();
  while (collections.length) {
    const refs = (
      await Promise.all(collections.map((c) => c.listDocuments()))
    ).flat();
    collections = [];
    for (let i = 0; i < refs.length; i += 80) {
      const group = refs.slice(i, i + 80);
      for (const snap of await db.getAll(...group)) {
        if (snap.exists) docs.set(snap.ref.path, snap);
      }
      collections.push(
        ...(await Promise.all(group.map((r) => r.listCollections()))).flat(),
      );
    }
  }
  return docs;
}
async function scan() {
  check(
    !Object.keys(process.env).some((k) => k.endsWith("_EMULATOR_HOST")),
    "Mixed targets",
  );
  require(path.join(folder, "check.cjs"));
  const read = require(path.join(folder, "verify.cjs"));
  admin.initializeApp({
    projectId,
    storageBucket: projectId + ".firebasestorage.app",
  });
  const db = admin.firestore(),
    auth = admin.auth(),
    bucket = admin.storage().bucket();
  const accounts = new Map(),
    files = new Map();
  let token;
  do {
    const page = await auth.listUsers(1000, token);
    for (const u of page.users) accounts.set(u.uid, u);
    token = page.pageToken;
  } while (token);
  for await (const f of bucket.getFilesStream()) files.set(f.name, f.metadata);
  const docs = await inventory(db);
  const email = fs
    .readFileSync(path.join(root, "js/config.js"), "utf8")
    .match(/ADMIN_EMAIL:\s*"([^"]+)"/)[1];
  check(
    email === "zaq00850@gmail.com" &&
      ownerMatches(
        owner,
        accounts.get(owner),
        docs.get("users/" + owner)?.data(),
        docs.get("login_ids/" + email)?.data(),
        email,
      ),
    "Admin mismatch",
  );
  const old = new Map(
    read("exact").documents.map((d) => [d.name.split("/documents/")[1], d]),
  );
  const objects = new Map(read("storage").objects.map((f) => [f.name, f]));
  const users = new Map(read("auth").users.map((u) => [u.localId, u]));
  const changed = [...docs].filter(([p, s]) => {
    const t = old.get(p)?.updateTime;
    return (
      !t ||
      s.updateTime.seconds !== Math.floor(Date.parse(t) / 1000) ||
      s.updateTime.nanoseconds !==
        Number((t.split(".")[1]?.slice(0, -1) || "").padEnd(9, "0"))
    );
  });
  const stale = [...files].filter(
    ([p, f]) =>
      objects.get(p)?.generation !== f.generation ||
      objects.get(p)?.metageneration !== f.metageneration,
  );
  console.log({
    admin: true,
    docs: docs.size,
    files: files.size,
    accounts: accounts.size,
    changed: changed
      .map(([p]) =>
        p
          .split("/")
          .filter((_, i) => i % 2 === 0)
          .join("/"),
      )
      .slice(0, 20),
    changedCount: changed.length,
    stale: stale.length,
    hashAvailable: !!accounts.get(owner).passwordHash,
    hashMatches:
      accounts.get(owner).passwordHash === users.get(owner).passwordHash,
  });
  return { docs, accounts, files, changed, stale, users, db, auth, bucket };
}
const { plan, baseline } = require("./fresh-plan");
const crypto = require("node:crypto");
const assert = require("node:assert/strict");
const { serialize, deserialize } = require("node:v8");
function archive(data, dir) {
  fs.mkdirSync(dir, { mode: 0o700 });
  const key = fs.readFileSync(
    folder.replace("bcc-reset-backup", "bcc-reset-key") + "/recovery.key",
  );
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from("fresh"));
  const encrypted = Buffer.concat([
    cipher.update(serialize(data)),
    cipher.final(),
  ]);
  const file = dir + "/fresh.enc";
  fs.writeFileSync(file, Buffer.concat([iv, cipher.getAuthTag(), encrypted]), {
    flag: "wx",
    mode: 0o600,
    flush: true,
  });
  const bytes = fs.readFileSync(file);
  const reader = crypto.createDecipheriv(
    "aes-256-gcm",
    key,
    bytes.subarray(0, 12),
  );
  reader.setAAD(Buffer.from("fresh"));
  reader.setAuthTag(bytes.subarray(12, 28));
  const restored = deserialize(
    Buffer.concat([reader.update(bytes.subarray(28)), reader.final()]),
  );
  assert.deepEqual(restored, data);
}
async function run(apply) {
  const { docs, accounts, files, changed, stale, users, db, auth, bucket } =
    await scan();
  const old = new Set(
    require(path.join(folder, "verify.cjs"))("exact").documents.map(
      (d) => d.name.split("/documents/")[1],
    ),
  );
  check(
    docs.size === 390 &&
      accounts.size === 9 &&
      files.size === 50 &&
      !stale.length,
    "Inventory changed",
  );
  for (const p of docs.keys())
    check(
      old.has(p) ||
        /^(audit_log|stats_cache)\/[^/]+$|^users\/[^/]+\/(sessions|cache)\/[^/]+$/.test(
          p,
        ),
      "Unexpected path",
    );
  for (const [uid, u] of accounts) {
    const original = users.get(uid);
    check(
      original &&
        original.email === u.email &&
        original.passwordHash === u.passwordHash &&
        original.salt === u.passwordSalt,
      "Auth backup mismatch",
    );
    assert.deepEqual(JSON.parse(original.customAttributes), u.customClaims);
  }
  const { keep, remove, targets } = plan(docs, accounts, files);
  check(
    targets.length === 8 && keep.includes("users/" + owner),
    "Selection mismatch",
  );
  const seed = baseline(new Date().toISOString());
  const dir = path.join(root, "bcc-reset-current-" + Date.now());
  archive(
    {
      projectId,
      documents: [...docs].map(([p, s]) => [
        p,
        JSON.parse(JSON.stringify(s._fieldsProto)),
        [s.updateTime.seconds, s.updateTime.nanoseconds],
      ]),
      auth: JSON.parse(
        JSON.stringify([...accounts.values()].map((u) => u.toJSON())),
      ),
      objects: [...files.keys()],
      keep,
      remove,
      targets,
      seed,
    },
    dir,
  );
  console.log({
    kept: keep.length,
    removed: remove.length,
    seed: seed.size,
    backup: path.basename(dir),
  });
  if (!apply) return;
  const journal = path.join(root, "bcc-reset-journal");
  fs.mkdirSync(journal, { mode: 0o700 });
  const log = (step) =>
    fs.appendFileSync(
      journal + "/status",
      path.basename(dir) + " " + step + "\n",
      { mode: 0o600, flush: true },
    );
  log("start");
  await db.runTransaction(
    async (tx) => {
      const current = await tx.getAll(...[...docs.values()].map((s) => s.ref));
      for (const s of current)
        check(
          s.exists && s.updateTime.isEqual(docs.get(s.ref.path).updateTime),
          "Concurrent write",
        );
      for (const p of remove) if (!seed.has(p)) tx.delete(db.doc(p));
      for (const [p, d] of seed) {
        if (docs.has(p)) tx.set(db.doc(p), d);
        else tx.create(db.doc(p), d);
      }
    },
    { maxAttempts: 1 },
  );
  log("firestore");
  for (const [i, uid] of targets.entries()) {
    const u = await auth.getUser(uid);
    check(
      uid !== owner &&
        u.email === accounts.get(uid).email &&
        u.customClaims.role === accounts.get(uid).customClaims.role,
      "Identity drift",
    );
    await auth.deleteUser(uid);
    log("account " + i);
  }
  for (const [i, [name, f]] of [...files].entries()) {
    await bucket.file(name).delete({
      ifGenerationMatch: f.generation,
      ifMetagenerationMatch: f.metageneration,
    });
    log("file " + i);
  }
  const after = await inventory(db);
  check(after.size === keep.length + seed.size, "Unexpected remaining records");
  for (const p of keep)
    check(
      after.get(p)?.updateTime.isEqual(docs.get(p).updateTime),
      "Admin changed",
    );
  for (const [p, d] of seed) assert.deepEqual(after.get(p)?.data(), d);
  const remaining = await auth.listUsers(2);
  const u = remaining.users[0];
  check(
    remaining.users.length === 1 &&
      u.uid === owner &&
      !u.disabled &&
      u.passwordHash === users.get(owner).passwordHash,
    "Admin verification failed",
  );
  assert.deepEqual(u.customClaims, accounts.get(owner).customClaims);
  check(!(await bucket.getFiles())[0].length, "Remaining uploads");
  log("verified");
  console.log({ verified: true, documents: after.size, accounts: 1, files: 0 });
}
if (require.main === module)
  run(
    process.argv.length === 3 && process.argv[2] === "--apply-bcc-fresh",
  ).catch((e) => {
    console.error(e.safe ? e.message : e.code || e.name);
    process.exitCode = 1;
  });
