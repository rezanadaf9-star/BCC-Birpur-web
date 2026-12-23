"use strict";

const { onRequest } = require("firebase-functions/v2/https");
const { db, REGION, callOpts, requireSession } = require("./common");
const { onCall } = require("./safe-call");

async function publishedResults(level) {
  const snapshot = await db
    .collection("site_toppers")
    .where("level", "==", level)
    .where("is_published", "==", true)
    .orderBy("marks", "desc")
    .orderBy("batch_year", "desc")
    .limit(10)
    .get();
  return snapshot.docs.map((doc) => {
    const { name, marks, batch_year, photo_path, school_note } = doc.data();
    return { name, marks, batch_year, photo_path, school_note };
  });
}

exports.publicResults = onRequest(
  { region: REGION, cors: false, maxInstances: 10 },
  async (request, response) => {
    if (request.method !== "GET") {
      response
        .set("Allow", "GET")
        .status(405)
        .json({ error: "Method not allowed." });
      return;
    }
    try {
      const [matric, intermediate] = await Promise.all([
        publishedResults("matric"),
        publishedResults("intermediate"),
      ]);
      response
        .set("Cache-Control", "public, max-age=60, s-maxage=120")
        .json({ matric, intermediate });
    } catch {
      console.error("Public results could not be read.");
      response
        .status(503)
        .json({ error: "Results are temporarily unavailable." });
    }
  },
);

exports.boardResults = onCall(callOpts, async (request) => {
  await requireSession(request, ["student"]);
  const snapshot = await db
    .collection("site_toppers")
    .where("is_published", "==", true)
    .orderBy("marks", "desc")
    .get();
  return snapshot.docs.map((doc) => {
    const {
      level,
      name,
      marks,
      full_marks,
      batch_year,
      photo_path,
      school_note,
    } = doc.data();
    return {
      level,
      name,
      marks,
      full_marks: full_marks ?? 500,
      batch_year,
      photo_path,
      school_note,
    };
  });
});
