import { claimSheet, makeWorkbook, rdReimbursementSheet } from "../../lib/workbook";
import type { EvalTask } from "../../lib/types";

/**
 * 請求_立替研究 with a row the Excel filter hides (made-up figures; 経理's finding 2026-12-09: the
 * hidden 修繕費 row was printed on page 2). A hidden row with 0 is left off; one with an amount is refused
 * (the table would no longer add up) and only the R&D invoice is not made. The same sheet with the row
 * shown prints the 0 row - so it is the filter that drops it, not the 0.
 */
const rows = (repair: number): Array<[string, string, string, number]> => [
  ["7650000001", "R/E sample supplies", "研_見本消耗品", 30000],
  ["7750000001", "R/E sample repair", "研_見本修繕", repair],
  ["7620000001", "R/E sample fee", "研_見本手数料", 5000],
  ["7850010001", "R/E sample lease", "研_見本賃借", 2000],
];
const book = (m: number, repair: number, hide: boolean) =>
  makeWorkbook(
    {
      請求_出向者立替費用: claimSheet({ year: 2027, month: m }, [["HLAM", 10000]], 10000),
      請求_立替研究: rdReimbursementSheet({ year: 2027, month: m }, "HOMT", rows(repair), 37000 + repair),
    },
    {},
    hide ? { 請求_立替研究: [11] } : {}
  );

const task: EvalTask = {
  name: "rd-hidden-row",
  kind: "expense",
  firstSequence: 801,
  expect: {
    "zero-hidden": {
      invoices: [
        "HYM1AC2026-801 HLAM 10000 INVOICE 2p | Reimbursement for the expense",
        "HYM1AC2026-802 HOMT 37000 INVOICE 2p | Monthly fee for delegation of technology development(reimbursement)",
      ],
      warnings: [],
      notices: 2,
      pdfContains: { "HYM1AC2026-802": ["7650000001", "7620000001", "7850010001", "37,000"] },
      pdfNotContains: { "HYM1AC2026-802": ["7750000001"] },
    },
    "amount-hidden": {
      invoices: ["HYM1AC2026-803 HLAM 10000 INVOICE 2p | Reimbursement for the expense"],
      warnings: ["請求_立替研究", "7750000001", "hidden", "is not made"],
      notices: 1,
    },
    // The same sheet with nothing hidden: the 0 row is printed - it is the filter that drops it, not the 0.
    "zero-shown": {
      invoices: [
        "HYM1AC2026-804 HLAM 10000 INVOICE 2p | Reimbursement for the expense",
        "HYM1AC2026-805 HOMT 37000 INVOICE 2p | Monthly fee for delegation of technology development(reimbursement)",
      ],
      warnings: [],
      notices: 2,
      pdfContains: { "HYM1AC2026-805": ["7650000001", "7750000001", "7620000001", "7850010001", "37,000"] },
    },
  },
  inputs: async () => [
    { label: "zero-hidden", file: await book(1, 0, true) },
    { label: "amount-hidden", file: await book(2, 9000, true) },
    { label: "zero-shown", file: await book(3, 0, false) },
  ],
  checks: (result) => {
    const failures: string[] = [];
    const [zero] = result.inputs;
    if (zero.rd && zero.rd.statement.rows.some((r) => r.code === "7750000001")) failures.push("zero-hidden: the hidden row is on page 2");
    return failures;
  },
};
export default task;
