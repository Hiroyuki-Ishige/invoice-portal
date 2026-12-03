import { claimSheet, makeWorkbook } from "../../lib/workbook";
import type { EvalTask } from "../../lib/types";
import type { ParsedClaim } from "../../../src/lib/invoice/claim-sheet";

/**
 * The expenses sheet with one company **below zero**, as reported 2026-12-01 (a real December had
 * one; the figures here are made up). It used to refuse the whole workbook; now the negative is a
 * CREDIT NOTE and the rest of the month is issued as usual. Since 2026-12-03 (the accounting team's
 * test) the CREDIT NOTE carries page 2 like the invoices: the month's page, its own line negative.
 */
const task: EvalTask = {
  name: "expense-negative",
  kind: "expense",
  firstSequence: 301,
  expect: {
    "2026-12": {
      invoices: [
        "HYM1AC2026-301 HLAM 80000 INVOICE 2p | Reimbursement for the expense",
        "HYM1AC2026-302 HOGV 45678 CREDIT NOTE 2p | Reimbursement for the expense",
        "HYM1AC2026-303 HOMT 150000 INVOICE 2p | Reimbursement for the expense",
        "HYM1AC2026-304 HLAO 22000 INVOICE 2p | Reimbursement for the expense",
      ],
      date: "31-Dec-2026",
      warnings: [],
      notices: 4,
      pdfContains: {
        // Page 1 unsigned; page 2 is the sheet, so HOGV's line there is negative.
        "HYM1AC2026-302": ["CREDIT NOTE", "45,678", "This is computer generated CREDIT NOTE no signature required.", "--- page 2 ---", "-45,678", "206,322"],
        // Page 2 of the others lists the whole month, the negative company included.
        "HYM1AC2026-301": ["HOGV", "-45,678", "206,322"],
      },
      pdfNotContains: {
        "HYM1AC2026-302": ["INVOICE"],
      },
      page1NotContains: {
        "HYM1AC2026-302": ["-45,678"],
      },
    },
  },
  inputs: async () => [
    {
      label: "2026-12",
      file: await makeWorkbook({
        請求_出向者立替費用: claimSheet(
          { year: 2026, month: 12 },
          [
            ["HLAM", 80000],
            ["HOGV", -45678],
            ["HOMS-J※", 0],
            ["HOMT", 150000],
            ["HOGV2", 0],
            ["HLAO", 22000],
          ],
          206322
        ),
      }),
    },
  ],
  checks: (result) => {
    const input = result.inputs[0];
    // Reported 2026-12-01: "The amount for HOMS (C9) is negative" - and nothing could be issued.
    if (input.error) return [`a negative company refused the whole workbook again: ${input.error}`];
    const failures: string[] = [];
    const parsed = input.parsed as ParsedClaim;
    if (parsed.sheetTotal !== parsed.lines.reduce((a, l) => a + l.amount, 0)) failures.push("the lines (negative included) no longer add up to the sheet total");
    const credit = input.invoices.find((i) => i.customerCode === "HOGV");
    // Reported 2026-12-03: the CREDIT NOTE came out as one page, without the statement the invoices carry.
    if (!credit || credit.title !== "CREDIT NOTE" || credit.pages !== 2) failures.push(`HOGV is not a two-page CREDIT NOTE: ${credit ? `${credit.title} ${credit.pages}p` : "none"}`);
    const notice = input.notices.find((n) => n.customerCode === "HOGV");
    if (!notice || !/credit note/i.test(notice.subject)) failures.push(`the HOGV notice subject does not say credit note: ${notice?.subject ?? "no notice"}`);
    return failures;
  },
};
export default task;
