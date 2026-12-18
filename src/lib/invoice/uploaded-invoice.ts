/**
 * **An invoice made outside the app and uploaded as a PDF** (the irregular ones). The number is taken
 * here first (a "Reserved" record), the document is made by hand with it, and the PDF is uploaded and
 * filled into that record. Pure functions, shared by the upload screen and its routes.
 */

import { customerFromPdfLines } from "./customer-from-pdf";
import { INVOICE_NUMBER_PREFIX } from "./invoice-number";
import { INVOICE_LIMITS, TITLE_VALUES, type InvoiceTitle } from "./invoice-record";

/** One file. The hosting refuses a request body over 4.5 MB, and a request carries one file and its figures. */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

/**
 * A PDF whose number an issued or cancelled invoice already has is refused. Set to true only for a trial:
 * it is then saved as `...-TEST` instead (on 2026-12-14 the owner chose this for the trial; on 2026-12-15, having
 * seen a duplicate go through, the owner asked for the refusal).
 */
export const ALLOW_TEST_DUPLICATES = false;

const NUMBER_PATTERN = new RegExp(`^${INVOICE_NUMBER_PREFIX}(\\d{4})-(\\d{3})$`);

/** `HYM1AC2026-199` as its parts; `null` for anything else (a `-TEST` number included). */
export function splitNumber(value: string): { fiscalYear: number; sequence: number } | null {
  const match = NUMBER_PATTERN.exec(value);
  return match && Number(match[2]) > 0 ? { fiscalYear: Number(match[1]), sequence: Number(match[2]) } : null;
}

/** The `attempt`-th spare name of a used number: `-TEST`, `-TEST2`... */
export const testNumber = (number: string, attempt: number): string => `${number}-TEST${attempt > 1 ? attempt : ""}`;

export const isTestNumber = (number: string): boolean => /-TEST\d*$/.test(number);

/** A breakdown file is told by its name (`199_detail_20261130.pdf`); every other PDF is an invoice. */
export const isDetailFileName = (name: string): boolean => /detail|明細/i.test(name);

/**
 * Whether a breakdown file's name carries this invoice's number: the full number (`HYM1AC2026-199_detail`),
 * or - when the name has no full number - one stand-alone three-digit running number (`199_detail_20261130`).
 * A count (`Detail of 2 engineers`), a month (`11月分`) or another year's number is not a match: a breakdown
 * on the wrong invoice is worse than one the person has to add by hand.
 */
export function detailBelongsTo(fileName: string, number: string): boolean {
  const parts = splitNumber(number);
  if (!parts) return false;
  const full = fileName.match(new RegExp(`${INVOICE_NUMBER_PREFIX}\\d{4}-\\d{3}`, "gi"));
  if (full) return full.length === 1 && full[0].toUpperCase() === number;
  const running = fileName.match(/(?<!\d)\d{3}(?!\d)/g);
  return running !== null && running.length === 1 && Number(running[0]) === parts.sequence;
}

