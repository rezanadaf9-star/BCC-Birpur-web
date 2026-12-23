"use strict";
// Read-only unless explicitly approved for the BCC bucket. Never log object names or tokens.
const admin = require("firebase-admin");
const { prefixes, protect } = require("../lib/download-tokens");
const projectId = "brilliant-coaching-centr-ef15b";
const storageBucket = projectId + ".firebasestorage.app";
async function main(args) {
  const apply =
    args.length === 2 && args[0] === "--apply" && args[1] === storageBucket;
  if (args.length && !apply) throw new Error("Invalid arguments");
  admin.initializeApp({ projectId, storageBucket });
  const bucket = admin.storage().bucket();
  for (const prefix of prefixes) {
    let checked = 0,
      tokens = 0;
    for await (const entry of bucket.getFilesStream({ prefix })) {
      checked++;
      if (await protect(bucket.file(entry.name), apply)) tokens++;
    }
    console.log({
      prefix,
      checked,
      [apply ? "removed" : "wouldRemove"]: tokens,
    });
  }
}
if (require.main === module)
  main(process.argv.slice(2)).catch(() => {
    console.error(
      "Token maintenance stopped. Check arguments, access and object versions.",
    );
    process.exitCode = 1;
  });
