"use client";

import { useEffect, useRef, useState } from "react";
import useSWR, { mutate } from "swr";
import { AlertTriangle, FileText, Loader2, Paperclip, UploadCloud, X } from "lucide-react";
import { Header } from "@/components/ui/Header";
import { GlassCard } from "@/components/ui/GlassCard";
import { BusyRing } from "@/components/ui/Loading";
import { PRIMARY_ACTION_FILL } from "@/components/ui/Button";
import { useAuth } from "@/components/providers/AuthProvider";
import { InvoiceTabs } from "@/components/invoices/InvoiceTabs";
import { SavedInvoices } from "@/components/invoices/SavedInvoices";
import { CANCELLED_INVOICES_KEY, FIELD, ISSUED_INVOICES_KEY, customersFetcher, invoicesFetcher } from "@/components/invoices/shared";
import type { Customer } from "@/lib/invoice/customer-record";
import { toDateInput } from "@/lib/invoice/dates";
import { readPdfLines } from "@/lib/invoice/customer-from-pdf-browser";
import { TITLE_VALUES, type InvoiceTitle, type SavedInvoice } from "@/lib/invoice/invoice-record";
import {
  ALLOW_TEST_DUPLICATES,
  MAX_UPLOAD_BYTES,
  detailBelongsTo,
  invoiceFromPdfLines,
  isDetailFileName,
  splitNumber,
  validateUpload,
  type ReadInvoice,
} from "@/lib/invoice/uploaded-invoice";
import { mayCancelInvoices } from "@/lib/types/user-profile";

/** One dropped invoice, as read and then corrected by hand. */
interface Entry extends Omit<ReadInvoice, "amount"> {
  key: number;
  file: File;
  detail: File | null;
  /** The number written in the document; `number` is the one it will be registered as. */
  pdfNumber: string;
  /** The number is being typed by hand rather than picked. */
  typing: boolean;
  customerCode: string;
  /** Text while being typed. */
  amount: string;
  /** Why it could not be read or registered. */
  problem: string;
}

/** The customer of a document: by its Trading Partner ID, else by name. */
function customerCodeFor(read: ReadInvoice, customers: Customer[]): string {
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase() && a.trim() !== "";
  const match =
    customers.find((c) => same(c.tradingPartnerId, read.tradingPartnerId)) ?? customers.find((c) => same(c.name, read.customerName));
  return match?.code ?? "";
}

/** The "Type a number..." choice of the number list. */
const TYPE_NUMBER = "type";

const toRequest = (entry: Entry) => ({
  number: entry.number,
  invoiceDate: entry.invoiceDate,
  title: entry.title,
  customerCode: entry.customerCode,
  description: entry.description,
  descriptionNote: entry.descriptionNote,
  monthLabel: entry.monthLabel,
  amount: Number(entry.amount.replace(/[,\s]/g, "")),
});

/**
 * The number written in the PDF, when the invoice is to be registered under another one.
 * `taken`: that number is already in the list, so the file cannot go in (the PDF would contradict the record).
 * Otherwise the person is asked once before it is registered.
 */
function pdfNumberClash(entry: Entry, known: Map<string, SavedInvoice>): { taken: string; differs: boolean } {
  const pdf = entry.pdfNumber.trim().toUpperCase();
  const value = entry.number.trim().toUpperCase();
  const used = known.get(value);
  if (used && used.status !== "draft" && !ALLOW_TEST_DUPLICATES) {
    return { taken: `${value} is already in the invoice list. This file cannot be registered.`, differs: false };
  }
  if (!pdf || !splitNumber(pdf) || pdf === value) return { taken: "", differs: false };
  const invoice = known.get(pdf);
  if (!invoice) return { taken: "", differs: true };
  return {
    taken: invoice.status === "draft"
      ? `${pdf}, the number in the PDF, is a reserved number. Pick it under Register as, or take it out of the PDF.`
      : `${pdf}, the number in the PDF, is already in the invoice list. This file cannot be registered as ${value || "another number"}.`,
    differs: true,
  };
}

