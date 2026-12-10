import { gaSheet, makeWorkbook } from "../../lib/workbook";
import type { EvalTask } from "../../lib/types";

/** A company whose claim is negative: a CREDIT NOTE. Made up. */
const task: EvalTask = {
  name: "ga-credit-note",
  kind: "ga",
  firstSequence: 611,
  expect: {
    "2026-11": {
      invoices: ["HYM1AC2026-611 HOGV 630000 INVOICE 2p | Monthly fee for general administration", "HYM1AC2026-612 HLAO 126000 CREDIT NOTE 2p | Monthly fee for general administration"],
      date: "30-Nov-2026",
      warnings: [],
      notices: 2,
      pdfContains: { "HYM1AC2026-612": ["CREDIT NOTE", "-¥126,000", "-120,000", "¥504,000", "480,000"] },
      pdfNotContains: { "HYM1AC2026-612": ["¥-"] },
      page1NotContains: { "HYM1AC2026-612": ["-¥", "-126,000"] },
    },
  },
  inputs: async () => [
    { label: "2026-11", file: await makeWorkbook({ 請求: gaSheet({ year: 2026, month: 11 }, [["HOGV", 400000, 200000], ["HLAO", -100000, -20000]]) }) },
  ],
};
export default task;
