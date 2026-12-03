import { makeWorkbook, patentSheets } from "../../lib/workbook";
import type { EvalTask } from "../../lib/types";
import type { ParsedPatentRd } from "../../../src/lib/invoice/patent-sheet";

/**
 * The Patent & R&D workbook with a **negative** R&D (New Business) claim, as reported 2026-11-26
 * (the real figure is not used - every figure here is made up). The negative must not stop the
 * other documents of the month, and since 2026-12-01 it is issued as a CREDIT NOTE (the amount printed
 * without a sign on page 1 - as HYM1AC2026-162 was issued by hand). Since 2026-12-03 it carries page 2,
 * the department table, with the sheet's negative figures (= 1.1 x a negative total, as the real one).
 */

const task: EvalTask = {
  name: "patent-negative",
  kind: "patent-rd",
  firstSequence: 201,
  // The acceptance criteria a machine can decide (task.md); the grader keeps the wording.
  expect: {
    "2026-09": {
      invoices: [
        "HYM1AC2026-201 HOMT 1500000 INVOICE 2p | Monthly fee for delegation of technology development",
        "HYM1AC2026-202 HOMT 98765 CREDIT NOTE 2p | Monthly fee for delegation of technology development (New Business)",
        "HYM1AC2026-203 HOGV 300000 INVOICE 2p | Monthly fee for patent administration",
        "HYM1AC2026-204 HLAO 45000 DEBIT NOTE 2p | Monthly fee for patent administration",
        "HYM1AC2026-205 HOGV 12000 INVOICE 2p | Monthly fee for patent administration (New Business)",
      ],
      date: "30-Sep-2026",
      warnings: [],
      notices: 3,
      pdfContains: {
        "HYM1AC2026-202": [
          "CREDIT NOTE", "98,765", "This is computer generated CREDIT NOTE no signature required.",
          // Page 2: the Claim amount and the table's total as the sheet has them, below zero.
          "--- page 2 ---", "Research and Development Fees(New Business)", "-¥98,765", "= 1.1 × -¥89,786", "-89,786",
        ],
      },
      pdfNotContains: {
        "HYM1AC2026-202": ["INVOICE", "¥-"],
      },
      page1NotContains: {
        "HYM1AC2026-202": ["-98,765"],
      },
    },
  },
  inputs: async () => [
    {
      label: "2026-09",
      file: await makeWorkbook({
        ...(() => {
          const { rd, patent } = patentSheets({ year: 2026, month: 9 }, {
            rd: 1500000,
            rdNb: -98765,
            rdFactor: 1.1,
            patent: [["HOGV", 300000], ["HOGV2", 0], ["HLAO", 45000]],
            patentNb: [["HOGV", 12000]],
          });
          return { 請求_研究: rd, 請求_特許: patent };
        })(),
      }),
    },
  ],
  checks: (result) => {
    const failures: string[] = [];
    const input = result.inputs[0];
    if (input.error) return [`a negative claim refused the whole workbook again: ${input.error}`];
    const parsed = input.parsed as ParsedPatentRd;
    if (parsed.lines.some((l) => l.amount === 0)) failures.push("a line with an amount of 0 was kept");
    // Reported 2026-12-01: a negative claim made no document at all ("settle it outside the portal").
    const credit = input.invoices.find((i) => i.title === "CREDIT NOTE");
    if (!credit) failures.push("the negative R&D (New Business) claim made no CREDIT NOTE");
    else if (credit.amount !== 98765 || credit.customerCode !== "HOMT") failures.push(`the CREDIT NOTE is ${credit.customerCode} ${credit.amount}, not HOMT 98765`);
    // Reported 2026-12-03: the CREDIT NOTE came out as one page, without its department table.
    else if (credit.pages !== 2 || credit.statementLayout !== "department") failures.push(`the CREDIT NOTE has ${credit.pages} page(s), layout ${credit.statementLayout}, not 2 with the department table`);
    if (parsed.checks.some((c) => c.sum !== c.sheetTotal)) failures.push("the patent totals no longer match the sheet");
    if (input.invoices.length !== 5) failures.push(`expected 5 documents, got ${input.invoices.length}`);
    const homt = input.notices.find((n) => n.customerCode === "HOMT");
    if (!homt || !/credit note/i.test(homt.subject)) failures.push(`the HOMT notice subject does not say it carries a credit note: ${homt?.subject ?? "no notice"}`);
    return failures;
  },
};
export default task;
