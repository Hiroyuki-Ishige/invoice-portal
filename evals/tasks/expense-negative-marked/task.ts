import { claimSheet, makeWorkbook, rdReimbursementSheet } from "../../lib/workbook";
import type { EvalTask } from "../../lib/types";
import type { ParsedClaim } from "../../../src/lib/invoice/claim-sheet";

/**
 * Negative amounts in the expenses workbook, in the shapes a real month has had (figures made up):
 * - `net-negative`: the company below zero carries a footnote mark (`HOMS-J※`, as the real `HOMS※`)
 *   and is big enough that the sheet's own total is below zero. It is a two-page CREDIT NOTE; the
 *   others are invoices whose page 2 lists it negative.
 * - `rd-negative`: 請求_立替研究 with a negative Claim amount. Still refused (TODO: decide when a real
 *   one comes), but only that part: the expenses are issued and a warning says why.
 */
const task: EvalTask = {
  name: "expense-negative-marked",
  kind: "expense",
  firstSequence: 701,
  expect: {
    "net-negative": {
      invoices: [
        "HYM1AC2026-701 HLAM 18000 INVOICE 2p | Reimbursement for the expense",
        "HYM1AC2026-702 HOGV2 7000 INVOICE 2p | Reimbursement for the expense",
        "HYM1AC2026-703 HOMT 120000 INVOICE 2p | Reimbursement for the expense",
        "HYM1AC2026-704 HOMS-J 400000 CREDIT NOTE 2p | Reimbursement for the expense",
      ],
      date: "31-Jan-2027",
      warnings: [],
      notices: 4,
      pdfContains: {
        "HYM1AC2026-704": ["CREDIT NOTE", "400,000", "This is computer generated CREDIT NOTE no signature required.", "--- page 2 ---", "-400,000", "-255,000"],
        "HYM1AC2026-701": ["-400,000", "-255,000"],
      },
      pdfNotContains: {
        "HYM1AC2026-704": ["INVOICE"],
      },
      page1NotContains: {
        "HYM1AC2026-704": ["-400,000"],
      },
    },
    "rd-negative": {
      invoices: ["HYM1AC2026-705 HLAM 10000 INVOICE 2p | Reimbursement for the expense"],
      date: "28-Feb-2027",
      warnings: ["請求_立替研究", "negative", "is not made"],
      notices: 1,
    },
  },
  inputs: async () => [
    {
      label: "net-negative",
      file: await makeWorkbook({
        請求_出向者立替費用: claimSheet(
          { year: 2027, month: 1 },
          [
            ["HLAM", 18000],
            ["HOGV", 0],
            ["HOGV2", 7000],
            ["HOMT", 120000],
            ["HOMS-J※", -400000],
            ["HLAO", 0],
          ],
          -255000
        ),
      }),
    },
    {
      label: "rd-negative",
      file: await makeWorkbook({
        請求_出向者立替費用: claimSheet({ year: 2027, month: 2 }, [["HLAM", 10000]], 10000),
        請求_立替研究: rdReimbursementSheet({ year: 2027, month: 2 }, "HOMT", [["7650000001", "R/E sample supplies", "研_見本消耗品", -50000]], -50000),
      }),
    },
  ],
  checks: (result) => {
    const [net, rd] = result.inputs;
    const failures: string[] = [];
    if (net.error) return [`net-negative: a negative sheet total refused the workbook: ${net.error}`];
    const parsed = net.parsed as ParsedClaim;
    if (parsed.sheetTotal !== -255000) failures.push(`net-negative: the sheet total read as ${parsed.sheetTotal}, not -255000`);
    const credit = net.invoices.find((i) => i.customerCode === "HOMS-J");
    if (!credit || credit.title !== "CREDIT NOTE" || credit.pages !== 2) failures.push(`net-negative: HOMS-J※ is not a two-page CREDIT NOTE: ${credit ? `${credit.title} ${credit.pages}p` : "none"}`);
    if (rd.error) failures.push(`rd-negative: a negative 請求_立替研究 refused the expenses too: ${rd.error}`);
    if (rd.invoices.some((i) => i.customerCode === "HOMT")) failures.push("rd-negative: a document was made from the negative R&D reimbursement");
    return failures;
  },
};
export default task;
