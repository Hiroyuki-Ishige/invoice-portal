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

/** Figures and a date left as text. Made up. */
const task: EvalTask = {
  name: "ga-text-figures",
  kind: "ga",
  firstSequence: 691,
  expect: {
    "claim-text": { error: "C3) holds text" },
    "part-text": { error: "I3) holds text" },
    "multiplier-text": { error: "D3) holds text" },
    "table-text": { error: "H11) holds text" },
    "month-text": { error: "C7) holds text" },
  },
  inputs: async () => [
    { label: "claim-text", file: await book((c) => (c.C3 = "630,000")) },
    { label: "part-text", file: await book((c) => (c.I3 = "４００，０００")) },
    { label: "multiplier-text", file: await book((c) => (c.D3 = "× 1.05")) },
    { label: "table-text", file: await book((c) => (c[Object.keys(c).find((k) => c[k] === 225000)!] = "225,000")) },
    { label: "month-text", file: await book((c) => (c[lastWith(c, "Claim month").replace("B", "C")] = "2026/11")) },
  ],
};
export default task;
