"use strict";
const assert = require("node:assert/strict");

describe("Grade sheet examination results", () => {
  let examinationGrade, reportExams;
  before(async () => {
    ({ examinationGrade, reportExams } = await import(
      "../../js/print/grade-results.js"
    ));
  });
  it("uses weighted examination totals and existing remarks", () => {
    const grade = examinationGrade(
      { declared: true, om: 89 + 9, fm: 100 + 10 },
      [{ grade: "A", remark: "Existing remark" }],
    );
    assert.deepEqual(grade, { grade: "A", remark: "Existing remark" });
  });
  it("uses exact thresholds and includes 100 percent", () => {
    const percentages = [
      [100, "A+"],
      [90, "A+"],
      [89.999, "A"],
      [80, "A"],
      [70, "B"],
      [60, "C"],
      [45, "D"],
      [30, "E"],
      [29.999, "F"],
      [0, "F"],
    ];
    for (const [om, grade] of percentages)
      assert.equal(
        examinationGrade({ declared: true, om, fm: 100 }, []).grade,
        grade,
      );
  });
  it("keeps incomplete or unreleased examinations blank", () => {
    assert.equal(
      examinationGrade({ declared: true, om: null, fm: null }, []),
      null,
    );
    assert.equal(
      examinationGrade({ declared: false, om: 90, fm: 100 }, []),
      null,
    );
  });
  it("separates the named terminal and annual exams and does not substitute the second terminal", () => {
    const first = { name: "First Terminal Examination" };
    const second = { name: "Second Terminal Examination" };
    const annual = { name: "Annual Examination", is_final: true };
    assert.deepEqual(
      reportExams([second, first, annual]).map(([, exam]) => exam),
      [first, annual],
    );
    assert.deepEqual(
      reportExams([second]).map(([, exam]) => exam),
      [undefined, undefined],
    );
  });
});