/** What will happen to this number, as far as the lists on screen know (the server decides). */
function numberNote(entry: Entry, known: Map<string, SavedInvoice>): string {
  const value = entry.number.trim().toUpperCase();
  if (!splitNumber(value)) return "";
  const invoice = known.get(value);
  const what = !invoice
    ? "Not reserved - the app's next number will move past it."
    : invoice.status === "draft"
      ? "Fills the reserved number."
      : ALLOW_TEST_DUPLICATES
        ? `Already used - it will be saved as ${value}-TEST.`
        : "Already used.";
  const differs = entry.pdfNumber && entry.pdfNumber !== value;
  return differs ? `${what} The PDF itself says ${entry.pdfNumber}.` : what;
}

/**
 * Invoices made outside the app (the irregular ones): take their numbers here first, then upload the
 * PDFs. What is read off each PDF is shown to be checked, and saved only on Register.
 */
export default function Page() {
  const { role, user } = useAuth();
  const mayIssue = mayCancelInvoices(role, user?.email);
  const { data: customerData, error: customerError } = useSWR("/api/customers", customersFetcher, { revalidateOnFocus: false });
  const { data: open } = useSWR(ISSUED_INVOICES_KEY, invoicesFetcher, { revalidateOnFocus: false });
  const { data: cancelled } = useSWR(CANCELLED_INVOICES_KEY, invoicesFetcher, { revalidateOnFocus: false });
  const customers = customerData?.customers ?? [];
  const known = new Map([...(open?.invoices ?? []), ...(cancelled?.invoices ?? [])].map((i) => [i.number, i]));
  const reserved = (open?.invoices ?? [])
    .filter((i) => i.status === "draft")
    .map((i) => i.number)
    .sort();

  /* The reserved number picked in the list: the next invoice file is registered as it, and picking
     another moves the file already read. A number no longer reserved is no longer picked. */
  const [picked, setPicked] = useState("");
  const target = reserved.includes(picked) ? picked : "";

  /* A number belongs to the fiscal year of the document's date, taken to be today's. Only in April and
     May can the document still be dated in the year before, so only then is it asked. */
  const today = new Date();
  const nearYearEnd = today.getMonth() === 3 || today.getMonth() === 4;
  const [lastYear, setLastYear] = useState(false);
  const [reserving, setReserving] = useState(false);
  /** The last Reserve result; a success is shown only while that number is still reserved (deleting it takes the message away). */
  const [reserveMessage, setReserveMessage] = useState({ text: "", failed: false, number: "" });

  const [entries, setEntries] = useState<Entry[]>([]);
  const [reading, setReading] = useState(false);
  const [notes, setNotes] = useState<string[]>([]);
  const [registering, setRegistering] = useState(false);
  const [done, setDone] = useState<string[]>([]);
  /** Files whose number differs from the PDF's, waiting for the person's yes. */
  const [asking, setAsking] = useState<{ file: string; pdf: string; value: string }[] | null>(null);
  const nextKey = useRef(1);

  const update = (key: number, change: Partial<Entry>) =>
    setEntries((list) => list.map((e) => (e.key === key ? { ...e, ...change, problem: change.problem ?? "" } : e)));

  const pick = (number: string) => {
    const next = number === highlighted[0] ? "" : number;
    setPicked(next);
    setEntries((list) =>
      list.map((e, i) => (i === 0 ? { ...e, number: next || e.pdfNumber, typing: false, problem: "" } : e))
    );
  };

  function attachDetail(key: number, file: File | undefined) {
    if (!file) return;
    if (!/\.pdf$/i.test(file.name)) update(key, { problem: `${file.name}: only PDF files can be uploaded.` });
    else if (file.size > MAX_UPLOAD_BYTES) update(key, { problem: `${file.name} is larger than ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.` });
    else update(key, { detail: file });
  }

  async function reserve() {
    setReserving(true);
    setReserveMessage({ text: "", failed: false, number: "" });
    try {
      const response = await fetch("/api/invoices/reserve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // The date only says which fiscal year; the PDF's own date replaces it on upload.
        body: JSON.stringify({
          invoiceDate:
            nearYearEnd && lastYear
              ? `${today.getFullYear()}-03-31`
              : toDateInput({ year: today.getFullYear(), month: today.getMonth() + 1, day: today.getDate() }),
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "The number could not be reserved.");
      await mutate(ISSUED_INVOICES_KEY);
      setReserveMessage({ text: `Reserved: ${result.number}`, failed: false, number: String(result.number) });
    } catch (e) {
      setReserveMessage({ text: e instanceof Error ? e.message : "The number could not be reserved.", failed: true, number: "" });
    } finally {
      setReserving(false);
    }
  }

  async function addFiles(files: File[]) {
    if (files.length === 0 || reading) return;
    setReading(true);
    setDone([]);
    const problems: string[] = [];
    const usable = files.filter((file) => {
      if (!/\.pdf$/i.test(file.name)) problems.push(`${file.name}: only PDF files can be uploaded.`);
      else if (file.size > MAX_UPLOAD_BYTES) problems.push(`${file.name}: larger than ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`);
      else return true;
      return false;
    });

    const added: Entry[] = [];
    for (const file of usable.filter((f) => !isDetailFileName(f.name))) {
      let read = invoiceFromPdfLines([]);
      let problem = "";
      try {
        const lines = await readPdfLines(file);
        read = invoiceFromPdfLines(lines);
        if (lines.length === 0) problem = "No text in this PDF (a scan?) - type the fields by hand.";
      } catch {
        problem = "The PDF could not be read - type the fields by hand.";
      }
      added.push({
        ...read,
        key: nextKey.current++,
        file,
        detail: null,
        pdfNumber: read.number,
        typing: false,
        customerCode: customerCodeFor(read, customers),
        amount: read.amount ? String(read.amount) : "",
        problem,
      });
    }

    if (target && entries.length === 0 && added.length > 0) added[0].number = target;

    // Each breakdown goes to the invoice whose number its name carries.
    const all = [...entries, ...added].map((e) => ({ ...e }));
    for (const file of usable.filter((f) => isDetailFileName(f.name))) {
      const entry = all.find((e) => detailBelongsTo(file.name, e.pdfNumber) || detailBelongsTo(file.name, e.number));
      if (entry) entry.detail = file;
      else problems.push(`${file.name}: no invoice here has its number. Add it under the invoice in step 3.`);
    }
    setEntries(all.sort((a, b) => a.number.localeCompare(b.number)));
    setNotes(problems);
    setReading(false);
  }

  /** One invoice per request, and its breakdown in another: each stays under the hosting's size limit. */
  async function register(confirmed = false) {
    // A number already in the list is refused outright; a different one is asked about once.
    const questions = entries
      .filter((e) => {
        const clash = pdfNumberClash(e, known);
        return clash.differs && !clash.taken;
      })
      .map((e) => ({ file: e.file.name, pdf: e.pdfNumber.trim().toUpperCase(), value: e.number.trim().toUpperCase() }));
    if (questions.length > 0 && !confirmed) {
      setAsking(questions);
      return;
    }
    setAsking(null);
    setRegistering(true);
    setDone([]);
    const registered: string[] = [];
    for (const entry of entries) {
      const clash = pdfNumberClash(entry, known);
      if (clash.taken) {
        update(entry.key, { problem: clash.taken });
        continue;
      }
      const request = toRequest(entry);
      const checked = validateUpload(request);
      if (!checked.ok) {
        update(entry.key, { problem: checked.error });
        continue;
      }
      try {
        const form = new FormData();
        form.set("meta", JSON.stringify(checked.value));
        form.set("file", entry.file);
        const response = await fetch("/api/invoices/uploaded", { method: "POST", body: form });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || `It could not be registered (${response.status}).`);
        const invoice = result.invoice as SavedInvoice;

        let note: string = invoice.number;
        if (entry.detail) {
          const detail = new FormData();
          detail.set("file", entry.detail);
          const attached = await fetch(`/api/invoices/${invoice.id}/file`, { method: "PUT", body: detail }).catch(() => null);
          if (!attached?.ok) note += " (the detail PDF was NOT attached - use + Detail in the list)";
        }
        registered.push(note);
        setEntries((list) => list.filter((e) => e.key !== entry.key));
      } catch (e) {
        update(entry.key, { problem: e instanceof Error ? e.message : "It could not be registered." });
      }
    }
    await Promise.all([mutate(ISSUED_INVOICES_KEY), mutate(CANCELLED_INVOICES_KEY)]);
    setDone(registered);
    setRegistering(false);
  }

  /* A file whose PDF number is already in the list: nothing can be registered until it is fixed or removed. */
  const refused = entries.filter((e) => pdfNumberClash(e, known).taken);

  const label = "flex flex-col gap-1 text-xs text-slate-500 dark:text-slate-400";
  // What is highlighted is what will be filled: the files already read, or else the number picked.
  const highlighted = entries.length > 0 ? entries.map((e) => e.number).filter((n) => reserved.includes(n)) : target ? [target] : [];

  return (
    <div className="min-h-screen flex flex-col">
      <Header />
      <main className="flex-1 py-6 md:py-8 px-3 md:px-6">
        <div className="max-w-5xl mx-auto space-y-4 md:space-y-6">
          <InvoiceTabs />
          <div>
            <h1 className="text-2xl md:text-3xl font-bold text-[#2D2A28] dark:text-white">Upload ad-hoc invoices</h1>
            <p className="text-sm md:text-base text-[#B0B5B5] mt-1">Register invoices made outside this app, such as one-off charges.</p>
          </div>

          {!mayIssue ? (
            <GlassCard className="p-4 md:p-6">
              <p className="text-sm text-slate-600 dark:text-slate-300">Only an Admin or F&amp;A Admin may upload invoices.</p>
            </GlassCard>
          ) : (
            <>
              <GlassCard className="p-4 md:p-6 space-y-3">
                <h2 className="text-base font-semibold text-[#2D2A28] dark:text-white">1. Reserve a number</h2>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Take the number first and write it on your document. A number you do not use can be deleted in the list.
                </p>
                <div className="flex flex-wrap items-end gap-3">
                  {nearYearEnd && (
                    <label className={label}>
                      The document is dated
                      <select className={FIELD} value={lastYear ? "last" : "this"} onChange={(e) => setLastYear(e.target.value === "last")}>
                        <option value="this">April or later (FY{today.getFullYear()})</option>
                        <option value="last">March or earlier (FY{today.getFullYear() - 1})</option>
                      </select>
                    </label>
                  )}
                  <button
                    type="button"
                    onClick={reserve}
                    disabled={reserving}
                    className={`inline-flex items-center gap-2 px-5 py-2 rounded-xl text-sm font-semibold transition-colors duration-300 ease-in-out disabled:opacity-40 disabled:cursor-not-allowed ${PRIMARY_ACTION_FILL}`}
                  >
                    {reserving && <Loader2 className="w-4 h-4 animate-spin" />}
                    Reserve a number
                  </button>
                </div>
                {reserveMessage.text && (reserveMessage.failed || reserved.includes(reserveMessage.number)) && (
                  <p role="status" className={`text-sm ${reserveMessage.failed ? "text-red-600 dark:text-red-400" : "text-[#0057BC] dark:text-[#00A3DE]"}`}>
                    {reserveMessage.text}
                  </p>
                )}
              </GlassCard>

              <GlassCard className="p-4 md:p-6 space-y-3">
                <h2 className="text-base font-semibold text-[#2D2A28] dark:text-white">2. Upload the PDFs</h2>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Invoices, and their breakdowns if any. A file with &quot;detail&quot; in its name is attached to the invoice of the same number
                  (199_detail.pdf goes with HYM1AC2026-199). Up to {MAX_UPLOAD_BYTES / 1024 / 1024} MB each.
                </p>
                {highlighted.length > 0 ? (
                  <p role="status" className="inline-block rounded-lg bg-[#0057BC] px-3 py-1.5 text-sm font-semibold text-white">
                    Uploading for {highlighted.join(", ")}
                  </p>
                ) : (
                  reserved.length > 0 && (
                    <p className="text-sm font-medium text-[#0057BC] dark:text-[#00A3DE]">
                      For a reserved number, select it under Reserved numbers below.
                    </p>
                  )
                )}
                <label
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    addFiles([...e.dataTransfer.files]);
                  }}
                  className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[#B0B5B5] px-4 py-6 md:py-8 text-center cursor-pointer hover:border-[#0057BC] hover:bg-[#0057BC]/5 dark:hover:border-[#00A3DE] dark:hover:bg-[#00A3DE]/10 focus-within:ring-2 focus-within:ring-[#0057BC]/40 transition-colors duration-300 ease-in-out"
                >
                  <input
                    type="file"
                    accept=".pdf,application/pdf"
                    multiple
                    className="sr-only"
                    onChange={(e) => {
                      addFiles([...(e.target.files ?? [])]);
                      e.target.value = "";
                    }}
                  />
                  {reading ? <BusyRing /> : <UploadCloud className="w-8 h-8 text-[#0057BC] dark:text-[#00A3DE]" />}
                  <span className="text-sm md:text-base font-medium text-[#2D2A28] dark:text-white">
                    {reading ? "Reading..." : "Drag & drop the PDF files here, or choose files"}
                  </span>
                </label>
                {customerError && (
                  <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                    The customer list could not be loaded: {customerError.message}
                  </p>
                )}
                {notes.map((note) => (
                  <p key={note} role="alert" className="text-sm text-red-600 dark:text-red-400">
                    {note}
                  </p>
                ))}
                {done.length > 0 && (
                  <p role="status" className="text-sm text-[#0057BC] dark:text-[#00A3DE]">
                    Registered: {done.join(", ")}.
                  </p>
                )}
              </GlassCard>

              {entries.length > 0 && (
                <GlassCard className="p-4 md:p-6 space-y-4">
                  <h2 className="text-base font-semibold text-[#2D2A28] dark:text-white">3. Check and register</h2>
                  <ul className="space-y-3">
                    {entries.map((entry) => (
                      <li key={entry.key} className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 space-y-2">
                        <div className="flex items-center gap-2 text-sm">
                          <FileText className="w-6 h-6 shrink-0 text-[#0057BC] dark:text-[#00A3DE]" aria-hidden="true" />
                          <span className="min-w-0 break-all text-lg md:text-2xl font-bold text-[#0057BC] dark:text-[#00A3DE]">{entry.file.name}</span>
                          <button
                            type="button"
                            onClick={() => setEntries((list) => list.filter((e) => e.key !== entry.key))}
                            disabled={registering}
                            aria-label={`Remove ${entry.file.name}`}
                            className="ml-auto p-1 rounded text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                        <fieldset disabled={registering} className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2 md:gap-3">
                          <div className={label}>
                            Register as
                            <select
                              aria-label={`Number for ${entry.file.name}`}
                              className={FIELD}
                              value={entry.typing ? TYPE_NUMBER : entry.number}
                              onChange={(e) =>
                                update(
                                  entry.key,
                                  e.target.value === TYPE_NUMBER ? { typing: true } : { typing: false, number: e.target.value }
                                )
                              }
                            >
                              {!entry.number && !entry.typing && <option value="">Choose...</option>}
                              {reserved.map((number) => (
                                <option key={number} value={number} disabled={entries.some((o) => o.key !== entry.key && o.number === number)}>
                                  {number} (reserved)
                                </option>
                              ))}
                              {entry.pdfNumber && !reserved.includes(entry.pdfNumber) && (
                                <option value={entry.pdfNumber}>{entry.pdfNumber} (in the PDF)</option>
                              )}
                              <option value={TYPE_NUMBER}>Type a number...</option>
                            </select>
                            {entry.typing && (
                              <input aria-label="Number" className={FIELD} value={entry.number} onChange={(e) => update(entry.key, { number: e.target.value })} />
                            )}
                          </div>
                          <label className={label}>
                            Invoice date
                            <input type="date" className={FIELD} value={entry.invoiceDate} onChange={(e) => update(entry.key, { invoiceDate: e.target.value })} />
                          </label>
                          <label className={label}>
                            Title
                            <select className={FIELD} value={entry.title} onChange={(e) => update(entry.key, { title: e.target.value as InvoiceTitle })}>
                              {Object.keys(TITLE_VALUES).map((title) => (
                                <option key={title}>{title}</option>
                              ))}
                            </select>
                          </label>
                          <label className={label}>
                            Amount (JPY)
                            <input inputMode="numeric" className={`${FIELD} text-right tabular-nums`} value={entry.amount} onChange={(e) => update(entry.key, { amount: e.target.value })} />
                          </label>
                          <label className={`${label} sm:col-span-2`}>
                            Customer{entry.customerName && ` (PDF: ${entry.customerName})`}
                            <select className={FIELD} value={entry.customerCode} onChange={(e) => update(entry.key, { customerCode: e.target.value })}>
                              <option value="">Choose...</option>
                              {customers.map((c) => (
                                <option key={c.code} value={c.code}>
                                  {c.code} - {c.name}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className={label}>
                            Month
                            <input className={FIELD} placeholder="Nov-26" value={entry.monthLabel} onChange={(e) => update(entry.key, { monthLabel: e.target.value })} />
                          </label>
                          <label className={`${label} sm:col-span-2 md:col-span-4`}>
                            Description
                            <input className={FIELD} value={entry.description} onChange={(e) => update(entry.key, { description: e.target.value })} />
                          </label>
                          <label className={`${label} sm:col-span-2 md:col-span-4`}>
                            Description note (optional, the lines under the description)
                            <textarea
                              rows={2}
                              className={FIELD}
                              value={entry.descriptionNote}
                              onChange={(e) => update(entry.key, { descriptionNote: e.target.value })}
                            />
                          </label>
                        </fieldset>
                        <p className="text-xs text-slate-500 dark:text-slate-400">{numberNote(entry, known)}</p>

                        <label
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={(e) => {
                            e.preventDefault();
                            if (!registering) attachDetail(entry.key, e.dataTransfer.files[0]);
                          }}
                          className={`flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-[#0057BC] dark:border-[#00A3DE] px-4 py-5 md:py-6 text-center text-[#0057BC] dark:text-[#00A3DE] transition-colors duration-300 ease-in-out focus-within:ring-2 focus-within:ring-[#0057BC]/40 hover:bg-[#0057BC]/10 dark:hover:bg-[#00A3DE]/15 ${
                            entry.detail ? "" : "border-dashed bg-[#0057BC]/5 dark:bg-[#00A3DE]/10"
                          } ${registering ? "opacity-40" : "cursor-pointer"}`}
                        >
                          <input
                            type="file"
                            accept=".pdf,application/pdf"
                            aria-label={`Detail file for ${entry.file.name}`}
                            className="sr-only"
                            disabled={registering}
                            onChange={(e) => {
                              attachDetail(entry.key, e.target.files?.[0]);
                              e.target.value = "";
                            }}
                          />
                          <Paperclip className="w-8 h-8" aria-hidden="true" />
                          <span className="text-base md:text-lg font-bold">Detail files (optional)</span>
                          {entry.detail ? (
                            <>
                              <span className="max-w-full break-all text-lg md:text-2xl font-bold text-[#2D2A28] dark:text-white">{entry.detail.name}</span>
                              <span className="text-xs font-medium">Click or drop another file to change it</span>
                            </>
                          ) : (
                            <span className="text-sm font-medium">Drag &amp; drop the breakdown PDF here, or choose a file</span>
                          )}
                        </label>
                        {entry.problem && (
                          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                            {entry.problem}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                  {refused.length > 0 && (
                    <div
                      role="alert"
                      className="flex items-start gap-3 rounded-xl border-2 border-red-600 dark:border-red-400 bg-red-50 dark:bg-red-900/25 px-4 py-3 animate-[fadeIn_0.3s_ease-in-out]"
                    >
                      <AlertTriangle className="w-6 h-6 shrink-0 text-red-600 dark:text-red-400" aria-hidden="true" />
                      <div className="space-y-1 text-base font-bold text-red-700 dark:text-red-300">
                        {refused.map((e) => (
                          <p key={e.key} className="break-words">
                            {entries.length > 1 && <span>{e.file.name}: </span>}
                            {pdfNumberClash(e, known).taken}
                          </p>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => register()}
                      disabled={registering || reading || refused.length > 0}
                      className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl font-semibold transition-colors duration-300 ease-in-out disabled:opacity-40 disabled:cursor-not-allowed ${PRIMARY_ACTION_FILL}`}
                    >
                      {registering && <Loader2 className="w-4 h-4 animate-spin" />}
                      Register {entries.length} {entries.length === 1 ? "invoice" : "invoices"}
                    </button>
                    {refused.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setEntries((list) => list.filter((e) => !pdfNumberClash(e, known).taken))}
                        disabled={registering}
                        className="px-5 py-2.5 rounded-xl font-semibold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 transition-colors duration-300 ease-in-out disabled:opacity-40"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </GlassCard>
              )}
            </>
          )}

          {asking && <DifferentNumberDialog items={asking} onYes={() => register(true)} onNo={() => setAsking(null)} />}

          <SavedInvoices selectedReserved={highlighted} onPickReserved={mayIssue ? pick : undefined} />
        </div>
      </main>
    </div>
  );
}

/** "The number is not the one in the PDF - register anyway?" Escape or Go back keeps everything as it was. */
function DifferentNumberDialog({
  items,
  onYes,
  onNo,
}: {
  items: { file: string; pdf: string; value: string }[];
  onYes: () => void;
  onNo: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onNo();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onNo]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="different-number-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 animate-[fadeIn_0.3s_ease-in-out]"
    >
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-800 p-5 md:p-6 shadow-2xl animate-[popIn_0.3s_ease-in-out]">
        <div className="flex justify-center mb-3">
          <div className="w-12 h-12 rounded-full bg-[#0057BC]/10 dark:bg-[#00A3DE]/15 flex items-center justify-center">
            <AlertTriangle className="w-6 h-6 text-[#0057BC] dark:text-[#00A3DE]" aria-hidden="true" />
          </div>
        </div>
        <h3 id="different-number-title" className="text-lg font-semibold text-center text-slate-900 dark:text-white mb-2">
          This is not the number in the PDF
        </h3>
        <p className="text-sm text-slate-600 dark:text-slate-400 mb-3">
          {items.length === 1 ? "This file is" : "These files are"} to be registered under a number other than the one written in the document. Is that what you intended?
        </p>
        <ul className="max-h-48 overflow-y-auto space-y-2 mb-4">
          {items.map((item) => (
            <li key={item.file} className="rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 px-3 py-2 text-sm">
              <p className="font-medium text-slate-900 dark:text-white break-all">{item.file}</p>
              <p className="text-slate-600 dark:text-slate-400 tabular-nums break-all">
                PDF says {item.pdf} - will be registered as <span className="font-semibold">{item.value}</span>
              </p>
            </li>
          ))}
        </ul>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={onNo}
            className="flex-1 px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 rounded-xl transition-colors duration-300 ease-in-out"
          >
            Go back
          </button>
          <button
            type="button"
            onClick={onYes}
            className={`flex-1 px-4 py-2.5 text-sm font-semibold rounded-xl transition-colors duration-300 ease-in-out ${PRIMARY_ACTION_FILL}`}
          >
            Yes, register
          </button>
        </div>
      </div>
    </div>
  );
}
