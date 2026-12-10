import { formatAmount } from "../utils/format";
import type { YearMonth } from "./dates";
import { assertIssuable, summaryCode, typedLabel, type Statement, type StatementColumn, type StatementRow, type StatementSummaryLine } from "./statement-record";
import { SheetReadError, colName, readSheet, refOf, serialToYearMonth, sheetNameWarning, type CellPos } from "./xlsx-sheet";

/** The sheet of `間接費請求計算(FY….xlsm)` that holds the month's claim. */
export const GA_SHEET_NAME = "請求";
export const GA_DESCRIPTION = "Monthly fee for general administration";

export interface GaLine {
  claimTo: string;
  /** Whole yen, never 0. Below zero is a CREDIT NOTE (`titleForClaim`). */
  amount: number;
  /** Page 2: the allocation and the A/C table, the same behind every invoice of the month. */
  statement: Statement;
}

export interface ParsedGa {
  claimMonth: YearMonth;
  lines: GaLine[];
  warnings: string[];
  /** The sheet's own Total of the claim amounts, and what the claim list adds up to; `null` when it has none. */
  check: { sheetTotal: number; sum: number } | null;
}

/** The A/C table lists every code of the ledger, filtered out ones included. */
const MAX_ROW = 500;

const fail = (message: string): never => {
  throw new SheetReadError(`${GA_SHEET_NAME}: ${message}`);
};

const normal = (s: string) => s.normalize("NFKC").replace(/\s+/g, "").toLowerCase();

/**
 * Read the claim sheet (cached values, see `xlsx-sheet.ts`): found by its labels, not by cell.
 *
 * - **Claim list**: `Claim to | Claim amount (JPY) | 1.05 | Total | Ratio (A) | Ratio (B)`, then one
 *   column per department, headed `(A)...` or `(B)...` after the ratio it is shared out by; one row per
 *   company down to `Total`.
 * - **A/C table**: headed `S4_A/C Code`; the line above it names the departments and the one above that
 *   gives their cost centres. **Its totals are on the heading row** (`SUBTOTAL`), there is no row under
 *   it, and a row filtered out in Excel is left off, as on the printout.
 */
