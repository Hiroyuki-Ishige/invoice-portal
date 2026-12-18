/**
 * The upload screen (`/invoices/upload`) without the screen: what is read off each dropped PDF, which
 * breakdown goes with which invoice, and what the checks before saving say. **Nothing is sent.**
 *
 * What is written once here because it lives in the page: the customer match (`customerCodeFor`), which
 * files are refused, and the attaching of breakdowns (`addFiles`).
 */
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { groupIntoLines, type PdfTextItem } from "../../src/lib/invoice/customer-from-pdf";
import { readPdfUpload } from "../../src/lib/invoice/pdf-upload";
import {
  MAX_UPLOAD_BYTES,
  detailBelongsTo,
  invoiceFromPdfLines,
  isDetailFileName,
  validateUpload,
  type ReadInvoice,
} from "../../src/lib/invoice/uploaded-invoice";
import { EVAL_CUSTOMERS } from "./fixtures";
import type { InputResult, UploadResult } from "./types";

/** `readPdfLines()` in Node: the same grouping over the first page. */
async function pdfLines(bytes: Uint8Array): Promise<string[]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await pdfjs.getDocument({ data: bytes.slice(), useSystemFonts: true, verbosity: 0 }).promise;
  const content = await (await doc.getPage(1)).getTextContent();
  const items: PdfTextItem[] = [];
  for (const item of content.items) if ("str" in item) items.push({ str: item.str, x: item.transform[4], y: item.transform[5] });
  return groupIntoLines(items);
}

function customerCodeFor(read: ReadInvoice): string {
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase() && a.trim() !== "";
  const match =
    EVAL_CUSTOMERS.find((c) => same(c.tradingPartnerId, read.tradingPartnerId)) ?? EVAL_CUSTOMERS.find((c) => same(c.name, read.customerName));
  return match?.code ?? "";
}

async function serverFile(name: string, bytes: Uint8Array): Promise<string> {
  const form = new FormData();
  form.set("file", new File([bytes as BlobPart], name));
  form.set("meta", "{}");
  const read = await readPdfUpload(new Request("https://example.invalid", { method: "POST", body: form }), MAX_UPLOAD_BYTES);
  return "error" in read ? read.error : "ok";
}

export async function runUpload(
  drops: Array<{ label: string; files: Array<{ name: string; bytes: Uint8Array }> }>,
  outDir: string
): Promise<InputResult[]> {
  const results: InputResult[] = [];
  for (const drop of drops) {
    const upload: UploadResult = { invoices: [], notes: [] };
    const usable = drop.files.filter((f) => {
      if (!/\.pdf$/i.test(f.name)) upload.notes.push(`${f.name}: only PDF files can be uploaded.`);
      else if (f.bytes.length > MAX_UPLOAD_BYTES) upload.notes.push(`${f.name}: larger than the limit.`);
      else return true;
      return false;
    });
    for (const file of usable.filter((f) => !isDetailFileName(f.name))) {
      let lines: string[] = [];
      try {
        lines = await pdfLines(file.bytes);
      } catch {
        upload.notes.push(`${file.name}: the PDF could not be read.`);
      }
      const read = invoiceFromPdfLines(lines);
      const fields = {
        number: read.number,
        invoiceDate: read.invoiceDate,
        title: read.title,
        customerCode: customerCodeFor(read),
        description: read.description,
        descriptionNote: read.descriptionNote,
        monthLabel: read.monthLabel,
        amount: read.amount,
      };
      const checked = validateUpload(fields);
      upload.invoices.push({
        file: file.name,
        lines,
        fields,
        detail: null,
        register: checked.ok ? "ok" : checked.error,
        serverFile: await serverFile(file.name, file.bytes),
      });
    }
    for (const file of usable.filter((f) => isDetailFileName(f.name))) {
      const entry = upload.invoices.find((e) => detailBelongsTo(file.name, e.fields.number));
      if (entry) entry.detail = file.name;
      else upload.notes.push(`${file.name}: no invoice here has its number.`);
    }
    for (const f of drop.files) await writeFile(path.join(outDir, `${drop.label}--${f.name}`), f.bytes);
    results.push({ label: drop.label, error: null, parsed: null, rd: null, invoices: [], unregistered: [], notices: [], issueCheck: null, upload });
  }
  return results;
}
