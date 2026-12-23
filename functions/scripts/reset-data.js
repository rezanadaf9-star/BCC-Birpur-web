"use strict";
// No arguments: read-only inventory. Never resolve a decision by an apply flag.
const admin = require("firebase-admin");
const fs = require("node:fs");
const path = require("node:path");
const {
  ownerMatches,
  eligible,
  classify,
  gate,
  selectedFile,
  mode,
  fingerprint,
  authorize,
  stages,
  ids,
} = require("./reset-scope");
const { archiveMatches } = require("./reset-receipts");
const projectId = "brilliant-coaching-centr-ef15b";
const storageBucket = projectId + ".firebasestorage.app";
const check = (value, reason) => {
  if (!value) throw Object.assign(Error(reason), { safe: true });
};
const version = (snap) =>
  snap.exists ? [snap.updateTime.seconds, snap.updateTime.nanoseconds] : null;
async function main(args) {
  const requested = mode(args);
  const owner = process.env.BCC_KEEP_ADMIN_UID;
  check(
    /^[A-Za-z0-9_-]{1,128}$/.test(owner || ""),
    "Set the verified administrator UID.",
  );
  check(
    !Object.keys(process.env).some((k) => k.endsWith("_EMULATOR_HOST")),
    "Mixed emulator targets refused.",
  );
  const configured = fs
    .readFileSync(path.resolve(__dirname, "../../js/config.js"), "utf8")
    .match(/ADMIN_EMAIL:\s*"([^"]+)"/)?.[1];
  const confirmed =
    process.env.BCC_RESET_PROJECT === projectId &&
    process.env.BCC_RESET_APPROVAL === "BACKUP_RESTORED_AND_WRITES_PAUSED";
  if (requested === "apply")
    check(confirmed, "Maintenance and backup acknowledgement required.");
  admin.initializeApp({ projectId, storageBucket });
  const auth = admin.auth(),
    db = admin.firestore(),
    bucket = admin.storage().bucket();
  const counter = db.doc("counters/admission");
  async function verifyOwner() {
    const account = await auth.getUser(owner);
    const profile = await db.collection("users").doc(owner).get();
    check(
      configured && !configured.includes("/"),
      "Expected email unavailable.",
    );
    const mapping = await db
      .collection("login_ids")
      .doc(configured.toLowerCase())
      .get();
    check(
      ownerMatches(owner, account, profile.data(), mapping.data(), configured),
      "Administrator verification failed.",
    );
    return fingerprint([
      account.uid,
      account.email,
      account.customClaims,
      version(profile),
      version(mapping),
    ]);
  }
  const ownerState = await verifyOwner();
  const checkOwner = async () =>
    check((await verifyOwner()) === ownerState, "Administrator state changed.");
  const accounts = new Map(),
    targets = new Map(),
    docs = new Map(),
    snaps = new Map(),
    files = [];
  let token;
  do {
    const page = await auth.listUsers(1000, token);
    for (const u of page.users)
      accounts.set(u.uid, {
        uid: u.uid,
        customClaims: u.customClaims || {},
        email: u.email,
        disabled: u.disabled,
      });
    token = page.pageToken;
  } while (token);
  async function inventory(collection) {
    for (const ref of await collection.listDocuments()) {
      const snap = await ref.get();
      check(snap.exists, "Orphaned collection. Reconcile before reset.");
      snaps.set(ref.path, snap);
      docs.set(ref.path, snap.data());
      for (const child of await ref.listCollections()) await inventory(child);
    }
  }
  for (const root of await db.listCollections()) await inventory(root);
  const blockers = [];
  for (const id of ids(docs, "users")) {
    const profile = docs.get("users/" + id);
    if (!["student", "teacher"].includes(profile.role)) {
      if (profile.role === "parent") blockers.push("parent-links");
      continue;
    }
    check(eligible(id, profile, accounts.get(id), owner), "Account mismatch.");
    check(
      profile.login_id &&
        profile.login_id.toLowerCase() !== configured.toLowerCase() &&
        docs.get("login_ids/" + profile.login_id)?.uid === id,
      "Login mismatch.",
    );
    targets.set(id, profile.role);
  }
  for (const u of accounts.values()) {
    if (["teacher", "student"].includes(u.customClaims.role))
      check(targets.has(u.uid), "Unmatched Auth account.");
    if (u.customClaims.role === "parent") blockers.push("parent-links");
  }
  for (const id of ids(docs, "login_ids")) {
    const uid = docs.get("login_ids/" + id).uid;
    if (targets.has(uid))
      check(
        docs.get("users/" + uid).login_id === id,
        "Conflicting login mapping.",
      );
  }
  const plan = classify(docs, targets);
  const approved = new Set(
    (process.env.BCC_REVIEWED_GROUPS || "").split(",").filter(Boolean),
  );
  const archive = () =>
    archiveMatches(
      docs,
      process.env.BCC_RECEIPT_ARCHIVE,
      process.env.BCC_RECEIPT_KEY_FILE,
    );
  blockers.push(...gate(plan, approved, archive()));
  const selected = [...plan]
    .filter(([, tag]) => tag.startsWith("candidate:"))
    .map(([p]) => snaps.get(p));
  if (selected.length > 450) blockers.push("atomic-batch-limit");
  for await (const file of bucket.getFilesStream()) {
    if (!selectedFile(file.name, targets)) continue;
    check(
      file.metadata.generation && file.metadata.metageneration,
      "Missing object version.",
    );
    files.push([
      file.name,
      String(file.metadata.generation),
      String(file.metadata.metageneration),
    ]);
  }
  const digest = fingerprint([
    projectId,
    storageBucket,
    ownerState,
    [...accounts].sort(),
    [...snaps].map(([p, s]) => [p, version(s), plan.get(p)]).sort(),
    files.sort(),
    [...approved].sort(),
  ]);
  console.table(
    [...plan.values()].reduce((out, tag) => {
      out[tag] = (out[tag] || 0) + 1;
      return out;
    }, {}),
  );
  console.log({
    accounts: targets.size,
    objects: files.length,
    documents: selected.length,
    blockers: [...new Set(blockers)],
    fingerprint: digest,
  });
  if (!authorize(args, digest, blockers, confirmed)) return;
  check(targets.size && selected.length, "Empty selection.");
  await checkOwner();
  check(archive(), "Receipt archive missing or stale.");
  // An exclusive journal survives interruption. No automatic retry or counter reset after failure.
  const folder = path.resolve(__dirname, "../../bcc-reset-journal");
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  const fd = fs.openSync(path.join(folder, "maintenance.jsonl"), "wx", 0o600);
  function report(status, step) {
    fs.writeSync(
      fd,
      JSON.stringify({ digest, status, step, time: new Date().toISOString() }) +
        "\n",
    );
    fs.fsyncSync(fd);
    console.log(status, step);
  }
  const steps = [];
  let index = 0;
  for (const [uid, role] of [...targets].sort()) {
    steps.push([
      "account-" + ++index,
      async () => {
        const user = await auth.getUser(uid);
        const p = await db.collection("users").doc(uid).get();
        check(
          p.exists &&
            p.get("role") === role &&
            eligible(uid, p.data(), user, owner) &&
            p.updateTime.isEqual(snaps.get(p.ref.path).updateTime) &&
            user.email === accounts.get(uid).email,
          "Account changed.",
        );
        await auth.deleteUser(uid);
      },
    ]);
  }
  // Financial sources and configuration are read-only transaction guards.
  steps.push([
    "documents",
    async () => {
      await checkOwner();
      await db.runTransaction(async (tx) => {
        for (const snap of snaps.values()) {
          const current = await tx.get(snap.ref);
          check(
            current.exists && current.updateTime.isEqual(snap.updateTime),
            "Document changed.",
          );
        }
        for (const snap of selected)
          tx.delete(snap.ref, { lastUpdateTime: snap.updateTime });
      });
    },
  ]);
  index = 0;
  for (const [name, generation, metageneration] of files) {
    steps.push([
      "object-" + ++index,
      () =>
        bucket.file(name).delete({
          ifGenerationMatch: generation,
          ifMetagenerationMatch: metageneration,
        }),
    ]);
  }
  steps.push([
    "admission-last",
    async () => {
      await checkOwner();
      await db.runTransaction(async (tx) => {
        const current = await tx.get(counter);
        const remaining = await tx.get(
          db
            .collection("users")
            .where("role", "in", ["student", "teacher"])
            .limit(1),
        );
        const prior = snaps.get(counter.path);
        check(
          remaining.empty &&
            prior &&
            current.exists &&
            current.updateTime.isEqual(prior.updateTime),
          "Admission counter or accounts changed.",
        );
        tx.set(counter, { n: 0 }, { merge: true });
      });
    },
  ]);
  try {
    await stages(steps, report);
  } finally {
    fs.closeSync(fd);
  }
}
if (require.main === module)
  main(process.argv.slice(2)).catch((e) => {
    console.error(
      e.safe
        ? e.message
        : "Stopped. Check plan blockers, backup and any partial maintenance journal.",
    );
    console.error(
      "Do not retry a partial reset. Reconcile against the backup.",
    );
    process.exitCode = 1;
  });
