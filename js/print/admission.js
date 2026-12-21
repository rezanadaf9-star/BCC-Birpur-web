import {
  start,
  esc,
  label,
  ROOT,
  fn,
  P,
  rows,
  col,
  query,
  where,
} from "./common.js";
import { pageStudents } from "../data/people.js";
import { photo } from "../core/storage.js";

const date = (v) => {
  if (!v) return "";
  const d = new Date(String(v).length === 10 ? `${v}T00:00:00` : v);
  return Number.isNaN(d.getTime())
    ? String(v)
    : d.toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "long",
        year: "numeric",
      });
};
const money = (v) =>
  v === null || v === undefined || v === "" || Number.isNaN(Number(v))
    ? ""
    : `\u20B9${Number(v).toLocaleString("en-IN")}`;
const val = (name, v, extra = "") =>
  `<div class="value" data-field="${name}"${extra}>${esc(v ?? "")}</div>`;

/** Admin only. ?class=10 prints the whole class (active students, roll order); &student=<uid> prints one student. */
await start(
  "Admission receipt",
  async () => {
    const classNo = Number(P.get("class"));
    const only = P.get("student");
    const found = (
      await pageStudents({
        classNo,
        status: only ? undefined : "active",
        size: 400,
      })
    ).rows;
    let list = only ? found.filter((s) => s.user_id === only) : found;
    list = list.sort((a, b) =>
      String(a.roll_number ?? "").localeCompare(
        String(b.roll_number ?? ""),
        undefined,
        { numeric: true },
      ),
    );
    if (!list.length) return "";

    // The principal's signature stays on the server; fetched once for the whole print run.
    const signature = await fn("getAdmissionSignature", {})
      .then((r) => r.principalSignature)
      .catch(() => null);
    const sig =
      typeof signature === "string" && /^[A-Za-z0-9+/]+={0,2}$/.test(signature)
        ? `<img class="psign" src="data:image/png;base64,${signature}" alt="">`
        : "";
    const photos = await Promise.all(list.map((s) => photo(s.photo_path)));

    // Admission fee and tuition fee come from the class's fee structure (Fees page), not from the student.
    const fees = new Map();
    const session = await fn("currentSessionId", {})
      .then((r) => r.id)
      .catch(() => null);
    for (const no of new Set(list.map((s) => s.class_no))) {
      const items = session
        ? await rows(
            query(
              col("fee_structures"),
              where("class_no", "==", Number(no)),
              where("session_id", "==", session),
            ),
          ).catch(() => [])
        : [];
      const pick = (re) =>
        (items.find((f) => re.test(String(f.category || ""))) || {}).amount;
      fees.set(no, {
        admission: pick(/admission/i),
        tuition: pick(/tuition/i),
      });
    }

    return list
      .map((s, i) => {
        const pic = photos[i]
          ? `<img alt="Student photo" src="${esc(photos[i])}">`
          : "STUDENT<br>PHOTO";
        return `<section class="sheet"><div class="frame">
    <img class="watermark" src="${ROOT}bcc-assets/logo.png" alt="">
    <div class="header">
      <img class="logo" src="${ROOT}bcc-assets/logo.png" alt="Brilliant Coaching Centre logo">
      <div class="brand"><h1>Brilliant<br>Coaching Centre</h1><div class="address">Kairi Birpur, Kochadhaman, Kishanganj, Bihar</div><div class="estd">ESTD. 2009</div></div>
      <div class="photo">${pic}</div>
    </div>
    <div class="title-bar">ADMISSION RECEIPT</div><div class="rule"></div>

    <div class="section"><div class="tag">Student Details</div>
      <div class="row"><div class="field"><label>Student Full Name</label>${val("studentName", s.profiles.full_name)}</div></div>
      <div class="row"><div class="field"><label>Student ID</label>${val("studentId", s.profiles.login_id)}</div></div>
      <div class="row two"><div class="field"><label>Class</label>${val("className", label(s.class_no))}</div><div class="field"><label>Roll Number</label>${val("rollNumber", s.roll_number)}</div></div>
      <div class="row two"><div class="field"><label>Date of Birth</label>${val("dob", date(s.dob))}</div><div class="field"><label>Gender</label>${val("gender", s.gender)}</div></div>
      <div class="row"><div class="field"><label>School Name</label>${val("schoolName", s.school_name)}</div></div>
    </div>

    <div class="section"><div class="tag">Parent / Guardian Details</div>
      <div class="row"><div class="field"><label>Father's Name</label>${val("fatherName", s.father_name)}</div></div>
      <div class="row"><div class="field"><label>Mother's Name</label>${val("motherName", s.mother_name)}</div></div>
      <div class="row"><div class="field"><label>Guardian Phone Number</label>${val("guardianPhone", s.phone)}</div></div>
    </div>

    <div class="section"><div class="tag">Admission Details</div>
      <div class="row two"><div class="field"><label>Admission No.</label>${val("admissionNo", s.admission_no)}</div><div class="field"><label>Admission Date</label>${val("admissionDate", date(s.admitted_on))}</div></div>
      <div class="row two"><div class="field"><label>Admission Fee</label>${val("admissionFee", money(fees.get(s.class_no)?.admission))}</div><div class="field"><label>Tuition Fee</label>${val("tuitionFee", money(fees.get(s.class_no)?.tuition))}</div></div>
      <div class="row"><div class="field"><label>Student Account Password</label>${val("password", "\u2022".repeat(10))}</div></div>
    </div>

    <div class="section"><div class="tag">Other Details</div>
      <div class="row"><div class="field tall"><label>Address</label>${val("address", s.address)}</div></div>
    </div>

    <div class="spacer"></div>
    <div class="signatures">
      <div class="sign"><div class="space"></div><div class="line"></div>Student / Parent Signature</div>
      <div class="sign"><div class="seal"><img class="stamp" src="${ROOT}bcc-assets/bcc-stamp.png" alt="">${sig}</div><div class="line"></div>Authorized Signatory</div>
    </div>
    <div class="footer">BRILLIANT COACHING CENTRE &bull; Kairi Birpur, Kochadhaman, Kishanganj, Bihar</div>
  </div></section>`;
      })
      .join("");
  },
  ["admin"],
);

