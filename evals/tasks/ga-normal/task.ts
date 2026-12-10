import { gaSheet, makeWorkbook } from "../../lib/workbook";
import type { EvalTask } from "../../lib/types";

/** The general administration workbook: one claim per company, and a filtered-out A/C row. Made up. */
const companies: Array<[string, number, number]> = [["HLAM", 0, 0], ["HOGV", 400000, 200000], ["HLAO", 100000, 0]];
const hiddenRow = (cells: Record<string, string | number | Date>) =>
  Number(Object.keys(cells).find((ref) => cells[ref] === 7000000003)!.slice(1));

const build = (amount: number) => {
  const cells = gaSheet({ year: 2026, month: 11 }, companies, { filtered: [["7000000003", amount]] });
  return makeWorkbook({ 請求: cells }, {}, { 請求: [hiddenRow(cells)] });
};

const task: EvalTask = {
  name: "ga-normal",
  kind: "ga",
  firstSequence: 601,
  expect: {
    "2026-11": {
      invoices: [
        "HYM1AC2026-601 HOGV 630000 INVOICE 2p | Monthly fee for general administration",
        "HYM1AC2026-602 HLAO 105000 DEBIT NOTE 2p | Monthly fee for general administration",
      ],
      date: "30-Nov-2026",
      warnings: [],
      notices: 2,
      pdfContains: {
        "HYM1AC2026-601": ["= 1.05", "(A)Sample Control", "(B)Sample PR", "HYM00G0001", "7000000001", "7000000002", "700,000"],
      },
      pdfNotContains: { "HYM1AC2026-601": ["7000000003"] },
    },
  },
  inputs: async () => [
    { label: "2026-11", file: await build(0) },
    { label: "filtered-with-amount", file: await build(500) },
  ],
  checks: (result) => {
    const failures: string[] = [];
    const [ok, bad] = result.inputs;
    if (ok.issueCheck !== "ok") failures.push(`the issue route would refuse the request: ${ok.issueCheck ?? ok.error}`);
    if (!bad.error?.includes("7000000003")) failures.push(`a filtered row with an amount was not refused: ${bad.error}`);
    return failures;
  },
};
export default task;
