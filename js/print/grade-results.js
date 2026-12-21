const grades = [
  [90, "A+", "Outstanding performance. Keep shining!"],
  [80, "A", "Excellent work. Keep up the consistency."],
  [70, "B", "Very good effort. A little more practice will reach the top."],
  [60, "C", "Good. Regular revision will improve results."],
  [45, "D", "Satisfactory. Needs more focus and practice."],
  [30, "E", "Needs serious improvement. Extra attention required."],
  [0, "F", "Poor result. Please meet the teachers for support."],
];

export function examinationGrade(exam, rules) {
  const { declared, om, fm } = exam || {};
  if (
    !declared ||
    !Number.isFinite(om) ||
    !Number.isFinite(fm) ||
    fm <= 0 ||
    om < 0 ||
    om > fm
  )
    return null;
  const [, grade, defaultRemark] = grades.find(
    ([minimum]) => om * 100 >= minimum * fm,
  );
  const remark =
    rules.find((rule) => rule.grade === grade)?.remark || defaultRemark;
  return { grade, remark };
}

export function reportExams(exams) {
  const name = (e) =>
    String(e.name || "")
      .trim()
      .toLowerCase()
      .replace(/[-_.]+/g, " ");
  const terminal = exams.find((e) =>
    /^(?:first|1st|1)\s+(?:terminal|term)\b|^terminal\s+(?:first|1st|1)\b/.test(
      name(e),
    ),
  );
  const finals = exams.filter((e) => e.is_final);
  const annual =
    exams.find((e) => /^annual\b/.test(name(e))) ||
    (finals.length === 1 ? finals[0] : undefined);
  return [
    ["First Terminal Examination", terminal],
    ["Annual Examination", annual === terminal ? undefined : annual],
  ];
}
