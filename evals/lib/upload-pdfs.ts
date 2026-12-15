/** Made-up PDFs for the upload tasks. Every company, number and figure is invented. */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { jsPDF } from "jspdf";
import { buildInvoicePdf } from "../../src/lib/invoice/build-pdf";
import type { InvoiceTitle } from "../../src/lib/invoice/invoice-record";
import { EVAL_CUSTOMERS } from "./fixtures";
import type { TaskResult } from "./types";

const LOGO = new Uint8Array(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public", "hoya-logo.png")));

export const customer = (code: string) => EVAL_CUSTOMERS.find((c) => c.code === code)!;

/** A document in this app's own layout (the one an ad-hoc invoice is usually copied from). */
export async function appStyle(o: { number: string; date: string; code: string; title: InvoiceTitle; description: string; month: string; amount: number }) {
  const c = customer(o.code);
  return new Uint8Array(
    await buildInvoicePdf({
      title: o.title,
      invoiceNumber: o.number,
      invoiceDate: o.date,
      customer: { name: c.name, addressLines: c.addressLines, tradingPartnerId: c.tradingPartnerId },
      paymentTerms: c.paymentTerms,
      description: o.description,
      monthLabel: o.month,
      amount: o.amount,
      logoPng: LOGO,
    })
  );
}

/** A hand-made document: each string is one printed line, a tab moves to the next column. */
export function handMade(lines: string[]): Uint8Array {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  doc.setFontSize(10);
  lines.forEach((line, i) => line.split("\t").forEach((part, col) => part && doc.text(part, [40, 300, 440][col] ?? 500, 60 + i * 18)));
  return new Uint8Array(doc.output("arraybuffer"));
}

/** The "To:" block of a registered company, as lines. */
export const toBlock = (code: string): string[] => {
  const c = customer(code);
  return ["To:", c.name, ...c.addressLines, `Trading Partner ID: ${c.tradingPartnerId}`];
};

type Fields = NonNullable<TaskResult["inputs"][number]["upload"]>["invoices"][number]["fields"];

/**
 * The rule every upload task holds the reader to: **right, or left empty** - and the fields in
 * `must` actually read. A title the reader could not find is its default, so it is held to the truth.
 */
export function checkFields(result: TaskResult, truth: Record<string, Fields>, must: (keyof Fields)[] = []): string[] {
  const failures: string[] = [];
  for (const input of result.inputs) {
    const want = truth[input.label];
    if (!want) continue;
    const got = input.upload?.invoices[0]?.fields;
    if (!got) {
      failures.push(`${input.label}: nothing was read`);
      continue;
    }
    for (const key of Object.keys(want) as (keyof Fields)[]) {
      const empty = got[key] === "" || got[key] === 0;
      if (got[key] !== want[key] && !empty) failures.push(`${input.label}: ${key} is WRONG - ${JSON.stringify(got[key])}, the document says ${JSON.stringify(want[key])}`);
      else if (empty && must.includes(key)) failures.push(`${input.label}: ${key} was not read`);
    }
  }
  return failures;
}
