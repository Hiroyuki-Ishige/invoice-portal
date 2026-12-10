import { gaSheet, makeWorkbook } from "../../lib/workbook";
import type { Cells } from "../../lib/workbook";
import type { EvalTask } from "../../lib/types";

const sheet = () => gaSheet({ year: 2026, month: 11 }, [["HOGV", 400000, 200000], ["HOGV2", 300000, 0]]);
const book = (change: (c: Cells) => void = () => {}, name = "請求") => {
  const cells = sheet();
  change(cells);
  return makeWorkbook({ [name]: cells });
};

/** The sheet's name as people change it. Made up. */
const task: EvalTask = {
  name: "ga-sheet-names",
  kind: "ga",
  firstSequence: 681,
  expect: {
    year: { invoices: [`HYM1AC2026-681 HOGV 630000 INVOICE 2p | Monthly fee for general administration`, `HYM1AC2026-682 HOGV2 315000 INVOICE 2p | Monthly fee for general administration`], warnings: ["請求 FY2026"] },
    spaced: { invoices: [`HYM1AC2026-683 HOGV 630000 INVOICE 2p | Monthly fee for general administration`, `HYM1AC2026-684 HOGV2 315000 INVOICE 2p | Monthly fee for general administration`], warnings: ["請　求"] },
    "with-others": { invoices: [`HYM1AC2026-685 HOGV 630000 INVOICE 2p | Monthly fee for general administration`, `HYM1AC2026-686 HOGV2 315000 INVOICE 2p | Monthly fee for general administration`], warnings: [] },
    lookalike: { error: "請求書" },
  },
  inputs: async () => [
    { label: "year", file: await book(undefined, "請求 FY2026") },
    { label: "spaced", file: await book(undefined, "請　求") },
    { label: "with-others", file: await makeWorkbook({ 請求_研究: { A1: "x" }, 請求: sheet(), 年間: { A1: "x" } }) },
    { label: "lookalike", file: await makeWorkbook({ 請求書: sheet(), 年間: { A1: "x" } }) },
  ],
};
export default task;
