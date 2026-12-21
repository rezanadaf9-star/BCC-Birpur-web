// Alumni templates. The look of each card comes from the original BCC alumni page (css/alumni.css). The ORDER of this list is the display priority
// on the student page: CA, IITian, AIIMS, NEET, NITian, UPSC, Legal, AMU, JMI, Founder, then general Engineer last.
// One entry fills everything the admin would otherwise type by hand: card class, medal icon + text, career line, speciality icon and the qualification choices.
const GENERIC = {
  story1:
    "Paste the alumnus's real story here. Include the student's BCC journey, preparation, achievement and challenges.",
  story2:
    "Paste the alumnus's personal message and advice for current students here.",
  story3: "Paste the additional achievement, experience or message here.",
};
const T = (
  key,
  label,
  cls,
  medalIcon,
  medalText,
  career,
  badge,
  specIcon,
  quals,
  extra = {},
) => ({
  key,
  label,
  cls,
  medalIcon,
  medalText,
  career,
  badge,
  specIcon,
  quals,
  story1: extra.story1 || GENERIC.story1,
  story2: extra.story2 || GENERIC.story2,
  story3: extra.story3 || GENERIC.story3,
  modalTitle: extra.modalTitle || `${label} Alumni Story`,
});
export const ALUMNI_TYPES = {
  ca: T(
    "ca",
    "CA",
    "ca-card",
    "fa-file-invoice-dollar",
    "CA",
    "CHARTERED ACCOUNTANT",
    "CA",
    "fa-award",
    [
      "CA Final Qualified",
      "CA Intermediate Qualified",
      "CA Foundation Qualified",
      "Practising Chartered Accountant",
    ],
    {
      story1:
        "Paste the CA alumnus's real story here. Include the student's BCC journey, preparation, achievement and challenges.",
      story2:
        "Paste the alumnus's personal message and advice for current students here.",
      story3: "Paste the additional achievement, experience or message here.",
      modalTitle: "CA Alumni Story",
    },
  ),
  iit: T(
    "iit",
    "IITian",
    "iit-card",
    "fa-laptop-code",
    "IIT",
    "ENGINEERING",
    "IITian",
    "fa-medal",
    [
      "IIT Admission",
      "B.Tech (IIT)",
      "M.Tech (IIT)",
      "IIT JEE Advanced Qualified",
    ],
    { modalTitle: "IIT Alumni Story" },
  ),
  aiims: T(
    "aiims",
    "AIIMS",
    "aiims-card",
    "fa-hospital",
    "AIIMS",
    "MEDICINE",
    "AIIMS",
    "fa-heart-pulse",
    [
      "AIIMS Admission",
      "MBBS Student (AIIMS)",
      "MBBS Doctor (AIIMS)",
      "Resident Doctor (AIIMS)",
    ],
    { modalTitle: "AIIMS Alumni Story" },
  ),
  neet: T(
    "neet",
    "NEET",
    "neet-card",
    "fa-stethoscope",
    "NEET",
    "MEDICINE",
    "NEET",
    "fa-heart-pulse",
    [
      "NEET Qualified",
      "MBBS Student",
      "MBBS Doctor",
      "BDS",
      "BAMS / BUMS / BHMS",
    ],
    { modalTitle: "NEET Alumni Story" },
  ),
  nit: T(
    "nit",
    "NITian",
    "nit-card",
    "fa-microchip",
    "NIT",
    "ENGINEERING",
    "NITian",
    "fa-medal",
    ["NIT Admission", "B.Tech (NIT)", "M.Tech (NIT)", "JEE Main Qualified"],
    { modalTitle: "NIT Alumni Story" },
  ),
  civil: T(
    "civil",
    "UPSC / Civil Services",
    "civil-card",
    "fa-building-columns",
    "CIVIL",
    "CIVIL SERVICES",
    "UPSC",
    "fa-award",
    [
      "Competitive Achievement",
      "UPSC Qualified",
      "State PSC Qualified",
      "Civil Services Officer",
    ],
    { modalTitle: "Civil Services Alumni Story" },
  ),
  law: T(
    "law",
    "Legal",
    "law-card",
    "fa-scale-balanced",
    "LAW",
    "LAW",
    "LEGAL",
    "fa-gavel",
    [
      "Law Entrance / Degree",
      "CLAT Qualified",
      "LLB Student",
      "LLB Graduate",
      "Practising Advocate",
    ],
    { modalTitle: "Law Alumni Story" },
  ),
  amu: T(
    "amu",
    "AMU",
    "amu-card",
    "fa-users-rectangle",
    "AMU",
    "HIGHER EDUCATION",
    "AMUan",
    "fa-graduation-cap",
    ["AMU Admission", "AMU Student", "AMU Graduate", "AMU Post Graduate"],
    { modalTitle: "AMU Alumni Story" },
  ),
  jmi: T(
    "jmi",
    "JMI",
    "jmi-card",
    "fa-users-rectangle",
    "JMI",
    "UNIVERSITY",
    "JMInite",
    "fa-star",
    ["JMI Admission", "JMI Student", "JMI Graduate", "JMI Post Graduate"],
    { modalTitle: "JMI Alumni Story" },
  ),
  founder: T(
    "founder",
    "Founder / Entrepreneur",
    "founder-card",
    "fa-rocket",
    "FOUNDER",
    "ENTREPRENEURSHIP",
    "STARTUP",
    "fa-chart-line",
    ["Young Founder", "Co-founder", "Business Owner", "Startup Professional"],
    { modalTitle: "Entrepreneur Alumni Story" },
  ),
  engineer: T(
    "engineer",
    "General Engineer",
    "engineer-card",
    "fa-gear",
    "ENGG",
    "ENGINEERING",
    "Engineer",
    "fa-medal",
    [
      "B.Tech Graduate",
      "Engineering Student",
      "Software Engineer",
      "Core Engineer",
    ],
    { modalTitle: "Engineer Alumni Story" },
  ),
};
export const ALUMNI_ORDER = Object.keys(ALUMNI_TYPES); // display priority
export const LEGACY_TYPE = { other: "engineer" }; // old saved values
export const typeKey = (a) =>
  ALUMNI_TYPES[a && a.alumni_type]
    ? a.alumni_type
    : LEGACY_TYPE[a && a.alumni_type] ||
      (
        Object.values(ALUMNI_TYPES).find(
          (t) => t.label === (a && a.category),
        ) || {}
      ).key ||
      "engineer";
export const typeOf = (a) => ALUMNI_TYPES[typeKey(a)];
