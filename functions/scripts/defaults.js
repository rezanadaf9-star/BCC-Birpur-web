"use strict";
const FEATURES = [
  "lectures",
  "notes",
  "homework",
  "marks",
  "attendance",
  "quizzes",
  "quiz_leaderboard",
  "results",
  "fees",
  "timetable",
  "answer_sheets",
  "announcements",
  "ptm",
  "ai_tutor",
  "ai_study_hub",
  "motivational",
  "alumni",
  "group_discussion",
];
const JUNIOR_OFF = [
  "lectures",
  "notes",
  "quizzes",
  "quiz_leaderboard",
  "ai_tutor",
  "group_discussion",
]; // same defaults as the old SQL seed
const CLASSES = [
  [-3, "Nursery"],
  [-2, "LKG"],
  [-1, "UKG"],
  ...Array.from({ length: 12 }, (_, i) => [i + 1, `Class ${i + 1}`]),
];
const GRADES = [
  [90, 100.01, "A+", "Outstanding performance. Keep shining!"],
  [80, 90, "A", "Excellent work. Keep up the consistency."],
  [70, 80, "B", "Very good effort. A little more practice will reach the top."],
  [60, 70, "C", "Good. Regular revision will improve results."],
  [45, 60, "D", "Satisfactory. Needs more focus and practice."],
  [30, 45, "E", "Needs serious improvement. Extra attention required."],
  [0, 30, "F", "Poor result. Please meet the teachers for support."],
];

module.exports = { FEATURES, JUNIOR_OFF, CLASSES, GRADES };
