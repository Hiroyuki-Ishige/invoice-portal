import { gaSheet, makeWorkbook, refWith } from "../../lib/workbook";
import type { EvalTask } from "../../lib/types";

/** One fault per workbook, none of which may become an invoice. Made up. */
const sheet = () => gaSheet({ year: 2026, month: 11 }, [["HOGV", 400000, 200000], ["HLAO", 100000, 0]]);
const changed = (change: (cells: Record<string, unknown>) => void) => {
  const cells = sheet();
  change(cells);
  return makeWorkbook({ 請求: cells });
};

const task: EvalTask = {
  name: "ga-refusals",
  kind: "ga",
  firstSequence: 631,
  expect: {
    "part-changed": { error: "E3" },
    "claim-not-105": { error: "C3" },
    "company-twice": { error: "HOGV is in the claim list twice (B3 and B4)" },
    "department-renamed": { error: "Sample PR" },
    "ref-error": { error: "#REF!" },
    "table-row-changed": { error: "I9" },
    "no-sheet": { error: "年間" },
  },
  inputs: async () => [
    { label: "part-changed", file: await changed((c) => (c.I3 = 400100)) },
    { label: "claim-not-105", file: await changed((c) => (c.C3 = 640000)) },
    { label: "company-twice", file: await changed((c) => (c.B4 = "HOGV")) },
    { label: "department-renamed", file: await changed((c) => (c[Object.keys(c).filter((k) => c[k] === "Sample PR").pop()!] = "Other Dept")) },
    { label: "ref-error", file: await changed((c) => (c.C4 = { error: "#REF!" })) },
    { label: "table-row-changed", file: await changed((c) => (c[refWith(c as never, 375000)] = 375001)) },
    { label: "no-sheet", file: await makeWorkbook({ 年間: { A1: "x" } }) },
  ],
};
export default task;
