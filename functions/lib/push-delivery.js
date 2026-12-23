"use strict";

const { randomUUID, createHash } = require("node:crypto");
const {
  admin,
  db,
  FieldValue,
  assignedClasses,
  activeAccount,
} = require("./common");

const pendingPushCleanup = () => `${new Date().toISOString()}-${randomUUID()}`;
const allowedTopic = (topic) =>
  typeof topic === "string" && /^(all|class_-?[0-9]{1,2})$/.test(topic);
const uniqueTopics = (topics) => [
  ...new Set((Array.isArray(topics) ? topics : []).filter(allowedTopic)),
];

function messaging() {
  // The Emulator does not implement FCM. Never hand synthetic registrations to a real sender.
  if (process.env.FUNCTIONS_EMULATOR === "true") {
    const result = async () => ({ failureCount: 0 });
    return {
      subscribeToTopic: result,
      unsubscribeFromTopic: result,
      send: result,
      sendEachForMulticast: result,
    };
  }
  return admin.messaging();
}

async function topicsForProfile(profile) {
  if (!activeAccount(profile, profile?.role)) return [];
  let classes = [];
  if (profile.role === "teacher") classes = assignedClasses(profile);
  if (profile.role === "student") classes = [profile.student?.class_no];
  if (profile.role === "parent") {
    const children = (
      Array.isArray(profile.parent?.children) ? profile.parent.children : []
    ).filter(
      (id) => typeof id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(id),
    );
    if (children.length) {
      const docs = await db.getAll(
        ...children.map((id) => db.doc(`users/${id}`)),
      );
      classes = docs
        .filter((d) => d.get("role") === "student")
        .map((d) => d.get("student.class_no"));
    }
  }
  return uniqueTopics([
    "all",
    ...classes.filter(Number.isInteger).map((c) => `class_${c}`),
  ]);
}

async function applyTopicChanges(sender, token, recorded, wanted) {
  const desired = uniqueTopics(wanted);
  const remove = uniqueTopics(recorded).filter(
    (topic) => !desired.includes(topic),
  );
  const results = await Promise.allSettled([
    ...remove.map((topic) => sender.unsubscribeFromTopic(token, topic)),
    ...desired.map((topic) => sender.subscribeToTopic(token, topic)),
  ]);
  for (const result of results) {
    if (result.status === "fulfilled" && !result.value.failureCount) continue;
    const code =
      result.status === "rejected"
        ? result.reason?.code
        : result.value.errors?.[0]?.error?.code;
    if (
      [
        "messaging/registration-token-not-registered",
        "messaging/invalid-registration-token",
      ].includes(code)
    )
      return false;
    throw new Error("A messaging subscription operation needs retry.");
  }
  return true;
}

async function scheduleDevice(uid, token, platform, enabled) {
  const user = db.doc(`users/${uid}`);
  const devices = user.collection("push_tokens");
  await db.runTransaction(async (tx) => {
    const prior = await tx.get(devices.where("token", "==", token).limit(1));
    if (prior.empty && !enabled) return;
    const ref =
      prior.docs[0]?.ref ||
      devices.doc(createHash("sha256").update(token).digest("hex"));
    tx.set(
      ref,
      { token, platform, enabled, change: randomUUID() },
      { merge: true },
    );
    tx.update(user, { push_cleanup_version: pendingPushCleanup() });
  });
}

async function processPushCleanup() {
  const pending = await db
    .collection("users")
    .where("push_cleanup_version", ">", "")
    .limit(25)
    .get();
  const sender = messaging();
  for (const account of pending.docs) {
    const version = account.get("push_cleanup_version");
    try {
      const wanted = await topicsForProfile(account.data());
      const devices = await account.ref.collection("push_tokens").get();
      for (const device of devices.docs) {
        const record = device.data();
        if (typeof record.token !== "string" || !record.token) continue;
        const desired = record.enabled === false ? [] : wanted;
        // A failed or interrupted operation can leave either set registered. Record the union first.
        const possible = uniqueTopics([
          ...uniqueTopics(record.topics),
          ...desired,
        ]);
        const recorded = await db.runTransaction(async (tx) => {
          const current = await tx.get(device.ref);
          if (!current.exists || current.get("change") !== record.change)
            return false;
          tx.update(device.ref, { topics: possible });
          return true;
        });
        if (!recorded) continue;
        const valid = await applyTopicChanges(
          sender,
          record.token,
          possible,
          desired,
        );
        await db.runTransaction(async (tx) => {
          const current = await tx.get(device.ref);
          if (!current.exists || current.get("change") !== record.change)
            return;
          if (!valid || record.enabled === false) tx.delete(device.ref);
          else tx.update(device.ref, { topics: desired });
        });
      }
      await clearOrRetry(account.ref, version, false);
    } catch {
      await clearOrRetry(account.ref, version, true);
      console.warn("Push subscription cleanup deferred.");
    }
  }
}

async function clearOrRetry(ref, version, retry) {
  await db.runTransaction(async (tx) => {
    const account = await tx.get(ref);
    if (account.get("push_cleanup_version") === version)
      tx.update(ref, {
        push_cleanup_version: retry
          ? pendingPushCleanup()
          : FieldValue.delete(),
      });
  });
}

function pushPrompt(link) {
  return {
    notification: {
      title: "BCC",
      body: "You have a new notice. Sign in to view it.",
    },
    data: { link: link || "/" },
  };
}

async function deliverNotice({ userId, classNo, link }) {
  const sender = messaging();
  if (!userId && classNo == null) {
    await sender.send({ topic: "all", ...pushPrompt(link) });
    return;
  }
  const topic = classNo == null ? null : `class_${classNo}`;
  const devices = userId
    ? await db.collection(`users/${userId}/push_tokens`).get()
    : await db
        .collectionGroup("push_tokens")
        .where("topics", "array-contains", topic)
        .get();
  const scopes = new Map();
  const tokens = new Set();
  for (const device of devices.docs) {
    const parent = device.ref.parent.parent;
    const record = device.data();
    if (
      record.enabled === false ||
      typeof record.token !== "string" ||
      !record.token
    )
      continue;
    if (!scopes.has(parent.path))
      scopes.set(
        parent.path,
        await topicsForProfile((await parent.get()).data()),
      );
    const allowed = scopes.get(parent.path);
    if (allowed.includes(topic || "all")) tokens.add(record.token);
  }
  const all = [...tokens];
  for (let i = 0; i < all.length; i += 500)
    await sender.sendEachForMulticast({
      tokens: all.slice(i, i + 500),
      ...pushPrompt(),
    });
}

module.exports = {
  pendingPushCleanup,
  topicsForProfile,
  scheduleDevice,
  processPushCleanup,
  applyTopicChanges,
  pushPrompt,
  deliverNotice,
};
