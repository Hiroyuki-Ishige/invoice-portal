import { gaSheet, makeWorkbook, shiftCells } from "../../lib/workbook";
import type { Cells } from "../../lib/workbook";
import type { EvalTask } from "../../lib/types";

const sheet = () => gaSheet({ year: 2026, month: 11 }, [["HOGV", 400000, 200000], ["HOGV2", 300000, 0]]);

/** The cells passing `where`, moved as inserting a row or a column does. */
const moved = (c: Cells, where: (col: string, row: number) => boolean, rows: number, cols: number): Cells =>
  Object.fromEntries(
    Object.entries(c).flatMap(([ref, value]) => {
      const [, col, row] = /^([A-Z]+)(\d+)$/.exec(ref)!;
      return Object.entries(where(col, Number(row)) ? shiftCells({ [ref]: value }, rows, cols) : { [ref]: value });
    })
  );
const two = (from: number) => [`HYM1AC2026-${from} HOGV 630000 INVOICE 2p | Monthly fee for general administration`, `HYM1AC2026-${from + 1} HOGV2 315000 INVOICE 2p | Monthly fee for general administration`];
const good = (from: number) => ({
  invoices: two(from),
  warnings: [],
  pdfContains: { [`HYM1AC2026-${from}`]: ["General Administration Fees"] },
  pdfNotContains: { [`HYM1AC2026-${from}`]: ["Expatriates", "#N/A"] },
});
const make = (cells: Cells) => makeWorkbook({ 請求: cells });

const task: EvalTask = {
  name: "ga-structure-variants",
  kind: "ga",
  firstSequence: 701,
  expect: {
    "no-title": good(701),
    "blank-row": good(703),
    "extra-columns": good(705),
    "unused-rows": good(707),
    "spacer-column": { error: "department columns" },
  },
  inputs: async () => {
    const noTitle = sheet();
    delete noTitle.B1;
    const unused = sheet();
    const end = Math.max(...Object.keys(unused).map((k) => Number(k.replace(/^[A-Z]+/, ""))));
    for (const r of [end + 1, end + 2]) Object.assign(unused, { [`B${r}`]: 0, [`C${r}`]: "#N/A", [`H${r}`]: 0, [`I${r}`]: 0, [`J${r}`]: 0 });
    return [
      { label: "no-title", file: await make(noTitle) },
      { label: "blank-row", file: await make(moved(sheet(), (_, row) => row >= 4, 1, 0)) },
      { label: "extra-columns", file: await make({ ...sheet(), K2: "%", L2: "HOGV Expatriates", K3: 0, L3: 12345 }) },
      { label: "unused-rows", file: await make(unused) },
      { label: "spacer-column", file: await make(moved(sheet(), (col) => col >= "I", 0, 1)) },
    ];
  },
};
export default task;
