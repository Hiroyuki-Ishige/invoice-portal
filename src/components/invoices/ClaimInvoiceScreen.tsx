"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import Link from "next/link";
import useSWR, { mutate } from "swr";
import { Download, FileSearch, Loader2 } from "lucide-react";
import { Header } from "@/components/ui/Header";
import { GlassCard } from "@/components/ui/GlassCard";
import { PRIMARY_ACTION_FILL } from "@/components/ui/Button";
import { InvoiceTabs } from "@/components/invoices/InvoiceTabs";
import { ExcelDropZone } from "@/components/invoices/ExcelDropZone";
import { DescriptionNoteButton, DescriptionNoteRow, noteTooLong, useDescriptionNotes } from "@/components/invoices/DescriptionNote";
import { StepGuide } from "@/components/invoices/StepGuide";
import { StagedFilesButton, StagedFilesRow, keepStagedFiles, useStagedFiles } from "@/components/invoices/StagedFiles";
import { NotifyPanel, type NotifyItem } from "@/components/invoices/NotifyPanel";
import { SavedInvoices } from "@/components/invoices/SavedInvoices";
import { SheetWarnings } from "@/components/invoices/SheetWarnings";
import { useOpenWorkbook } from "@/components/invoices/WorkbookPassword";
import { CREDIT_NOTE_CHIP, FIELD, ISSUED_INVOICES_KEY, customersFetcher, yenSigned, type Built } from "@/components/invoices/shared";
import type { Customer } from "@/lib/invoice/customer-record";
import { CHOSEN_TITLES, documentAmount, titleForClaim, type SavedInvoice } from "@/lib/invoice/invoice-record";
import type { YearMonth } from "@/lib/invoice/dates";
import type { InvoiceType } from "@/lib/invoice/invoice-record";
import type { Statement } from "@/lib/invoice/statement-record";
import { SheetReadError } from "@/lib/invoice/xlsx-sheet";
import { formatMonthLabel, lastDayOfMonth, parseDateInput, toDateInput } from "@/lib/invoice/dates";
import { openPdfInTab, renderDraftPdf, renderPdf } from "@/lib/invoice/render-pdf";
import type { DocumentTitle } from "@/lib/invoice/build-pdf";

/** One document of the month, as a workbook's reader hands it to the screen. */
export interface ClaimLine {
  /** What the Fee column says: `R&D`, `Patent (New Business)`. */
  label: string;
  claimTo: string;
  /** Whole yen, never 0; below zero is a CREDIT NOTE. */
  amount: number;
  /** What the invoice prints in its Description column. */
  description: string;
  statement?: Statement;
}

export interface ParsedClaimBook {
  claimMonth: YearMonth;
  lines: ClaimLine[];
  warnings: string[];
  /** What the screen says under the table about the Excel's own totals. */
  checkNote: string;
}

export interface ClaimInvoiceScreenProps {
  invoiceType: InvoiceType;
  heading: string;
  subtitle: string;
  /** Which file to choose and which sheets are read. */
  uploadHelp: string;
  inputId: string;
  parse: (file: ArrayBuffer) => Promise<ParsedClaimBook>;
}

/**
 * Upload a monthly workbook, choose INVOICE / DEBIT NOTE per document, and get one PDF each -
 * the screen of Patent & R&D and of general administration.
 *
 * Same flow as the expense invoices (`/invoices`): issuing saves the invoice in Dataverse and
 * takes the next number automatically; the PDF is made from what was saved. A company can be
 * charged twice in a month (HOGV: patent and patent for new business), so everything here is
 * keyed by the row, never by the company code.
 */
