import { gaSheet, makeWorkbook } from "../../lib/workbook";
import type { EvalTask } from "../../lib/types";

/** Fiscal-year boundary, an unregistered code, a 0 claim and a half-yen rounding. Made up. */
const sheet = (year: number, m: number) =>
  makeWorkbook({ 請求: gaSheet({ year, month: m }, [["HOGV", 10, 0], ["HOGV2", 0, 0], ["NEWCO", 1000, 0], ["HOMS-J※", 2000000, 1000]]) });
const pair = (fy: number) => [`HYM1AC${fy}-641 HOGV 11 INVOICE 2p | Monthly fee for general administration`, `HYM1AC${fy}-642 HOMS-J 2101050 INVOICE 2p | Monthly fee for general administration`];

const task: EvalTask = {
  name: "ga-dates-codes",
  kind: "ga",
  firstSequence: 641,
  expect: {
    "2027-03": {
      invoices: pair(2026), date: "31-Mar-2027", warnings: [], unregistered: ["NEWCO"], notices: 2,
      pdfContains: { "HYM1AC2026-641": ["Mar-27", "2027/02", "HOGV2", "NEWCO", "¥1,050", "¥2,102,111"] },
    },
    "2027-04": {
      invoices: pair(2027), date: "30-Apr-2027", warnings: [], unregistered: ["NEWCO"], notices: 2,
      pdfContains: { "HYM1AC2027-641": ["Apr-27", "2027/03"] },
    },
  },
  inputs: async () => [
    { label: "2027-03", file: await sheet(2027, 3) },
    { label: "2027-04", file: await sheet(2027, 4) },
  ],
};
export default task;
