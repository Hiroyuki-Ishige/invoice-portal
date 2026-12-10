import { gaSheet, makeWorkbook, refWith } from "../../lib/workbook";
import type { EvalTask } from "../../lib/types";

/** Twelve departments, six companies, 45 A/C rows. Made up. */
const departments = Array.from({ length: 12 }, (_, i) => [`Sample Dept ${String(i + 1).padStart(2, "0")}`, i === 11 ? "B" : "A"] as [string, "A" | "B"]);
const companies = ["HLAM", "HOGV", "HOGV2", "HLAO", "HOMT", "HOMS-J"].map(
  (code, n) => [code, ...departments.map(() => n * 1000000)] as [string, ...number[]]
);
const claims: Array<[string, number, string]> = [
  ["HOGV", 12600000, "INVOICE"], ["HOGV2", 25200000, "INVOICE"], ["HLAO", 37800000, "DEBIT NOTE"], ["HOMT", 50400000, "INVOICE"], ["HOMS-J", 63000000, "INVOICE"],
];

const task: EvalTask = {
  name: "ga-large",
  kind: "ga",
  firstSequence: 651,
  expect: {
    "2026-11": {
      invoices: claims.map(([code, amount, title], i) => `HYM1AC2026-${651 + i} ${code} ${amount} ${title} 2p | Monthly fee for general administration`),
      warnings: [],
      notices: 5,
      pdfContains: { "HYM1AC2026-651": ["Sample Dept 12", "HYM00G0012", "7000000001", "7000000045", "¥189,000,000", "180,000,000"] },
      pdfNotContains: { "HYM1AC2026-651": ["7999999999"] },
    },
  },
  inputs: async () => {
    const cells = gaSheet({ year: 2026, month: 11 }, companies, { departments, accounts: 45, filtered: [["7999999999", 0]] });
    const row = Number(refWith(cells, 7999999999).replace(/^[A-Z]+/, ""));
    return [{ label: "2026-11", file: await makeWorkbook({ 請求: cells }, {}, { 請求: [row] }) }];
  },
};
export default task;
