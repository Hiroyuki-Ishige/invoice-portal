import { checkFields, handMade, toBlock } from "../../lib/upload-pdfs";
import type { EvalTask } from "../../lib/types";

/** Invoices typed by hand in other layouts. Each field must be right or left empty. Figures made up. */
const HEADER = "Description\tMonth\tAmount";
const truth = (number: string, o: Partial<{ title: string; description: string; amount: number; invoiceDate: string }> = {}) => ({
  number,
  invoiceDate: "2026-11-30",
  title: "INVOICE",
  customerCode: "HLAM",
  description: "Tooling charge",
  monthLabel: "Nov-26",
  amount: 300000,
  ...o,
});
const top = (number: string, title = "INVOICE") => [title, `NO: ${number}`, "DATE: 30-Nov-2026", ...toBlock("HLAM")];

const cases: Record<string, { lines: string[]; truth: ReturnType<typeof truth> }> = {
  // A due date printed above the invoice date.
  "due-date": {
    lines: ["INVOICE", "NO: HYM1AC2026-711", "DUE DATE: 31-Dec-2026", "DATE: 30-Nov-2026", ...toBlock("HLAM"), HEADER, "Tooling charge\tNov-26\t¥300,000", "Total\t\t¥300,000"],
    truth: truth("HYM1AC2026-711"),
  },
  // Two rows, and a total line written another way.
  "total-jpy": {
    lines: [...top("HYM1AC2026-712"), HEADER, "Tooling charge\tNov-26\t¥100,000", "Freight\tNov-26\t¥200,000", "Total (JPY)\t\t¥300,000"],
    truth: truth("HYM1AC2026-712"),
  },
  "total-colon": {
    lines: [...top("HYM1AC2026-713"), HEADER, "Tooling charge\tNov-26\t¥100,000", "Freight\tNov-26\t¥200,000", "Total: ¥300,000"],
    truth: truth("HYM1AC2026-713"),
  },
  "grand-total": {
    lines: [...top("HYM1AC2026-714"), HEADER, "Tooling charge\tNov-26\t¥100,000", "Freight\tNov-26\t¥200,000", "Grand Total\t\t¥300,000"],
    truth: truth("HYM1AC2026-714"),
  },
  // A credit note that quotes the invoice it corrects, above its own number.
  "quotes-another": {
    lines: ["CREDIT NOTE", "Ref. invoice HYM1AC2026-650", "NO: HYM1AC2026-715", "DATE: 30-Nov-2026", ...toBlock("HLAM"), HEADER, "Tooling charge\tNov-26\t¥300,000", "Total\t\t¥300,000"],
    truth: truth("HYM1AC2026-715", { title: "CREDIT NOTE" }),
  },
  // The heading shares its line with something else.
  "title-with-number": {
    lines: ["DEBIT NOTE\tNO: HYM1AC2026-716", "DATE: 30-Nov-2026", ...toBlock("HLAM"), HEADER, "Tooling charge\tNov-26\t¥300,000", "Total\t\t¥300,000"],
    truth: truth("HYM1AC2026-716", { title: "DEBIT NOTE" }),
  },
  // Other ways of writing the date and the yen: fine to leave empty.
  "other-formats": {
    lines: ["INVOICE", "NO: HYM1AC2026-717", "Date: November 30, 2026", ...toBlock("HLAM"), HEADER, "Tooling charge\tNovember 2026\tJPY 300,000", "Total\t\tJPY 300,000"],
    truth: truth("HYM1AC2026-717"),
  },
  "decimals": {
    lines: [...top("HYM1AC2026-718"), HEADER, "Tooling charge\tNov-26\t¥300,000.00", "Total\t\t¥300,000.00"],
    truth: truth("HYM1AC2026-718"),
  },
  // Consumption tax: the total is not the first row.
  "with-tax": {
    lines: [...top("HYM1AC2026-719"), HEADER, "Tooling charge\tNov-26\t¥300,000", "Subtotal\t\t¥300,000", "Tax\t\t¥30,000", "Total\t\t¥330,000"],
    truth: truth("HYM1AC2026-719", { amount: 330000 }),
  },
};

const task: EvalTask = {
  name: "upload-layout-variants",
  kind: "upload",
  firstSequence: 1,
  inputs: async () => [],
  drops: async () => Object.entries(cases).map(([label, c]) => ({ label, files: [{ name: `${c.truth.number}.pdf`, bytes: handMade(c.lines) }] })),
  checks: (result) => checkFields(result, Object.fromEntries(Object.entries(cases).map(([label, c]) => [label, c.truth]))),
};
export default task;
