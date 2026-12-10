import { gaSheet, makeWorkbook, shiftCells } from "../../lib/workbook";
import type { EvalTask } from "../../lib/types";

/** Inserted rows and columns, and a slightly different sheet name. Made up. */
const sheet = () => gaSheet({ year: 2026, month: 11 }, [["HOGV", 400000, 200000], ["HOGV2", 300000, 0]]);
const pair = (from: number) => [`HYM1AC2026-${from} HOGV 630000 INVOICE 2p | Monthly fee for general administration`, `HYM1AC2026-${from + 1} HOGV2 315000 INVOICE 2p | Monthly fee for general administration`];

const task: EvalTask = {
  name: "ga-layout-shift",
  kind: "ga",
  firstSequence: 621,
  expect: {
    plain: { invoices: pair(621), warnings: [] },
    shifted: {
      invoices: pair(623),
      warnings: ["請求 (2)"],
      pdfContains: { "HYM1AC2026-623": ["(A)Sample Control", "(B)Sample PR", "HYM00G0001", "HYM00G0002", "7000000001", "900,000", "¥945,000"] },
    },
    "two-sheets": { error: "請求（3）" },
  },
  inputs: async () => [
    { label: "plain", file: await makeWorkbook({ 請求: sheet() }) },
    { label: "shifted", file: await makeWorkbook({ "請求 (2)": shiftCells(sheet(), 3, 2) }) },
    { label: "two-sheets", file: await makeWorkbook({ "請求 (2)": sheet(), "請求（3）": sheet() }) },
  ],
};
export default task;
