import { mountShell } from "../shared/shell.js";
import { rows as qrows, one, col, query, where, orderBy } from "../core/db.js";
import { signed } from "../core/storage.js";
import { esc, inr, empty, skeleton, whenNearViewport } from "../shared/ui.js";
const monthName = (ym) =>
  new Date(ym + "-01T00:00:00").toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
  });
const { me, content } = await mountShell({
  role: "student",
  active: "fees.html",
  title: "Fees & Payments",
  subtitle: "Dues, payment history and QR",
});
content.innerHTML = skeleton(4);
const [inv, pay, st] = await Promise.all([
  qrows(
    query(
      col("fee_invoices"),
      where("student_id", "==", me.id),
      orderBy("period", "desc"),
    ),
  ),
  qrows(
    query(
      col("fee_payments"),
      where("student_id", "==", me.id),
      orderBy("paid_on", "desc"),
    ),
  ),
  one("fee_settings", "main"),
]);
const billed = (inv || []).reduce(
    (t, i) => t + Number(i.amount) + Number(i.adjustment),
    0,
  ),
  paid = (inv || []).reduce((t, i) => t + Number(i.paid || 0), 0);
const months = [...new Set((inv || []).map((i) => i.period))];
content.innerHTML = `<section class="grid grid-cols-3 fee-summary"><div class="card stat"><div class="ico"><i class="fa-solid fa-receipt"></i></div><div><b>${inr(billed)}</b><span>Total fees</span></div></div><div class="card stat"><div class="ico g"><i class="fa-solid fa-circle-check"></i></div><div><b>${inr(paid)}</b><span>Paid</span></div></div><div class="card stat"><div class="ico r"><i class="fa-solid fa-hourglass-half"></i></div><div><b>${inr(billed - paid)}</b><span>Remaining balance</span></div></div></section>
  ${st?.payment_note ? `<div class="card" style="background:var(--yellow);color:var(--navy)"><b>${esc(st.payment_note)}</b></div>` : ""}
  <section class="card"><div class="card-head"><h3>Month-wise dues</h3></div>${
    months.length
      ? `<div class="table-wrap"><table class="t"><thead><tr><th>Month</th><th>Fee</th><th>Paid</th><th>Due</th><th></th></tr></thead><tbody>${months
          .map((m) => {
            const r = inv.filter((i) => i.period === m),
              f = r.reduce(
                (t, i) => t + Number(i.amount) + Number(i.adjustment),
                0,
              ),
              p = r.reduce((t, i) => t + Number(i.paid || 0), 0);
            return `<tr><td>${esc(monthName(m))}<div style="font-size:12px;color:var(--muted)">${r.map((i) => esc(i.category) + " " + inr(Number(i.amount) + Number(i.adjustment))).join(" · ")}</div></td><td>${inr(f)}</td><td>${inr(p)}</td><td><b style="color:${f - p > 0 ? "var(--red)" : "var(--green)"}">${inr(f - p)}</b></td><td><a class="btn ghost sm" target="_blank" href="../print/receipt.html?month=${m}">Receipt</a></td></tr>`;
          })
          .join("")}</tbody></table></div>`
      : empty("fa-indian-rupee-sign", "No fees generated yet.")
  }</section>
  <section class="grid grid-cols-2"><div class="card"><div class="card-head"><h3>Payment history</h3></div>${(pay || []).length ? pay.map((p) => `<div style="padding:8px 0;border-bottom:1px solid var(--line)"><b>${inr(p.total_amount)}</b> <span class="tag">${p.method.toUpperCase()}</span> <small style="color:var(--muted)">${esc(p.paid_on)} · ${esc(p.receipt_no)}</small></div>`).join("") : empty("fa-clock-rotate-left", "No payments recorded yet.")}</div>
  <div class="card" style="text-align:center"><div class="card-head"><h3>Pay by UPI</h3></div><div id="paymentQr"${st?.qr_path ? ' style="min-height:min(240px, 60vw)"' : ""}><p style="color:var(--muted)">${st?.qr_path ? "Payment QR loads here." : "QR not available yet."}</p></div><p style="margin-top:8px"><b>${esc(st?.upi_id || "")}</b></p></div></section>`;

if (st?.qr_path) {
  const qrPanel = content.querySelector("#paymentQr");
  whenNearViewport(qrPanel, async () => {
    const url = await signed(st.qr_path, 3600, "bcc-content").catch(() => null);
    if (!url) {
      qrPanel.textContent = "QR not available yet.";
      return;
    }
    const image = new Image();
    image.alt = "UPI QR";
    image.style.cssText =
      "max-width:min(100%,240px);margin:0 auto;border-radius:12px";
    image.src = url;
    qrPanel.replaceChildren(image);
  });
}
