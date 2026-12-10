import { gaSheet, makeWorkbook } from "../../lib/workbook";
import type { EvalTask } from "../../lib/types";

/** Company codes typed in other widths and cases. Made up. */
const book = (companies: Array<[string, number, number]>) => makeWorkbook({ 請求: gaSheet({ year: 2026, month: 11 }, companies) });
const line = (n: number, code: string, amount: number, title = "INVOICE") => `HYM1AC2026-${n} ${code} ${amount} ${title} 2p | Monthly fee for general administration`;

const task: EvalTask = {
  name: "ga-company-variants",
  kind: "ga",
  firstSequence: 671,
  expect: {
    typed: {
      invoices: [line(671, "HOGV", 105000), line(672, "HOGV2", 210000), line(673, "HLAO", 315000, "DEBIT NOTE"), line(674, "HOMT", 420000), line(675, "HOMS-J", 525000)],
      unregistered: [],
      notices: 5,
    },
    "same-company-twice": { error: "twice" },
  },
  inputs: async () => [
    { label: "typed", file: await book([["ＨＯＧＶ", 100000, 0], ["hogv2", 200000, 0], [" HLAO ", 300000, 0], ["ＨＯＭＴ", 400000, 0], ["ＨＯＭＳ－Ｊ　※", 500000, 0]]) },
    { label: "same-company-twice", file: await book([["HOGV", 100000, 0], ["ＨＯＧＶ", 200000, 0]]) },
  ],
};
export default task;
