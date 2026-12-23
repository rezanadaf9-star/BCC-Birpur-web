"use strict";
// Fresh hosted runners only. Do not replace an owner's local signature.
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const data = fs.readFileSync(0);
const expected = process.env.BCC_SIGNATURE_SHA256;
if (!data.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")) ||
    data.length > 64 * 1024 || createHash("sha256").update(data).digest("hex") !== expected)
  throw new Error("Missing or unverified deployment signature.");
const dir = path.resolve(__dirname, "../functions/private-assets");
if (!fs.existsSync(dir)) fs.mkdirSync(dir, { mode: 0o700 });
if (fs.realpathSync(dir) !== dir) throw new Error("Unexpected asset directory.");
fs.writeFileSync(path.join(dir, "principal-signature.png"), data, { mode: 0o600, flag: "wx" });
