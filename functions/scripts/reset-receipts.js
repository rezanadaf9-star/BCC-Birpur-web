"use strict";
// Offline only. Store only the identity fields used by the historical receipt template.
const { ids, fingerprint } = require("./reset-scope");
const { createDecipheriv } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const cents = (n) => Math.round(Number(n) * 100);
function receipts(docs) {
  const ledger = new Map(),
    groups = new Map();
  const records = new Set();
  for (const id of ids(docs, "fee_invoices")) {
    const i = docs.get("fee_invoices/" + id);
    const student = docs.get("users/" + i.student_id);
    if (
      student?.role !== "student" ||
      !student.student ||
      !student.full_name ||
      !i.period
    )
      throw Error("Missing receipt identity");
    const s = student.student;
    const group = JSON.stringify([i.student_id, i.period]);
    if (!groups.has(group))
      groups.set(group, {
        student: {
          name: student.full_name,
          father_name: s.father_name || "",
          class_no: s.class_no,
          admission_no: s.admission_no || "",
          roll: s.roll_number || "",
        },
        period: i.period,
        lines: [],
        payments: [],
      });
    const line = {
      name: i.category,
      fee: (cents(i.amount) + cents(i.adjustment || 0)) / 100,
      paid: cents(i.paid || 0) / 100,
    };
    line.due = (cents(line.fee) - cents(line.paid)) / 100;
    groups.get(group).lines.push(line);
    ledger.set(id, { group, line, applied: 0 });
  }
  for (const id of ids(docs, "fee_payments")) {
    const payment = docs.get("fee_payments/" + id);
    const group = JSON.stringify([payment.student_id, payment.period]);
    if (
      !payment.receipt_no ||
      records.has(payment.receipt_no) ||
      !payment.items?.length
    )
      throw Error("Invalid historical payment");
    records.add(payment.receipt_no);
    let total = 0;
    const items = payment.items.map((i) => {
      const row = ledger.get(i.invoice_id);
      if (!row || row.group !== group || row.line.name !== i.category)
        throw Error("Invalid invoice link");
      row.applied += cents(i.amount);
      total += cents(i.amount);
      return { category: i.category, amount: Number(i.amount) };
    });
    if (total !== cents(payment.total_amount))
      throw Error("Inconsistent payment");
    groups.get(group).payments.push({
      receipt_no: payment.receipt_no,
      paid_on: payment.paid_on,
      method: payment.method,
      amount: total / 100,
      items,
      created_at: payment.created_at,
    });
  }
  for (const { line, applied } of ledger.values())
    if (!Number.isFinite(line.fee) || applied !== cents(line.paid))
      throw Error("Unreconciled invoice");
  for (const r of groups.values()) {
    r.payments.sort((a, b) =>
      String(b.created_at).localeCompare(String(a.created_at)),
    );
    r.lines.sort((a, b) => a.name.localeCompare(b.name));
  }
  return [...groups.values()];
}
function archiveMatches(docs, directory, keyFile) {
  const expected = receipts(docs);
  if (!expected.length) return true;
  if (!directory || !keyFile) return false;
  const encrypted = fs.readFileSync(path.join(directory, "receipts.bin"));
  const key = fs.readFileSync(keyFile);
  const decoder = createDecipheriv(
    "aes-256-gcm",
    key,
    encrypted.subarray(0, 12),
  );
  decoder.setAuthTag(encrypted.subarray(-16));
  const restored = Buffer.concat([
    decoder.update(encrypted.subarray(12, -16)),
    decoder.final(),
  ]);
  return fingerprint(expected) === fingerprint(JSON.parse(restored));
}
module.exports = { receipts, archiveMatches };
