import { buildInvoicePdf, countWrappedNoteLines } from "../../../src/lib/invoice/build-pdf";
import { MAX_NOTE_LINES } from "../../../src/lib/invoice/description-note";
import { validateIssueRequest } from "../../../src/lib/invoice/invoice-record";
import { MAX_ATTACHMENT_BYTES, screenAttachment } from "../../../src/lib/notify/attachments";
import { customer } from "../../lib/upload-pdfs";
import type { EvalTask } from "../../lib/types";

/**
 * The extra files of a notice mail and the lines added under a Description - everything about them that does not
 * need Dataverse or Graph. Every file name and figure is made up. The work is done in `inputs` (it is async) and
 * `checks` reports what it found.
 */
const failures: string[] = [];
const fail = (message: string) => failures.push(message);
const MB = 1024 * 1024;

function screen() {
  const ok = (name: string, size = 1000, chosen: Array<{ name: string; size: number }> = []) => {
    const r = screenAttachment({ name, size }, chosen);
    if ("problem" in r) fail(`${name} (${size} B) was refused: ${r.problem}`);
  };
  const refused = (name: string, size = 1000, chosen: Array<{ name: string; size: number }> = []) => {
    const r = screenAttachment({ name, size }, chosen);
    return "problem" in r ? r.problem : (fail(`${name} (${size} B) was accepted, it should be refused`), "");
  };
  for (const name of ["order.pdf", "spec.xlsx", "spec.XLSM", "memo.docx", "photo.png", "scan.JPG", "list.csv", "note.txt"]) ok(name);
  for (const name of ["tool.exe", "run.js", "readme", "x.pdf.exe", "constructor", "archive.zip", "macro.bat"]) refused(name);
  refused("empty.pdf", 0);
  refused("order.pdf", 1000, [{ name: "order.pdf", size: 1000 }]);
  ok("order.pdf", 1001, [{ name: "order.pdf", size: 1000 }]);
  const tooBig = refused("big.pdf", MAX_ATTACHMENT_BYTES + 1);
  if (!/\d+(\.\d)? (KB|MB|B)/.test(tooBig)) fail(`the "too big" sentence has no size in it: ${tooBig}`);
  const first = { name: "a.pdf", size: Math.floor(1.5 * MB) };
  ok("b.pdf", Math.floor(1.1 * MB), [first]);
  refused("c.pdf", Math.floor(1.5 * MB), [first]);
}

async function pdfText(bytes: Uint8Array): Promise<string> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const content = await (await doc.getPage(1)).getTextContent();
  return content.items.map((i) => ("str" in i ? i.str : "")).filter((s) => s.trim()).join("\n");
}

async function notes() {
  const c = customer("HOGV2");
  const base = {
    title: "INVOICE" as const,
    invoiceNumber: "HYM1AC2026-001",
    invoiceDate: "30-Nov-2026",
    customer: { name: c.name, addressLines: c.addressLines, tradingPartnerId: c.tradingPartnerId },
    paymentTerms: c.paymentTerms,
    description: "Reimbursement for the payment of Machinery and Equipment",
    monthLabel: "Nov-26",
    amount: 242550,
  };
  const lines = (n: number) => Array.from({ length: n }, (_, i) => `Remark line ${i + 1}`);

  // The issue route's own check.
  const request = (note: string) =>
    validateIssueRequest({ invoiceDate: "2026-11-30", monthLabel: "Nov-26", items: [{ claimTo: "HOGV2", title: "INVOICE", description: base.description, amount: 242550, descriptionNote: note }] });
  const eight = request(lines(MAX_NOTE_LINES).join("\n"));
  if (!eight.ok) fail(`${MAX_NOTE_LINES} lines were refused: ${eight.error}`);
  if (request(lines(MAX_NOTE_LINES + 1).join("\n")).ok) fail(`${MAX_NOTE_LINES + 1} lines were accepted`);
  const spaced = request("first\n\n   \nsecond\r\n");
  if (!spaced.ok || spaced.value.items[0].descriptionNote !== "first\nsecond") fail("blank lines were not taken out of the note");
  if (request("x".repeat(1001)).ok) fail("a note over 1,000 characters was accepted");

  // The PDF.
  const withNote = await pdfText(await buildInvoicePdf({ ...base, descriptionNote: "PO No. 4500012345\n\n" + "A long remark that has to wrap onto the next line of the table because it does not fit. ".repeat(2) }));
  if (!withNote.includes("PO No. 4500012345")) fail("the note is not in the PDF");
  if ((withNote.match(/\nTotal\n/g) ?? []).length !== 1) fail("the Total is not printed exactly once");
  const wrapped = withNote.split("\n").filter((l) => /remark|table because|fit\./.test(l));
  if (wrapped.length < 2) fail("a long note line was not wrapped");
  const many = await pdfText(await buildInvoicePdf({ ...base, descriptionNote: lines(12).join("\n") }));
  const printed = many.split("\n").filter((l) => l.startsWith("Remark line")).length;
  if (printed !== MAX_NOTE_LINES) fail(`12 note lines printed ${printed}, expected ${MAX_NOTE_LINES}`);
  // Eight lines that each wrap: the screen's own count must see more than 8, so the issue is refused before a line is cut off.
  const long = Array.from({ length: MAX_NOTE_LINES }, () => "A long remark that has to wrap onto the next line of the table because it does not fit.").join("\n");
  if ((await countWrappedNoteLines(long)) <= MAX_NOTE_LINES) fail("eight long lines were counted as fitting");
  if ((await countWrappedNoteLines(lines(MAX_NOTE_LINES).join("\n"))) !== MAX_NOTE_LINES) fail("eight short lines were not counted as eight");
  const none = await buildInvoicePdf(base);
  const plain = await pdfText(none);
  if (plain.includes("Remark")) fail("an invoice without a note prints one");
  if (!plain.includes(base.description)) fail("the description is missing from the PDF");
}

const task: EvalTask = {
  name: "attachments-and-notes",
  kind: "upload",
  firstSequence: 1,
  inputs: async () => {
    failures.length = 0;
    screen();
    await notes();
    return [];
  },
  checks: () => [...failures],
};
export default task;