/** A date that exists (`31-Nov` and `30-Feb` do not): `Date.parse` rolls them over instead of refusing. */
export function isRealDate(year: number, month: number, day: number): boolean {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** What the screen could read off the document. Anything not found is empty, for the person to type. */
export interface ReadInvoice {
  number: string;
  /** `2026-11-30` */
  invoiceDate: string;
  title: InvoiceTitle;
  customerName: string;
  tradingPartnerId: string;
  description: string;
  /** The Description cell below its first line, one per line; "" when there is none or it is unclear. */
  descriptionNote: string;
  monthLabel: string;
  /** Whole yen without a sign; 0 when not read. */
  amount: number;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** "DATE:" or "Invoice Date:", but not "Due Date:". */
const DATE = /\b(?<!due\s)DATE\s*:\s*(\d{1,2})[-\s]([A-Za-z]{3})[-\s](\d{4})/i;
const NUMBER = new RegExp(`\\b${INVOICE_NUMBER_PREFIX}\\d{4}-\\d{3}\\b`);
/** The heading, alone on its line or followed by the number (`DEBIT NOTE   NO: ...`). */
const TITLE = /^(INVOICE|DEBIT\s+NOTE|CREDIT\s+NOTE)(?:\s+NO\.?\s*:.*)?$/i;
const NUMBER_LABEL = /\bNO\.?\s*:/i;
/** `-¥1,234`, `¥-1,234` or `¥1,234`. */
const YEN = String.raw`-?\s?[¥￥\\]\s?-?[\d,]+`;
const ROW = new RegExp(String.raw`^(.*\S)\s+([A-Z][a-z]{2}-\d{2})\s+(${YEN})$`);
/** `Total  ¥1`, `Total (JPY)  ¥1`, `Total: ¥1`, `Grand Total  ¥1` - not `Subtotal`. */
const TOTAL = new RegExp(String.raw`^(?:Grand\s+)?Total\b[^\d¥￥\\-]*(${YEN})$`, "i");

/**
 * What stands under the first line of the Description cell: the lines between the one row and the Total.
 * With no Total line, or with several rows (which text belongs to which is not ours to guess), nothing - never a guess.
 */
function noteFromLines(lines: string[], rowCount: number): string {
  const at = lines.findIndex((l) => ROW.test(l));
  const end = lines.findIndex((l, i) => i > at && TOTAL.test(l));
  if (rowCount !== 1 || at < 0 || end < 0) return "";
  const note = lines.slice(at + 1, end).map((l) => l.trim()).filter(Boolean).join("\n");
  return note.length <= INVOICE_LIMITS.descriptionNote ? note : "";
}

/** Read an invoice off the first page's lines (`readPdfLines()`). */
export function invoiceFromPdfLines(lines: string[]): ReadInvoice {
  const first = (pattern: RegExp) => lines.map((l) => pattern.exec(l)).find(Boolean) ?? null;

  const date = first(DATE);
  const month = date ? MONTHS.indexOf(date[2].toLowerCase()) + 1 : 0;
  const titleLine = first(TITLE)?.[1].toUpperCase().replace(/\s+/g, " ");
  const to = customerFromPdfLines(lines);
  const rows = lines.map((l) => ROW.exec(l)).filter((m): m is RegExpExecArray => m !== null);
  const row = rows[0] ?? null;
  // Without a total line the one row is the amount; with several rows, which to take is not ours to guess.
  const amountText = first(TOTAL)?.[1] ?? (rows.length === 1 ? row![3] : "");
  const negative = amountText.includes("-");

  // The number is the one on the "NO:" line; else the only number in the document (a credit note may quote another).
  const labelled = lines.find((l) => NUMBER_LABEL.test(l) && NUMBER.test(l));
  const distinct = [...new Set(lines.map((l) => NUMBER.exec(l)?.[0]).filter(Boolean))];
  const number = (labelled && NUMBER.exec(labelled)?.[0]) || (distinct.length === 1 ? distinct[0]! : "");
  const real = date && month > 0 && isRealDate(Number(date[3]), month, Number(date[1]));

  return {
    number,
    invoiceDate: real ? `${date[3]}-${String(month).padStart(2, "0")}-${date[1].padStart(2, "0")}` : "",
    title: negative ? "CREDIT NOTE" : titleLine && Object.hasOwn(TITLE_VALUES, titleLine) ? (titleLine as InvoiceTitle) : "INVOICE",
    customerName: to.ok ? to.value.customer.name : "",
    tradingPartnerId: to.ok ? to.value.customer.tradingPartnerId : "",
    description: row?.[1] ?? "",
    descriptionNote: noteFromLines(lines, rows.length),
    monthLabel: row?.[2] ?? "",
    amount: Number(amountText.replace(/[^\d]/g, "")) || 0,
  };
}

/** What Register posts beside the file. */
export interface UploadRequest {
  number: string;
  invoiceDate: string;
  title: InvoiceTitle;
  customerCode: string;
  description: string;
  /** Optional: see `ReadInvoice.descriptionNote`. */
  descriptionNote: string;
  monthLabel: string;
  amount: number;
}

export function validateUpload(body: unknown): { ok: true; value: UploadRequest } | { ok: false; error: string } {
  if (typeof body !== "object" || body === null) return { ok: false, error: "The request is not valid." };
  const b = body as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

  const number = str(b.number).toUpperCase();
  if (!splitNumber(number)) return { ok: false, error: `The number must look like ${INVOICE_NUMBER_PREFIX}2026-199.` };
  const invoiceDate = str(b.invoiceDate);
  const [y, m, d] = invoiceDate.split("-").map(Number);
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(invoiceDate) || !isRealDate(y, m, d)) {
    return { ok: false, error: "The invoice date is not valid." };
  }
  if (typeof b.title !== "string" || !Object.hasOwn(TITLE_VALUES, b.title)) return { ok: false, error: "Choose a title." };
  const customerCode = str(b.customerCode);
  if (!customerCode) return { ok: false, error: "Choose a customer." };
  const description = str(b.description);
  if (!description || description.length > INVOICE_LIMITS.description) return { ok: false, error: "The description is not valid." };
  const descriptionNote = typeof b.descriptionNote === "string" ? b.descriptionNote.replace(/\r\n?/g, "\n").trim() : "";
  if (descriptionNote.length > INVOICE_LIMITS.descriptionNote) return { ok: false, error: "The description note is too long." };
  const monthLabel = str(b.monthLabel);
  if (!monthLabel || monthLabel.length > INVOICE_LIMITS.monthLabel) return { ok: false, error: "The month is not valid." };
  const amount = b.amount;
  if (typeof amount !== "number" || !Number.isInteger(amount) || amount <= 0 || amount > 9_999_999_999) {
    return { ok: false, error: "The amount must be a whole number of yen above zero." };
  }
  return { ok: true, value: { number, invoiceDate, title: b.title as InvoiceTitle, customerCode, description, descriptionNote, monthLabel, amount } };
}
