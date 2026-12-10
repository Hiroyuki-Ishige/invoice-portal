import { gaSheet, makeWorkbook } from "../../lib/workbook";
import type { Cells } from "../../lib/workbook";
import type { EvalTask } from "../../lib/types";

const sheet = () => gaSheet({ year: 2026, month: 11 }, [["HOGV", 400000, 200000], ["HOGV2", 300000, 0]]);
const book = (change: (c: Cells) => void = () => {}, name = "請求") => {
  const cells = sheet();
  change(cells);
  return makeWorkbook({ [name]: cells });
};
/** The cell holding `value`: the last one, the A/C table's, when there are two. */
const lastWith = (c: Cells, value: string) => Object.keys(c).filter((k) => c[k] === value).pop()!;

/** Headings written the way people retype them. Made up. */
const task: EvalTask = {
  name: "ga-label-variants",
  kind: "ga",
  firstSequence: 661,
  expect: {
    "case-width": { invoices: [`HYM1AC2026-661 HOGV 630000 INVOICE 2p | Monthly fee for general administration`, `HYM1AC2026-662 HOGV2 315000 INVOICE 2p | Monthly fee for general administration`], warnings: [], pdfContains: { "HYM1AC2026-661": ["¥945,000", "HYM00G0001", "7000000002"] } },
    "total-fullwidth": { invoices: [`HYM1AC2026-663 HOGV 630000 INVOICE 2p | Monthly fee for general administration`, `HYM1AC2026-664 HOGV2 315000 INVOICE 2p | Monthly fee for general administration`], warnings: [] },
    "total-japanese": { error: 'no "Total" row' },
  },
  inputs: async () => [
    {
      label: "case-width",
      file: await book((c) => {
        Object.assign(c, {
          B2: "CLAIM TO", C2: "claim amount (jpy)", E2: "ＴＯＴＡＬ", G2: "Ratio（Ａ）", H2: "ratio (b)",
          I2: "（Ａ）Sample Control", J2: "（Ｂ） Sample PR",
        });
        c[lastWith(c, "Claim month")] = "CLAIM MONTH:";
        c[lastWith(c, "Expense of")] = "Expense of:";
        c[lastWith(c, "S4_A/C Code")] = "s4_a/c code";
        c[lastWith(c, "Sample Control")] = "Sample　Control";
        c[lastWith(c, "Total")] = "TOTAL"; // the department table's own "Total" column
      }),
    },
    { label: "total-fullwidth", file: await book((c) => (c.B5 = "ＴＯＴＡＬ")) },
    { label: "total-japanese", file: await book((c) => (c.B5 = "合計")) },
  ],
};
export default task;
