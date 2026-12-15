import { appStyle, checkFields } from "../../lib/upload-pdfs";
import type { EvalTask } from "../../lib/types";

/** Ad-hoc invoices made in this app's own layout. Everything must be read. Figures made up. */
const docs = [
  { label: "invoice", number: "HYM1AC2026-701", date: "30-Nov-2026", iso: "2026-11-30", code: "HLAM", title: "INVOICE", description: "One-off tooling charge", month: "Nov-26", amount: 1234567 },
  { label: "debit", number: "HYM1AC2026-702", date: "05-Apr-2026", iso: "2026-04-05", code: "HLAO", title: "DEBIT NOTE", description: "Annual software fee (FY2026)", month: "Apr-26", amount: 980 },
  { label: "credit", number: "HYM1AC2026-703", date: "31-Mar-2027", iso: "2027-03-31", code: "HOGV2", title: "CREDIT NOTE", description: "Refund of overcharged freight", month: "Mar-27", amount: 45000 },
  {
    label: "long", number: "HYM1AC2026-704", date: "31-Dec-2026", iso: "2026-12-31", code: "HOMS-J", title: "INVOICE",
    description: "Reimbursement of travel expenses for the technical support visit in December 2026 (two engineers)", month: "Dec-26", amount: 7000000,
  },
] as const;

const task: EvalTask = {
  name: "upload-app-format",
  kind: "upload",
  firstSequence: 1,
  inputs: async () => [],
  drops: async () =>
    Promise.all(docs.map(async (d) => ({ label: d.label, files: [{ name: `${d.number}.pdf`, bytes: await appStyle(d) }] }))),
  checks: (result) => [
    ...checkFields(
      result,
      Object.fromEntries(
        docs.map((d) => [d.label, { number: d.number, invoiceDate: d.iso, title: d.title, customerCode: d.code, description: d.description, monthLabel: d.month, amount: d.amount }])
      ),
      ["number", "invoiceDate", "title", "customerCode", "description", "monthLabel", "amount"]
    ),
    ...result.inputs.flatMap((i) => (i.upload?.invoices ?? []).filter((e) => e.register !== "ok").map((e) => `${i.label}: Register refuses it: ${e.register}`)),
  ],
};
export default task;
