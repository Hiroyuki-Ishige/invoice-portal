import type { Customer } from "@/lib/invoice/customer-record";
import type { SavedInvoice } from "@/lib/invoice/invoice-record";
import { formatAmount } from "@/lib/utils/format";

export interface Built {
  url: string;
  fileName: string;
}

/**
 * The SWR keys of the two saved-invoice lists. **One spelling for the list and for the screens that
 * refresh it** - the issue screens refreshed `/api/invoices?status=` after the list had moved to
 * these two keys, so a newly issued invoice did not appear until the page was reloaded. The two lists are
 * read apart so neither can crowd the other out of the newest-N cap.
 */
export const ISSUED_INVOICES_KEY = "/api/invoices?status=open";
export const CANCELLED_INVOICES_KEY = "/api/invoices?status=cancelled";

export interface InvoiceListResponse {
  invoices: SavedInvoice[];
  truncated: boolean;
  limit: number;
}

export async function invoicesFetcher(url: string): Promise<InvoiceListResponse> {
  const response = await fetch(url);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `The invoices could not be read (${response.status}).`);
  return data;
}

/** A stored PDF of an uploaded invoice. */
export async function fetchInvoiceFile(id: string, kind: "invoice" | "detail"): Promise<Blob> {
  const response = await fetch(`/api/invoices/${id}/file?kind=${kind}`);
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || `The file could not be read (${response.status}).`);
  }
  return response.blob();
}

export async function customersFetcher(url: string): Promise<{ customers: Customer[] }> {
  const response = await fetch(url);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `The customers could not be read (${response.status}).`);
  return data;
}

/** The look of a form control on these screens (white with a black border, rule from the UI guide). */
export const FIELD =
  "rounded-md border border-slate-900 dark:border-slate-300 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-2.5 py-1.5 text-sm";

/** A claim as the review table shows it: `¥1,234`, or `-¥1,234` for a negative one (issued as a CREDIT NOTE). */
export const yenSigned = (amount: number): string => `${amount < 0 ? "-" : ""}¥${formatAmount(Math.abs(amount), 0)}`;

/** The Title cell of a negative claim: CREDIT NOTE, fixed rather than chosen. Outlined, one hue (UI guide). */
export const CREDIT_NOTE_CHIP =
  "inline-block px-2.5 py-1 rounded-md text-xs font-semibold border border-[#0057BC]/40 text-[#0057BC] dark:border-[#00A3DE]/50 dark:text-[#00A3DE]";
