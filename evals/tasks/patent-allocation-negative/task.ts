import { makeWorkbook, patentSheets } from "../../lib/workbook";
import type { EvalTask } from "../../lib/types";
import type { ParsedPatentRd } from "../../../src/lib/invoice/patent-sheet";

/**
 * A negative Patent (New Business) block (a refund of the IP team's cost, shared out the same way):
 * every company's part is negative, so each is a CREDIT NOTE with the allocation page 2 - HLAO's too,
 * whose default Patent & R&D title is DEBIT NOTE. Figures made up.
 */
const task: EvalTask = {
  name: "patent-allocation-negative",
  kind: "patent-rd",
  firstSequence: 801,
  expect: {
    "2026-10": {
      invoices: [
        "HYM1AC2026-801 HOMT 2000000 INVOICE 2p | Monthly fee for delegation of technology development",
        "HYM1AC2026-802 HOGV 200000 INVOICE 2p | Monthly fee for patent administration",
        "HYM1AC2026-803 HLAO 30000 DEBIT NOTE 2p | Monthly fee for patent administration",
        "HYM1AC2026-804 HOGV 21000 CREDIT NOTE 2p | Monthly fee for patent administration (New Business)",
        "HYM1AC2026-805 HLAO 10500 CREDIT NOTE 2p | Monthly fee for patent administration (New Business)",
      ],
      date: "31-Oct-2026",
      warnings: [],
      notices: 3,
      pdfContains: {
        "HYM1AC2026-804": ["CREDIT NOTE", "21,000", "--- page 2 ---", "-¥21,000", "-¥20,000", "-¥10,500", "-¥31,500", "-¥30,000"],
        "HYM1AC2026-805": ["CREDIT NOTE", "10,500", "--- page 2 ---", "-¥10,500", "-¥10,000"],
      },
      pdfNotContains: {
        "HYM1AC2026-804": ["INVOICE", "¥-"],
        "HYM1AC2026-805": ["DEBIT NOTE", "INVOICE", "¥-"],
      },
      page1NotContains: {
        "HYM1AC2026-804": ["-21,000"],
        "HYM1AC2026-805": ["-10,500"],
      },
    },
  },
  inputs: async () => [
    {
      label: "2026-10",
      file: await makeWorkbook({
        ...(() => {
          const { rd, patent } = patentSheets({ year: 2026, month: 10 }, {
            rd: 2000000,
            rdNb: 0,
            rdFactor: 1.1,
            patent: [["HOGV", 200000], ["HOGV2", 0], ["HLAO", 30000]],
            patentNb: [["HOGV", -21000], ["HLAO", -10500]],
          });
          return { 請求_研究: rd, 請求_特許: patent };
        })(),
      }),
    },
  ],
  checks: (result) => {
    const input = result.inputs[0];
    if (input.error) return [`a negative patent block refused the workbook: ${input.error}`];
    const failures: string[] = [];
    const parsed = input.parsed as ParsedPatentRd;
    if (parsed.checks.some((c) => c.sum !== c.sheetTotal)) failures.push("the patent totals no longer match the sheet");
    const credits = input.invoices.filter((i) => i.title === "CREDIT NOTE");
    if (credits.length !== 2 || credits.some((c) => c.pages !== 2 || c.statementLayout !== "allocation")) {
      failures.push(`expected 2 CREDIT NOTEs with the allocation page, got ${credits.map((c) => `${c.customerCode} ${c.pages}p ${c.statementLayout}`).join(", ") || "none"}`);
    }
    const hlao = input.notices.find((n) => n.customerCode === "HLAO");
    if (!hlao || !/credit note/i.test(hlao.subject)) failures.push(`the HLAO notice does not say credit note: ${hlao?.subject ?? "no notice"}`);
    return failures;
  },
};
export default task;
