/**
 * The mail that tells a site's accounting an invoice has been issued to it.
 *
 * One message per company, listing every invoice issued to it in the batch - HOGV is charged
 * for patent and for patent (New Business) in the same month and gets one mail, not two.
 * Wording and layout come from `mail-shell`, like every other mail this app sends.
 */

import { formatAmount } from "@/lib/utils/format";
import { formatInvoiceDate } from "@/lib/invoice/dates";
import { signedAmount, type InvoiceTitle } from "@/lib/invoice/invoice-record";
import { COOL_GREY, HOYA_BLUE, WARM_BLACK, escapeHtml, renderMailShell } from "./mail-shell";

export interface InvoiceNoticeLine {
  number: string;
  title: InvoiceTitle;
  description: string;
  /** Whole yen, as the document prints it - a CREDIT NOTE's without its sign. */
  amount: number;
}

/**
 * What the batch is called, by the titles in it: a CREDIT NOTE must not be announced as an invoice
 * (2026-12-02). INVOICE and DEBIT NOTE are both "invoice" here, as they always were.
 */
function documentWords(lines: InvoiceNoticeLine[]): { subject: string; plural: string; named: string } {
  const credits = lines.filter((l) => l.title === "CREDIT NOTE").length;
  const invoices = lines.length - credits;
  const invoiceWord = invoices > 1 ? "invoices" : "invoice";
  const creditWord = credits > 1 ? "credit notes" : "credit note";
  if (credits === 0) return { subject: "Invoice", plural: "invoices", named: invoiceWord };
  if (invoices === 0) return { subject: "Credit note", plural: "credit notes", named: creditWord };
  return { subject: "Invoice and credit note", plural: "documents", named: `${invoiceWord} and ${creditWord}` };
}
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** `¥1,234` / `-¥1,234` */
const yen = (n: number) => `${n < 0 ? "-" : ""}¥${formatAmount(Math.abs(n), 0)}`;

export interface InvoiceNoticeInput {
  customerName: string;
  /** `2026-10-31` */
  invoiceDate: string;
  /** `Oct-26` */
  monthLabel: string;
  invoices: InvoiceNoticeLine[];
  /** Whether the PDFs travel with the message. */
  attached: boolean;
  /** Who is sending - the person who issued. */
  senderName: string;
  /** `window.location.origin` - the link has to point at the deployment in use. */
  origin: string;
}

/**
 * **The notice is still being tested** (2026-11-23): while this is true the subject starts with `[TEST]` and a
 * banner heads the message, so nobody at a site mistakes it for a real notice. Switch it off here, once, when
 * the mail goes live.
 */
export const NOTICE_TEST_MODE = true;

const TEST_BANNER_HTML = `
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 16px">
    <tr>
      <td style="padding:12px 16px;background:#fff8e6;border:2px solid #f59e0b;border-radius:8px;font-size:15px;font-weight:700;color:${WARM_BLACK}">
        TEST &mdash; this is a test message from Invoice Portal, not a real invoice notice. Please ignore it.
      </td>
    </tr>
  </table>`;

const TD = `padding:8px 10px;border-bottom:1px solid #e3e8ee;font-size:13px;color:${WARM_BLACK}`;

export function buildInvoiceNotice(input: InvoiceNoticeInput): { subject: string; html: string } {
  const [year, month, day] = input.invoiceDate.split("-").map(Number);
  const date = formatInvoiceDate({ year, month, day });
  // A credit note counts against the invoices of the same mail: the total is what the company owes, net.
  const total = input.invoices.reduce((sum, line) => sum + signedAmount(line.title, line.amount), 0);
  const hasCredit = input.invoices.some((line) => line.title === "CREDIT NOTE");
  const numbers = input.invoices.map((line) => line.number);
  const words = documentWords(input.invoices);
  const many = input.invoices.length > 1;

  const baseSubject =
    numbers.length <= 3
      ? `${words.subject} issued: ${numbers.join(", ")} (${input.monthLabel})`
      : `${numbers.length} ${words.plural} issued (${input.monthLabel})`;
  const subject = NOTICE_TEST_MODE ? `[TEST] ${baseSubject}` : baseSubject;

  // The scheme is checked, then the URL escaped - see `invite-mail.ts`. The path is a literal.
  const origin = /^https?:\/\//i.test(input.origin) ? input.origin : "";
  const portalLink = escapeHtml(`${origin}/invoices`);
  const rows = input.invoices
    .map(
      (line) => `
        <tr>
          <td style="${TD};white-space:nowrap">${escapeHtml(line.number)}${
            line.title === "CREDIT NOTE" ? `<br><span style="font-size:11px;font-weight:700;color:${HOYA_BLUE}">CREDIT NOTE</span>` : ""
          }</td>
          <td style="${TD}">${escapeHtml(line.description)}</td>
          <td style="${TD};text-align:right;white-space:nowrap">${line.title === "CREDIT NOTE" ? "-" : ""}&yen;${formatAmount(line.amount, 0)}</td>
        </tr>`
    )
    .join("");

  const appendixHtml = `
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:16px 0 8px;border-collapse:collapse">
      <tr>
        <td style="padding:8px 10px;border-bottom:2px solid ${HOYA_BLUE};font-size:12px;font-weight:700;color:${COOL_GREY}">NO.</td>
        <td style="padding:8px 10px;border-bottom:2px solid ${HOYA_BLUE};font-size:12px;font-weight:700;color:${COOL_GREY}">DESCRIPTION</td>
        <td style="padding:8px 10px;border-bottom:2px solid ${HOYA_BLUE};font-size:12px;font-weight:700;color:${COOL_GREY};text-align:right">AMOUNT (JPY)</td>
      </tr>${rows}
    </table>`;

  const html = renderMailShell({
    eyebrow: `${NOTICE_TEST_MODE ? "TEST - " : ""}${capital(words.named)} issued`,
    bodyHtml: `${NOTICE_TEST_MODE ? TEST_BANNER_HTML : ""}
      <p style="margin:0 0 12px">Dear ${escapeHtml(input.customerName)} Accounting team,</p>
      <p style="margin:0">
        HOYA CORPORATION MD Section Accounting has issued the following ${words.named}
        to ${escapeHtml(input.customerName)}${input.attached ? `. The PDF${many ? "s are" : " is"} attached.` : "."}
      </p>
      <p style="margin:12px 0 0">
        You can also see ${many ? `these ${words.plural}` : `this ${words.named}`} in Invoice Portal: sign in with your Microsoft 365 account.
        You will see only the invoices of the companies registered to you.
      </p>`,
    facts: [
      { label: "Invoice date", value: date },
      { label: "Claim month", value: input.monthLabel },
      // With a credit note in the mail the figure is net of it, and says so.
      { label: hasCredit && many ? "Net total" : "Total", value: yen(total), strong: true },
    ],
    appendixHtml,
    ctaLabel: "Open Invoice Portal",
    ctaHref: portalLink,
    footnote: `Sent from Invoice Portal by ${input.senderName}. If you cannot sign in, ask the sender to register you. Replying to this message will reach the sender, not the app.`,
  });
  return { subject, html };
}
