import { claimSheet, gaSheet, makeWorkbook, patentSheets } from "../../lib/workbook";
import type { EvalTask } from "../../lib/types";

/** A workbook made for each tab, all made up. The Excel of one tab dropped on another must say which tab it belongs to. */
const expense = () => makeWorkbook({ 請求_出向者立替費用: claimSheet({ year: 2026, month: 10 }, [["HLAM", 12345]], 12345) });
const patent = () => {
  const { rd, patent } = patentSheets({ year: 2027, month: 1 }, { rd: 700000, rdNb: 0, patent: [["HOGV", 50000]], patentNb: [["HOGV", 0]] });
  return makeWorkbook({ 請求_研究: rd, 請求_特許: patent });
};
const ga = () => makeWorkbook({ 請求: gaSheet({ year: 2026, month: 11 }, [["HOGV", 400000, 200000], ["HOGV2", 300000, 0]]) });
const unrelated = () => makeWorkbook({ Sheet1: { A1: "x" }, Memo: { A1: "y" } });

const task: EvalTask = {
  name: "tab-mismatch-patent",
  kind: "patent-rd",
  firstSequence: 721,
  expect: {
    "right-tab": { invoices: ["HYM1AC2026-721 HOMT 700000 INVOICE 2p | Monthly fee for delegation of technology development", "HYM1AC2026-722 HOGV 50000 INVOICE 2p | Monthly fee for patent administration"], warnings: [] },
    "expense-file": { error: 'file for the "Expenses (paid on behalf)" tab' },
    "ga-file": { error: 'file for the "Expenses (GA)" tab' },
    unrelated: { error: 'has no "請求_研究" sheet' },
  },
  inputs: async () => [
    { label: "right-tab", file: await patent() },
    { label: "expense-file", file: await expense() },
    { label: "ga-file", file: await ga() },
    { label: "unrelated", file: await unrelated() },
  ],
};
export default task;