export function ClaimInvoiceScreen({ invoiceType, heading, subtitle, uploadHelp, inputId, parse }: ClaimInvoiceScreenProps) {
  const { openWorkbook, passwordDialog } = useOpenWorkbook();
  const { data: customerData, error: customerError } = useSWR("/api/customers", customersFetcher, {
    revalidateOnFocus: false,
  });
  const customerByCode = new Map((customerData?.customers ?? []).map((c) => [c.code.toLowerCase(), c]));
  const [fileName, setFileName] = useState("");
  const [claim, setClaim] = useState<ParsedClaimBook | null>(null);
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const [dateText, setDateText] = useState("");
  const [titles, setTitles] = useState<Record<number, DocumentTitle>>({});
  const descNotes = useDescriptionNotes();
  const staged = useStagedFiles();
  const [building, setBuilding] = useState(false);
  /** Set once something has been issued from the file on screen; a new file starts over. The Issue button stays off until then (a second press would take new numbers for the same documents). */
  const [issuedDone, setIssuedDone] = useState(false);
  const [issueFailures, setIssueFailures] = useState<string[]>([]);
  const [numbers, setNumbers] = useState<Record<number, string>>({});
  const [built, setBuilt] = useState<Record<number, Built>>({});
  /** What was just issued, for the notification mails. */
  const [notifyItems, setNotifyItems] = useState<NotifyItem[]>([]);

  // Object URLs hold the file in memory until they are let go.
  const builtRef = useRef(built);
  /** The mail step that appears below after issuing - scrolled to, because issuing sends nothing by itself. */
  const notifyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    builtRef.current = built;
  }, [built]);
  useEffect(() => () => Object.values(builtRef.current).forEach((b) => URL.revokeObjectURL(b.url)), []);

  function clearBuilt() {
    Object.values(builtRef.current).forEach((b) => URL.revokeObjectURL(b.url));
    setBuilt({});
    setNumbers({});
    setNotifyItems([]);
  }

  /** Drop the file read and start over; nothing has been issued, so nothing is lost. */
  function cancel() {
    setError("");
    setFileName("");
    setClaim(null);
    setIssueFailures([]);
    clearBuilt();
    descNotes.reset();
    staged.reset();
  }

  async function onFile(file: File) {
    setError("");
    setIssuedDone(false);
    setClaim(null);
    clearBuilt();
    descNotes.reset();
    staged.reset();
    setFileName(file.name);
    setReading(true);
    try {
      const parsed = await parse(await openWorkbook(file));
      setClaim(parsed);
      setDateText(toDateInput(lastDayOfMonth(parsed.claimMonth)));
      setTitles({});
    } catch (e) {
      setError(e instanceof SheetReadError ? e.message : "Something went wrong while reading the file.");
    } finally {
      setReading(false);
    }
  }

  const date = parseDateInput(dateText);

  const rows = (claim?.lines ?? []).map((line, index) => ({ line, index, customer: customerByCode.get(line.claimTo.toLowerCase()) }));
  const creatable = rows.filter((r) => r.customer);
  // What was chosen on this screen, else the customer's default (Admin > Customers). A negative claim is a CREDIT NOTE.
  const titleOf = (row: { line: ClaimLine; index: number; customer?: Customer }): DocumentTitle =>
    titleForClaim(row.line.amount, titles[row.index] || row.customer?.defaultTitles[invoiceType] || "INVOICE");
  const canBuild = !!claim && !!date && creatable.length > 0 && !building && !issuedDone;
  const sum = claim ? claim.lines.reduce((a, l) => a + l.amount, 0) : 0;

  /** Preview one row: the issued document once there is one, otherwise a draft (no number taken). */
  async function preview({ line, index, customer }: { line: ClaimLine; index: number; customer?: Customer }) {
    if (!claim || !date || !customer) return;
    setError("");
    const issued = built[index];
    if (issued) {
      // Already issued: show that document, with its number, not a draft.
      window.open(issued.url, "_blank");
      return;
    }
    try {
      await openPdfInTab(() =>
        renderDraftPdf({
          title: titleOf({ line, index, customer }),
          invoiceDate: date,
          monthLabel: formatMonthLabel(claim.claimMonth),
          customer,
          description: line.description,
          descriptionNote: descNotes.noteOf(String(index)),
          amount: documentAmount(line.amount),
          statement: line.statement,
        })
      );
    } catch {
      setError("The preview could not be made.");
    }
  }

  async function build() {
    if (!claim || !date) return;
    setBuilding(true);
    setError("");
    setIssueFailures([]);
    clearBuilt();
    try {
      const tooLong = await noteTooLong(creatable.map(({ line, index }) => ({ label: line.claimTo, note: descNotes.noteOf(String(index)) })));
      if (tooLong) {
        setError(tooLong);
        return;
      }
      const response = await fetch("/api/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceDate: dateText,
          monthLabel: formatMonthLabel(claim.claimMonth),
          items: creatable.map(({ line, index, customer }) => ({
            claimTo: line.claimTo,
            title: titleOf({ line, index, customer }),
            description: line.description,
            descriptionNote: descNotes.noteOf(String(index)),
            amount: documentAmount(line.amount),
            ...(line.statement ? { statement: line.statement } : {}),
          })),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok && response.status !== 207) {
        setError(data.error || "The invoices could not be issued.");
        return;
      }
      const issued = (data.invoices ?? []) as SavedInvoice[];
      if (issued.length > 0) setIssuedDone(true);
      const itemIndexes = (data.itemIndexes ?? []) as number[];
      setIssueFailures(
        ((data.failed ?? []) as Array<{ claimTo: string; index: number; error: string }>).map((f) => {
          const row = creatable[f.index];
          return `${f.claimTo} (${row ? row.line.label : "?"}): ${f.error}`;
        })
      );

      const nextBuilt: Record<number, Built> = {};
      const nextNumbers: Record<number, string> = {};
      const nextNotify: NotifyItem[] = [];
      for (const [n, invoice] of issued.entries()) {
        const row = creatable[itemIndexes[n]];
        if (!row) continue;
        const blob = await renderPdf(invoice, row.line.description);
        nextBuilt[row.index] = { url: URL.createObjectURL(blob), fileName: `${invoice.number}.pdf` };
        nextNumbers[row.index] = invoice.number;
        nextNotify.push({ invoice, description: row.line.description, fileUrl: nextBuilt[row.index].url, fileName: `${invoice.number}.pdf` });
      }
      setBuilt(nextBuilt);
      setNumbers(nextNumbers);
      // Files picked on the rows are saved with their invoices before step 3 opens, so it lists them as kept.
      const keepProblem = await keepStagedFiles(
        staged,
        issued.flatMap((invoice, n) => (creatable[itemIndexes[n]] ? [{ rowKey: String(creatable[itemIndexes[n]].index), invoiceId: invoice.id, number: invoice.number }] : []))
      );
      if (keepProblem) setError(keepProblem);
      flushSync(() => setNotifyItems(nextNotify));
      if (nextNotify.length > 0) notifyRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      await mutate(ISSUED_INVOICES_KEY);
    } catch {
      setError("Something went wrong while issuing the invoices. Check the list below before trying again.");
    } finally {
      setBuilding(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-white dark:bg-[#2D2A28]">
      <Header />
      {passwordDialog}
      <main className="flex-1 py-6 md:py-8 px-3 md:px-6">
        <div className="max-w-5xl mx-auto space-y-4 md:space-y-6">
          <InvoiceTabs />
          <div>
            <h1 className="text-2xl md:text-3xl font-bold text-[#2D2A28] dark:text-white">{heading}</h1>
            <p className="text-sm md:text-base text-[#B0B5B5] mt-1">{subtitle}</p>
          </div>

          <StepGuide current={claim ? (issuedDone ? 3 : 2) : 1} />

          <GlassCard className="p-4 md:p-6 space-y-3">
            <h2 className="text-base font-semibold text-[#2D2A28] dark:text-white">1. Upload the Excel file</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {uploadHelp}
            </p>
            <ExcelDropZone id={inputId} fileName={fileName} reading={reading} onFile={onFile} />
            {error && (
              <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                {error}
              </p>
            )}
            {customerError && (
              <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                The customer list could not be loaded: {customerError.message}
              </p>
            )}
          </GlassCard>

          {claim && (
            <>
              <GlassCard className="p-4 md:p-6 space-y-4">
                <h2 className="text-base font-semibold text-[#2D2A28] dark:text-white">2. Review and issue</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 md:gap-4">
                  <label className="flex flex-col gap-1 text-sm text-slate-600 dark:text-slate-300">
                    Invoice date (Claim month: {formatMonthLabel(claim.claimMonth)})
                    <input
                      type="date"
                      className={`${FIELD} disabled:opacity-50`}
                      disabled={issuedDone}
                      value={dateText}
                      onChange={(e) => {
                        setDateText(e.target.value);
                        clearBuilt();
                      }}
                    />
                  </label>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Numbers are assigned automatically when the invoices are issued (HYM1AC{"{fiscal year}"}-{"{number}"}). Issuing saves them.
                </p>

                <SheetWarnings warnings={claim.warnings} />

                {claim.lines.length === 0 ? (
                  <p className="text-sm text-slate-600 dark:text-slate-300">Nothing to claim this month (every amount is 0).</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[900px] text-sm">
                      <thead>
                        <tr className="text-left text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
                          <th className="py-2 pr-3 font-semibold">Fee</th>
                          <th className="py-2 pr-3 font-semibold">Claim to</th>
                          <th className="py-2 pr-3 font-semibold">Customer</th>
                          <th className="py-2 pr-3 font-semibold text-right">Amount (JPY)</th>
                          <th className="py-2 pr-3 font-semibold">Title</th>
                          <th className="py-2 pr-3 font-semibold">Number</th>
                          <th className="py-2 pr-3 font-semibold">PDF</th>
                          <th className="py-2 font-semibold">Description</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map(({ line, index, customer }) => (
                          <Fragment key={index}>
                          <tr className="border-b border-slate-100 dark:border-slate-800 align-middle">
                            <td className="py-2 pr-3 text-slate-700 dark:text-slate-200" title={line.description}>
                              {line.label}
                              {(line.statement || line.amount < 0) && (
                                <span className="block text-xs text-slate-500 dark:text-slate-400">
                                  {line.amount < 0
                                    ? `Negative - a credit note, ${line.statement ? "2 pages" : "1 page"}`
                                    : line.statement?.layout === "allocation" || line.statement?.layout === "ga"
                                      ? "2 pages (with the allocation and A/C table)"
                                      : "2 pages (with the department table)"}
                                </span>
                              )}
                            </td>
                            <td className="py-2 pr-3 font-medium text-[#2D2A28] dark:text-white">{line.claimTo}</td>
                            <td className="py-2 pr-3 text-slate-700 dark:text-slate-200">
                              {customer ? (
                                customer.name
                              ) : !customerData ? (
                                // Not yet loaded, or could not be: neither is "not registered" (rule 6).
                                <span className="text-slate-500 dark:text-slate-400">
                                  {customerError ? "Customer list unavailable" : "Loading customers..."}
                                </span>
                              ) : (
                                <span className="text-red-600 dark:text-red-400">
                                  No customer registered with this code.{" "}
                                  <Link href="/admin/customers" className="underline">
                                    Register it in Admin &gt; Customers
                                  </Link>
                                </span>
                              )}
                            </td>
                            <td className="py-2 pr-3 text-right tabular-nums">{yenSigned(line.amount)}</td>
                            <td className="py-2 pr-3">
                              {customer && line.amount < 0 ? (
                                <span className={CREDIT_NOTE_CHIP} title="A negative amount is issued as a credit note">
                                  CREDIT NOTE
                                </span>
                              ) : customer && (
                                <select
                                  className={`${FIELD} disabled:opacity-50`}
                                  disabled={issuedDone}
                                aria-label={`Title for ${line.claimTo} (${line.label})`}
                                  value={titleOf({ line, index, customer })}
                                  onChange={(e) => {
                                    setTitles((t) => ({ ...t, [index]: e.target.value as DocumentTitle }));
                                    clearBuilt();
                                  }}
                                >
                                  {CHOSEN_TITLES.map((t) => (
                                    <option key={t} value={t}>
                                      {t}
                                    </option>
                                  ))}
                                </select>
                              )}
                            </td>
                            <td className="py-2 pr-3 tabular-nums text-slate-600 dark:text-slate-300">{numbers[index] ?? ""}</td>
                            <td className="py-2 whitespace-nowrap">
                              {customer && (
                                <button
                                  type="button"
                                  onClick={() => preview({ line, index, customer })}
                                  disabled={!date}
                                  title={numbers[index] ? "Open the issued invoice" : "Preview - no number is taken until it is issued"}
                                  className="inline-flex items-center gap-1 mr-3 text-[#0057BC] dark:text-[#00A3DE] hover:underline disabled:opacity-40"
                                >
                                  <FileSearch className="w-4 h-4" />
                                  Preview
                                </button>
                              )}
                              {built[index] && (
                                <a
                                  href={built[index].url}
                                  download={built[index].fileName}
                                  className="inline-flex items-center gap-1 text-[#0057BC] dark:text-[#00A3DE] hover:underline"
                                >
                                  <Download className="w-4 h-4" />
                                  Save
                                </a>
                              )}
                            </td>
                            <td className="py-2">
                              {customer && (
                                <div className="flex flex-wrap justify-end gap-1.5">
                                  <StagedFilesButton staged={staged} rowKey={String(index)} label={line.claimTo} disabled={issuedDone} />
                                  <DescriptionNoteButton notes={descNotes} rowKey={String(index)} label={line.claimTo} disabled={issuedDone} />
                                </div>
                              )}
                            </td>
                          </tr>
                          <DescriptionNoteRow notes={descNotes} rowKey={String(index)} label={line.claimTo} colSpan={8} disabled={issuedDone} />
                          <StagedFilesRow staged={staged} rowKey={String(index)} colSpan={8} disabled={issuedDone} />
                          </Fragment>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr>
                          <td className="pt-3 font-semibold text-[#2D2A28] dark:text-white" colSpan={3}>
                            Total
                          </td>
                          <td className="pt-3 text-right font-semibold tabular-nums text-[#2D2A28] dark:text-white">
                            {yenSigned(sum)}
                          </td>
                          <td colSpan={4} className="pt-3 pl-3 text-xs text-slate-500 dark:text-slate-400">
                            {claim.checkNote}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}
              </GlassCard>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={!canBuild}
                  onClick={build}
                  className={`inline-flex items-center gap-2 px-6 py-2.5 rounded-xl font-semibold transition-colors duration-300 ease-in-out disabled:opacity-40 disabled:cursor-not-allowed ${PRIMARY_ACTION_FILL}`}
                >
                  {building && <Loader2 className="w-4 h-4 animate-spin" />}
                  {building ? "Issuing..." : issuedDone ? "Issued" : "Issue invoices"}
                </button>
                {!building && !issuedDone && (
                  <button
                    type="button"
                    onClick={cancel}
                    className="px-6 py-2.5 rounded-xl font-semibold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 transition-colors duration-300 ease-in-out"
                  >
                    Cancel
                  </button>
                )}
                {issueFailures.length > 0 && (
                  <p role="alert" className="w-full text-sm text-red-600 dark:text-red-400">
                    Some could not be saved: {issueFailures.join("; ")}. Check the list below before issuing them again.
                  </p>
                )}
                {canBuild && !building && (
                  <p className="w-full text-xs text-slate-500 dark:text-slate-400">
                    Issuing only saves the invoices and takes their numbers. <strong className="font-semibold">No mail is sent</strong> - you choose what to send in step 3.
                  </p>
                )}
                {!canBuild && !building && (
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {issuedDone
                      ? notifyItems.length > 0
                        ? "Issued. No mail has been sent yet - send the notices in step 3 below."
                        : "Issued. Notices can be sent from Saved invoices below."
                      : !date
                      ? "Enter the invoice date."
                      : "No row has a registered customer."}
                  </span>
                )}
              </div>
            </>
          )}

          {notifyItems.length > 0 && (
            <div ref={notifyRef} className="scroll-mt-20">
              <NotifyPanel key={notifyItems.map((i) => i.invoice.id).join()} items={notifyItems} customers={customerData?.customers ?? []} onClose={() => setNotifyItems([])} />
            </div>
          )}

          <SavedInvoices />
        </div>
      </main>
    </div>
  );
}