export async function parseGaWorkbook(file: ArrayBuffer): Promise<ParsedGa> {
  const cells = await readSheet(file, GA_SHEET_NAME, MAX_ROW);
  const raw = (col: number, row: number) => {
    const v = cells.valueOf(refOf(col, row));
    if (!v) return "";
    return v.kind === "string" ? v.value.trim() : String(v.value);
  };
  const num = (col: number, row: number): number | null => {
    const v = cells.valueOf(refOf(col, row));
    return v && v.kind === "number" ? v.value : null;
  };
  /** Recalculating does not turn text into a figure, so a cell holding text is said to hold it. */
  const failOnText = (col: number, row: number, what: string, wanted: string) => {
    const v = cells.valueOf(refOf(col, row));
    if (v?.kind === "string") fail(`${what} (${refOf(col, row)}) holds text ("${v.value}"), not ${wanted}. Enter it as ${wanted} in Excel, save, and upload it again.`);
  };
  const yen = (col: number, row: number, what: string): number => {
    failOnText(col, row, what, "a number");
    const v = num(col, row);
    if (v === null || !Number.isInteger(v)) {
      return fail(
        `could not read ${what} (${refOf(col, row)}) as whole yen. If the cell shows an error such as #REF!, repair its formula; otherwise open the file in Excel, let it recalculate, and save it. Then upload it again.`
      );
    }
    return v;
  };
  const find = (isMatch: (t: string) => boolean, what: string, limit = 40): CellPos => {
    const found = cells.findText((t) => isMatch(normal(t)), limit).sort((a, b) => a.row - b.row || a.col - b.col)[0];
    return found ?? fail(`could not find ${what}.`);
  };
  const monthBeside = (label: string): YearMonth => {
    const at = find((t) => t.replace(/:$/, "") === normal(label), `"${label}"`);
    const serial = num(at.col + 1, at.row);
    failOnText(at.col + 1, at.row, label, "a date");
    return (serial === null ? null : serialToYearMonth(serial)) ?? fail(`could not read the date beside "${label}" (${refOf(at.col + 1, at.row)}).`);
  };
  const monthText = (m: YearMonth) => `${m.year}/${String(m.month).padStart(2, "0")}`;

  const claimMonth = monthBeside("Claim month");
  const expenseMonth = monthBeside("Expense of");

  // --- The claim list ------------------------------------------------------------------
  const head = find((t) => t === "claimto", '"Claim to"');
  const nameCol = head.col;
  const amountCol = nameCol + 1;
  const inHead = (text: string) => {
    for (let c = amountCol + 1; c <= amountCol + 12; c++) if (normal(raw(c, head.row)) === text) return c;
    return fail(`no "${text}" heading in row ${head.row}.`);
  };
  const baseCol = inHead("total");
  const ratioACol = inHead("ratio(a)");
  const ratioBCol = inHead("ratio(b)");
  const columns: StatementColumn[] = [];
  for (let c = ratioBCol + 1; ; c++) {
    const m = /^\(([AB])\)\s*(.+)$/.exec(raw(c, head.row).normalize("NFKC"));
    if (!m) break;
    columns.push({ name: m[2].trim(), code: "", basis: m[1] as "A" | "B" });
  }
  if (columns.length === 0) fail(`no "(A)..." department columns beside "Ratio (B)".`);

  const summary: StatementSummaryLine[] = [];
  /** The row each company is on, to say where a repeated one is. */
  const companyRows = new Map<string, number>();
  let factor: number | null = null;
  let listEnd = 0;
  for (let r = head.row + 1; r <= head.row + 30; r++) {
    // Typed by hand, so full width and the like are read as the half width they mean (2026-12-10).
    const label = typedLabel(raw(nameCol, r));
    if (normal(label) === "total") {
      listEnd = r;
      break;
    }
    // Past the list: without its Total row the next block would be read as companies.
    if (normal(label).startsWith("claimmonth")) break;
    if (!label) {
      if ((num(amountCol, r) ?? 0) !== 0) fail(`${colName(amountCol)}${r} has an amount but no company name.`);
      continue;
    }
    // The multiplier is a figure of its own between the amount and the allocated total.
    for (let c = amountCol + 1; c < baseCol && factor === null; c++) factor = num(c, r);
    if (factor === null) {
      for (let c = amountCol + 1; c < baseCol; c++) failOnText(c, r, "the multiplier", "a number");
      fail(`could not read the multiplier (1.05) on the claim list (row ${r}).`);
    }
    const first = companyRows.get(summaryCode(label));
    if (first !== undefined) fail(`${label} is in the claim list twice (${refOf(nameCol, first)} and ${refOf(nameCol, r)}).`);
    companyRows.set(summaryCode(label), r);
    const amount = yen(amountCol, r, `the claim amount for ${label}`);
    const base = yen(baseCol, r, `the allocated total for ${label}`);
    const split = columns.map((c, i) => yen(ratioBCol + 1 + i, r, `${c.name} for ${label}`));
    // The same two rules the issue route checks (`validateStatement`), said here with the cells.
    const splitSum = split.reduce((a, b) => a + b, 0);
    if (splitSum !== base) {
      fail(
        `${label}: the departments (${refOf(ratioBCol + 1, r)}:${refOf(ratioBCol + columns.length, r)}) add up to ${formatAmount(splitSum, 0)}, but its Total (${refOf(baseCol, r)}) is ${formatAmount(base, 0)}.`
      );
    }
    if (Math.abs(amount - base * factor!) > 1) {
      fail(`${label}: the claim amount (${refOf(amountCol, r)}) is ${formatAmount(amount, 0)}, which is not ${factor} x its Total of ${formatAmount(base, 0)} (${refOf(baseCol, r)}).`);
    }
    summary.push({ label, amount, note: "", base, ratio: num(ratioACol, r), ratioB: num(ratioBCol, r), parts: split });
  }
  if (!listEnd) fail(`the claim list has no "Total" row. Type Total in column ${colName(nameCol)} of the row under the last company.`);
  if (summary.length === 0) fail("the claim list has no company.");

  // --- The A/C table -------------------------------------------------------------------
  const table = cells
    .findText((t) => normal(t).startsWith("s4") && normal(t).includes("a/ccode"), listEnd + 12)
    .find((p) => p.row > listEnd) ?? fail(`could not find the "S4_A/C Code" table.`);
  const codeCol = table.col;
  const namesRow = table.row - 1;
  let totalCol = 0;
  for (let c = codeCol + 1; c <= codeCol + 12; c++) if (normal(raw(c, namesRow)) === "total") totalCol = totalCol || c;
  if (!totalCol) fail(`no "Total" column heading in row ${namesRow}.`);
  const enCol = codeCol + 1;
  let jpCol = 0;
  for (let c = enCol + 1; c < totalCol; c++) if (normal(raw(c, table.row)).startsWith("a/cname(jp")) jpCol = c;
  columns.forEach((col, i) => {
    const c = totalCol + 1 + i;
    if (normal(raw(c, namesRow)) !== normal(col.name)) {
      fail(`the table's column ${colName(c)} is "${raw(c, namesRow)}", but the claim list has "${col.name}" there.`);
    }
    col.code = raw(c, table.row - 2);
  });

  const rows: StatementRow[] = [];
  for (let r = table.row + 1; r <= MAX_ROW; r++) {
    const code = raw(codeCol, r);
    if (!code) continue;
    const amounts = columns.map((_, i) => num(totalCol + 1 + i, r) ?? 0);
    const empty = amounts.every((a) => a === 0) && (num(totalCol, r) ?? 0) === 0;
    if (cells.isRowHidden(r)) {
      if (!empty) fail(`A/C ${code} (row ${r}) has amounts but is filtered out. Show the row in Excel.`);
      continue;
    }
    // An unused formula row: the code comes out as 0.
    if (code === "0" && empty) continue;
    const total = yen(totalCol, r, `the total for A/C ${code}`);
    rows.push({ code, nameEn: raw(enCol, r), nameJp: jpCol ? raw(jpCol, r) : "", mark: "", amounts, total });
  }
  if (rows.length === 0) fail("the A/C table has no rows.");

  const columnTotals = columns.map((c, i) => yen(totalCol + 1 + i, table.row, `the total of ${c.name}`));
  const total = yen(totalCol, table.row, "the table's total");
  columns.forEach((col, i) => {
    const s = rows.reduce((a, row) => a + row.amounts[i], 0);
    if (s !== columnTotals[i]) {
      fail(`the A/C rows of ${col.name} add up to ${formatAmount(s, 0)}, but the total over them (${refOf(totalCol + 1 + i, table.row)}) is ${formatAmount(columnTotals[i], 0)}.`);
    }
  });

  // The ※ line over the claim list says what the ratios are; read raw, the mark is part of it.
  let basis = "";
  for (let r = 1; r < head.row && !basis; r++) {
    for (let c = 1; c <= ratioBCol + columns.length && !basis; c++) if (raw(c, r).startsWith("※")) basis = raw(c, r);
  }

  const page: Statement = {
    layout: "ga",
    heading: (head.row > 1 && raw(nameCol, head.row - 1)) || "General Administration Fees",
    claimMonth: monthText(claimMonth),
    claimTo: "",
    amount: 0,
    factor,
    spanLabel: monthText(expenseMonth),
    columns,
    rows,
    columnTotals,
    total,
    footnote: "",
    summary,
    allocationBasis: basis,
  };

  const lines = summary
    .filter((s) => s.amount !== 0)
    .map((s) => {
      const claimTo = s.label.replace(/※/g, "").trim(); // already `typedLabel`
      const statement = assertIssuable({ ...page, claimTo, amount: s.amount }, s.amount, claimTo, GA_SHEET_NAME, (m) => new SheetReadError(m));
      return { claimTo, amount: s.amount, statement };
    });

  const sheetTotal = num(amountCol, listEnd);
  const nameWarning = sheetNameWarning(cells, GA_SHEET_NAME);
  return {
    claimMonth,
    lines,
    warnings: nameWarning ? [nameWarning] : [],
    check: sheetTotal === null ? null : { sheetTotal, sum: summary.reduce((a, s) => a + s.amount, 0) },
  };
}
