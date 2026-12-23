"use strict";

const assert = require("node:assert/strict");

describe("Push subscription cleanup", () => {
  let helpers;
  before(() => {
    // Initialize only against the demo emulators, independent of test discovery order.
    assert.equal(process.env.GCLOUD_PROJECT, "demo-bcc-hardening");
    assert.match(
      process.env.FIRESTORE_EMULATOR_HOST || "",
      /^127[.]0[.]0[.]1:/,
    );
    helpers = require("../lib/push-delivery");
  });

  it("subtracts recorded old topics, retries a partial failure and supports multiple devices", async () => {
    const calls = [];
    let failOnce = true;
    const sender = {
      subscribeToTopic: async (id, topic) => {
        calls.push(["subscribe", id, topic]);
        return { failureCount: 0 };
      },
      unsubscribeFromTopic: async (id, topic) => {
        calls.push(["remove", id, topic]);
        if (failOnce) {
          failOnce = false;
          return {
            failureCount: 1,
            errors: [{ error: { code: "messaging/server-unavailable" } }],
          };
        }
        return { failureCount: 0 };
      },
    };
    const recorded = ["all", "class_10"];
    const wanted = ["all", "class_12"];
    await assert.rejects(
      helpers.applyTopicChanges(sender, "first", recorded, wanted),
    );
    assert.equal(
      await helpers.applyTopicChanges(sender, "first", recorded, wanted),
      true,
    );
    assert.equal(
      await helpers.applyTopicChanges(sender, "second", recorded, []),
      true,
    );
    assert.ok(calls.some((call) => call.join(" ") === "remove second all"));
    assert.ok(
      calls.some((call) => call.join(" ") === "remove second class_10"),
    );
    assert.equal(
      calls.filter((call) => call.join(" ") === "remove first class_10").length,
      2,
    );
    assert.ok(
      !calls.some((call) => call.join(" ") === "subscribe first class_10"),
    );
  });

  it("derives fresh teacher topics and keeps private details out of prompts", async () => {
    const active = {
      role: "teacher",
      is_active: true,
      teacher: { assignments: [{ class_no: 12 }] },
    };
    assert.deepEqual(await helpers.topicsForProfile(active), [
      "all",
      "class_12",
    ]);
    assert.deepEqual(
      await helpers.topicsForProfile({ ...active, is_active: false }),
      [],
    );
    assert.deepEqual(helpers.pushPrompt(), {
      notification: {
        title: "BCC",
        body: "You have a new notice. Sign in to view it.",
      },
      data: { link: "/" },
    });
  });
});