/* ---------- Share (one student only): make a PDF, then hand it to WhatsApp ---------- */
const sheets = document.querySelectorAll(".sheet");
const single = P.get("student") && sheets.length === 1;
if (single) {
  const tb = document.querySelector(".toolbar");
  const printBtn = tb.querySelector("button");
  const box = document.createElement("div");
  box.className = "actions";
  printBtn.replaceWith(box);
  const share = document.createElement("button");
  share.className = "share";
  share.type = "button";
  share.textContent = "Share on WhatsApp";
  printBtn.textContent = "Print";
  box.append(share, printBtn);

  const LIBS = [
    [
      "html2canvas",
      "https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js",
    ],
    [
      "jspdf",
      "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js",
    ],
  ];
  const load = (src) =>
    new Promise((ok, no) => {
      const el = document.createElement("script");
      el.src = src;
      el.onload = ok;
      el.onerror = () =>
        no(
          new Error(
            "Could not load the PDF tools. Check the internet connection.",
          ),
        );
      document.head.append(el);
    });
  async function makeCanvas() {
    for (const [name, src] of LIBS) if (!window[name]) await load(src);
    return window.html2canvas(sheets[0], {
      scale: 2,
      useCORS: true,
      backgroundColor: "#ffffff",
    });
  }
  async function makePdf() {
    const canvas = await makeCanvas();
    const pdf = new window.jspdf.jsPDF({
      orientation: "portrait",
      unit: "mm",
      format: "a4",
    });
    pdf.addImage(canvas.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, 210, 297);
    return pdf.output("blob");
  }
  share.onclick = async () => {
    const name =
      sheets[0]
        .querySelector('[data-field="studentName"]')
        ?.textContent.trim() || "Student";
    const phone = (
      sheets[0].querySelector('[data-field="guardianPhone"]')?.textContent || ""
    ).replace(/\D/g, "");
    const file = `BCC-Admission-Receipt-${name.replace(/[^A-Za-z0-9]+/g, "-")}.pdf`;
    const text = `Brilliant Coaching Centre (BCC)\nAdmission receipt of ${name}.`;
    const to =
      phone.length === 10 ? `91${phone}` : phone.length > 10 ? phone : "";
    // Phones (and browsers that can share files) send the PDF straight from the share sheet.
    const canShareFiles = !!(
      navigator.canShare &&
      navigator.canShare({
        files: [new File(["x"], "a.pdf", { type: "application/pdf" })],
      })
    );
    const canCopyImage = !!(navigator.clipboard && window.ClipboardItem);
    share.disabled = true;
    share.textContent = "Preparing…";
    try {
      if (canShareFiles) {
        const pdf = new File([await makePdf()], file, {
          type: "application/pdf",
        });
        try {
          await navigator.share({ files: [pdf], text });
        } catch (e) {
          if (e.name !== "AbortError") throw e;
        }
      } else if (canCopyImage) {
        // Computers: WhatsApp cannot take a file from a link, so the receipt is copied as a picture.
        // Open the guardian's chat, then paste (Ctrl+V / Cmd+V) and send. Nothing is downloaded.
        const png = makeCanvas().then(
          (c) =>
            new Promise((ok, no) =>
              c.toBlob(
                (b) =>
                  b ? ok(b) : no(new Error("Could not create the image.")),
                "image/png",
              ),
            ),
        );
        await navigator.clipboard.write([
          new ClipboardItem({ "image/png": png }),
        ]);
        window.open(
          `https://wa.me/${to}?text=${encodeURIComponent(text)}`,
          "_blank",
          "noopener",
        );
        alert(
          "The receipt is copied. In the WhatsApp chat that just opened, click the message box, press Ctrl+V (Cmd+V on Mac) and send.",
        );
      } else {
        const url = URL.createObjectURL(
          new File([await makePdf()], file, { type: "application/pdf" }),
        );
        const a = document.createElement("a");
        a.href = url;
        a.download = file;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        window.open(
          `https://wa.me/${to}?text=${encodeURIComponent(text + "\nPlease find the PDF attached.")}`,
          "_blank",
          "noopener",
        );
        alert(
          "This browser cannot copy the receipt, so the PDF was saved. Attach it in WhatsApp with the paperclip icon.",
        );
      }
    } catch (e) {
      alert(e.message || "Could not share the receipt.");
    } finally {
      share.disabled = false;
      share.textContent = "Share on WhatsApp";
    }
  };
}
