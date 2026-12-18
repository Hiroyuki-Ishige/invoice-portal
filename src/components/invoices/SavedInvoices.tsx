"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import useSWR, { mutate } from "swr";
import { Archive, ArrowDown, ArrowUp, Ban, ChevronDown, ChevronLeft, ChevronRight, Check, Download, FileSearch, FileText, Loader2, Mail, Paperclip, Search, StickyNote, Trash2 } from "lucide-react";
import { GlassCard } from "@/components/ui/GlassCard";
import { BusyRing, LoadingBlock } from "@/components/ui/Loading";
import { useAuth } from "@/components/providers/AuthProvider";
import { mayCancelInvoices } from "@/lib/types/user-profile";
import { STATUS_LABELS, type SavedInvoice } from "@/lib/invoice/invoice-record";
import { formatAmount, localStamp } from "@/lib/utils/format";
import { renderPdf, saveBlob } from "@/lib/invoice/render-pdf";
import { CANCELLED_INVOICES_KEY, FIELD, ISSUED_INVOICES_KEY, customersFetcher, fetchInvoiceFile, invoicesFetcher } from "./shared";
import { MAX_UPLOAD_BYTES, isTestNumber } from "@/lib/invoice/uploaded-invoice";
import { NotifyPanel, type NotifyItem } from "./NotifyPanel";

/**
 * Whether a horizontally scrolling box still has columns past its right edge.
 * The table keeps its width and scrolls on a narrow window, so the reader is told
 * (a "More columns" button, with the edges left sharp) rather than left to guess.
 */
function useMoreToTheRight() {
  const boxRef = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  const [moreLeft, setMoreLeft] = useState(false);
  const measure = useCallback(() => {
    const box = boxRef.current;
    if (!box) return;
    setMore(box.scrollWidth - box.clientWidth - box.scrollLeft > 4);
    setMoreLeft(box.scrollLeft > 4);
  }, []);
  /* After every render (the list may have just arrived) and when the window changes size. */
  useEffect(measure);
  useEffect(() => {
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure]);
  return { boxRef, more, moreLeft, measure };
}

/** The name of an icon-only button, shown above it on hover or keyboard focus (the button carries `relative group/tip`). `hidden` rather than transparent, so a closed tip adds nothing to the table's scroll width; `end` anchors it to the right edge for the last button. */
function Tip({ children, end = false }: { children: string; end?: boolean }) {
  return (
    <span
      role="tooltip"
      aria-hidden="true"
      className={`pointer-events-none absolute bottom-full z-20 mb-1 hidden whitespace-nowrap rounded-md bg-[#2D2A28] px-2 py-1 text-xs font-medium text-white shadow-lg animate-[fadeIn_0.3s_ease-in-out] group-hover/tip:block group-focus-visible/tip:block ${end ? "right-0" : "left-1/2 -translate-x-1/2"}`}
    >
      {children}
    </span>
  );
}

/** What the PDF prints when a saved invoice has no line to read the description from. */
const FALLBACK_DESCRIPTION = "Reimbursement for the expense";

/** What the lists can be ordered by. Numbers compare as numbers: -99 comes before -100. */
const SORTS = {
  number: { label: "Number", compare: (a: SavedInvoice, b: SavedInvoice) => byText(a.number, b.number) },
  title: { label: "Title", compare: (a: SavedInvoice, b: SavedInvoice) => byText(a.title, b.title) },
  customer: { label: "Customer", compare: (a: SavedInvoice, b: SavedInvoice) => byText(a.customerCode || a.customerName, b.customerCode || b.customerName) },
  date: { label: "Date", compare: (a: SavedInvoice, b: SavedInvoice) => byText(a.invoiceDate, b.invoiceDate) },
  created: { label: "Created", compare: (a: SavedInvoice, b: SavedInvoice) => byText(a.createdOn ?? "", b.createdOn ?? "") },
  amount: { label: "Amount", compare: (a: SavedInvoice, b: SavedInvoice) => a.total - b.total },
};
type SortKey = keyof typeof SORTS;

/** The look the search box and the sort control share. */
const TOOL =
  "h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-[#2D2A28] dark:text-white focus-within:border-[#0057BC] dark:focus-within:border-[#00A3DE] transition-colors duration-300 ease-in-out";

function byText(a: string, b: string) {
  return a.localeCompare(b, "en", { numeric: true });
}

/** The document of a saved invoice: the uploaded file as it is, or the PDF rebuilt from the data. */
async function pdfOf(invoice: SavedInvoice): Promise<Blob> {
  if (invoice.source === "uploaded") return fetchInvoiceFile(invoice.id, "invoice");
  const response = await fetch(`/api/invoices/${invoice.id}`);
  const detail = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(detail.error || "The invoice could not be read.");
  return renderPdf(invoice, (detail.lines?.[0]?.description as string | undefined) || FALLBACK_DESCRIPTION);
}

/**
 * What the new tab shows until the PDF is ready: it is in front, so a spinner on this page would not be
 * seen. It is this app's own loading block, copied there with the styles that animate it.
 */
function showPreparing(tab: Window, title: string, block: HTMLElement | null) {
  tab.document.title = title;
  tab.document.documentElement.className = document.documentElement.className;
  for (const style of document.querySelectorAll('link[rel="stylesheet"], style')) tab.document.head.appendChild(style.cloneNode(true));
  tab.document.body.innerHTML = block?.innerHTML ?? "Preparing the PDF...";
}

/** A reserved number (or one cancelled before its PDF came) has no document to show. */
const hasDocument = (invoice: SavedInvoice) => invoice.source !== "uploaded" || invoice.hasFile;

/** Under the number, to spare width: filled for where it came from, outlined for a trial copy - one hue (UI guide). */
function NumberChips({ invoice }: { invoice: SavedInvoice }) {
  return (
    <span className="flex gap-1 empty:hidden">
      {invoice.source === "uploaded" && invoice.hasFile && (
        <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#0057BC] text-white">Ad-hoc</span>
      )}
      {isTestNumber(invoice.number) && (
        <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold border border-[#2D2A28]/60 text-[#2D2A28] dark:border-slate-400 dark:text-slate-200">
          TEST
        </span>
      )}
    </span>
  );
}

/** Which invoices the lists show, by where they came from. */
const SOURCE_FILTERS = [
  { key: "all", label: "All" },
  { key: "adhoc", label: "Only Ad-hoc" },
  { key: "other", label: "Not Ad-hoc" },
] as const;

/** Which issued invoices the list shows, by whether the notice mail has gone out. */
const MAIL_FILTERS = [
  { key: "all", label: "All" },
  { key: "sent", label: "Sent" },
  { key: "unsent", label: "Not sent" },
] as const;

/** Saved invoices: find one, download its PDF again, cancel it. Cancelled ones are put away in their own box below. */
export function SavedInvoices({
  selectedReserved = [],
  onPickReserved,
}: {
  /** The reserved numbers an upload is about to fill, shown highlighted. */
  selectedReserved?: string[];
  /** Given on the upload screen only: the reserved rows can then be selected. */
  onPickReserved?: (number: string) => void;
} = {}) {
  const { role, user } = useAuth();
  const canCancel = mayCancelInvoices(role, user?.email);
  const table = useMoreToTheRight();
  const [query, setQuery] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const preparingRef = useRef<HTMLDivElement>(null);
  /** Which button of the busy row was pressed, so the spinner turns on that one. */
  const [busyAction, setBusyAction] = useState<"preview" | "detail" | "save" | "attach">("save");
  const [message, setMessage] = useState("");
  const [cancelling, setCancelling] = useState<SavedInvoice | null>(null);
  const [reason, setReason] = useState("");
  /** Cancelling the ticked invoices together: the dialog is open, and how far the run has got. */
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkProgress, setBulkProgress] = useState<{ done: number; total: number } | null>(null);
  const [showCancelled, setShowCancelled] = useState(false);
  const { data, error, isLoading } = useSWR(ISSUED_INVOICES_KEY, invoicesFetcher, { revalidateOnFocus: false });
  const { data: cancelledData, error: cancelledError } = useSWR(CANCELLED_INVOICES_KEY, invoicesFetcher, { revalidateOnFocus: false });
  const { data: customerData } = useSWR("/api/customers", customersFetcher, { revalidateOnFocus: false });
  /** Invoices ticked for a completion notice, and what the notice panel was prepared with. */
  const [selected, setSelected] = useState<Set<string>>(new Set());
  /** Which notice is being prepared: one row's id, or "selected" for the ticked ones. */
  const [preparing, setPreparing] = useState<string | null>(null);
  const [notifyItems, setNotifyItems] = useState<NotifyItem[] | null>(null);
  const notifyRef = useRef<HTMLDivElement>(null);
  /**
   * Mails are going out. Opening another notice or cancelling would rebuild or close the panel while its
   * loop carries on, and the new one would show every company as not sent - a second mail to each.
   */
  const [sendingNotice, setSendingNotice] = useState(false);
  /* The panel opens above the list, which may be a screen or more away from the row pressed. Jumped, not
     smooth-scrolled: the panel pushes the rows down while a smooth scroll runs, and the two fought (the page shook). It runs before the browser paints, so the pushed-down rows are never drawn. */
  useLayoutEffect(() => {
    if (notifyItems || preparing) notifyRef.current?.scrollIntoView({ behavior: "instant", block: "start" });
  }, [notifyItems, preparing]);
  /** The order of both lists. Newest number first, as they have always read. */
  const [sortKey, setSortKey] = useState<SortKey>("number");
  const [ascending, setAscending] = useState(false);

  /* Narrowing the list shortens the page, and the browser would then move the view up. Before it does,
     the list is told to keep reaching the bottom of the screen. */
  const listRef = useRef<HTMLDivElement>(null);
  const [minHeight, setMinHeight] = useState(0);
  const holdPlace = () => {
    const top = listRef.current?.getBoundingClientRect().top;
    if (top !== undefined) setMinHeight(Math.max(0, window.innerHeight - top));
  };
  const needle = query.trim().toLowerCase();
  /** The note under the description (uploaded invoices only) is rare, so its column is off until asked for. */
  const [showNotes, setShowNotes] = useState(false);
  const [sourceFilter, setSourceFilter] = useState<(typeof SOURCE_FILTERS)[number]["key"]>("all");
  const [mailFilter, setMailFilter] = useState<(typeof MAIL_FILTERS)[number]["key"]>("all");
  const mailMatches = (i: SavedInvoice) => mailFilter === "all" || Boolean(i.noticeSentOn) === (mailFilter === "sent");
  const narrowed = needle !== "" || sourceFilter !== "all";
  const matches = (i: SavedInvoice) =>
    (sourceFilter === "all" || (i.source === "uploaded") === (sourceFilter === "adhoc")) &&
    (!needle || i.number.toLowerCase().includes(needle) || i.customerName.toLowerCase().includes(needle) || i.customerCode.toLowerCase().includes(needle));
  /* The direction turns the chosen column only; equal rows stay newest number first. */
  const inOrder = (a: SavedInvoice, b: SavedInvoice) => SORTS[sortKey].compare(a, b) * (ascending ? 1 : -1) || byText(b.number, a.number);
  // Reserved numbers have their own block above the list, where the search and the order do not reach them.
  const reserved = (data?.invoices ?? []).filter((i) => i.status === "draft").sort((a, b) => byText(a.number, b.number));
  const issued = (data?.invoices ?? []).filter((i) => i.status !== "draft");
  const shown = issued.filter(matches).filter(mailMatches).sort(inOrder);
  const cancelledShown = (cancelledData?.invoices ?? []).filter(matches).sort(inOrder);

  const notifiable = shown.filter((i) => i.status === "issued");
  const allTicked = notifiable.length > 0 && notifiable.every((i) => selected.has(i.id));
  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  /** Read the line of each invoice asked for (the ticked ones, or one row's), so the mail can say what it was for and its PDF can be rebuilt. */
  async function prepareNotice(ids: Set<string>, from: string) {
    const picked = (data?.invoices ?? []).filter((i) => ids.has(i.id) && i.status === "issued");
    if (picked.length === 0) return;
    setPreparing(from);
    setMessage("");
    try {
      const items = await Promise.all(
        picked.map(async (invoice): Promise<NotifyItem> => {
          const response = await fetch(`/api/invoices/${invoice.id}`);
          const detail = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(detail.error || `${invoice.number} could not be read.`);
          const description = (detail.lines?.[0]?.description as string | undefined) || FALLBACK_DESCRIPTION;
          const makePdf = () => (invoice.source === "uploaded" ? fetchInvoiceFile(invoice.id, "invoice") : renderPdf(invoice, description));
          const makeDetailPdf = invoice.hasDetail ? () => fetchInvoiceFile(invoice.id, "detail") : undefined;
          return { invoice, description, fileName: `${invoice.number}.pdf`, makePdf, makeDetailPdf };
        })
      );
      // In the order of the numbers, the way the list reads from the bottom up.
      setNotifyItems(items.sort((a, b) => a.invoice.number.localeCompare(b.invoice.number)));
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "The invoices could not be read.");
    } finally {
      setPreparing(null);
    }
  }

  /** `save` downloads the PDF; `preview` shows it in a new tab. `detail` is an upload's breakdown file. */
  async function download(invoice: SavedInvoice, mode: "save" | "preview" = "save", kind: "invoice" | "detail" = "invoice") {
    // The tab is opened now, inside the click, or the browser's pop-up blocker refuses it later.
    const tab = mode === "preview" ? window.open("", "_blank") : null;
    if (tab) showPreparing(tab, invoice.number, preparingRef.current);
    setBusyId(invoice.id);
    setBusyAction(mode === "save" ? "save" : kind === "detail" ? "detail" : "preview");
    setMessage("");
    try {
      const blob = kind === "detail" ? await fetchInvoiceFile(invoice.id, "detail") : await pdfOf(invoice);
      if (mode === "preview" && tab) {
        const url = URL.createObjectURL(blob);
        tab.location.href = url;
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      } else {
        saveBlob(blob, `${invoice.number}${kind === "detail" ? "_detail" : ""}.pdf`);
      }
    } catch (e) {
      tab?.close();
      setMessage(e instanceof Error ? e.message : "The PDF could not be created.");
    } finally {
      setBusyId(null);
    }
  }

  /** Attach the breakdown to an uploaded invoice that has none. */
  async function attachDetail(invoice: SavedInvoice, file: File | undefined) {
    if (!file) return;
    setBusyId(invoice.id);
    setBusyAction("attach");
    setMessage("");
    try {
      if (file.size > MAX_UPLOAD_BYTES) throw new Error(`${file.name} is larger than ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`);
      const form = new FormData();
      form.set("file", file);
      const response = await fetch(`/api/invoices/${invoice.id}/file`, { method: "PUT", body: form });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "The detail file could not be attached.");
      await mutate(ISSUED_INVOICES_KEY);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "The detail file could not be attached.");
    } finally {
      setBusyId(null);
    }
  }

  /** The ticked invoices that can still be cancelled, in number order. */
  const pickedIssued = (data?.invoices ?? [])
    .filter((i) => selected.has(i.id) && i.status === "issued")
    .sort((a, b) => a.number.localeCompare(b.number));
  /** Of those, the ones the caller created: only the creator may cancel an invoice. */
  const pickedMine = pickedIssued.filter((i) => i.mine);

  /**
   * Cancel every ticked invoice with the one reason, **one request each** (the same endpoint, the same checks and
   * the same "only an issued invoice" rule as a single cancel). A failure does not stop the rest; the ones that
   * failed stay ticked and are named, so the person can see what is left and try again.
   */
  async function confirmBulkCancel() {
    if (!reason.trim() || pickedMine.length === 0) return;
    const targets = pickedMine;
    setMessage("");
    setBulkProgress({ done: 0, total: targets.length });
    const failed: string[] = [];
    const cancelled = new Set<string>();
    for (const [index, invoice] of targets.entries()) {
      try {
        const response = await fetch(`/api/invoices/${invoice.id}/cancel`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reason }),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || `status ${response.status}`);
        cancelled.add(invoice.id);
      } catch (e) {
        failed.push(`${invoice.number}: ${e instanceof Error ? e.message : "could not be cancelled"}`);
      }
      setBulkProgress({ done: index + 1, total: targets.length });
    }
    try {
      await Promise.all([mutate(ISSUED_INVOICES_KEY), mutate(CANCELLED_INVOICES_KEY)]);
    } finally {
      // Whatever the re-read did, the dialog must come back: it is locked while a run is in progress.
      setSelected((current) => new Set([...current].filter((id) => !cancelled.has(id))));
      if (cancelled.size > 0) setNotifyItems(null);
      setBulkProgress(null);
      setBulkOpen(false);
      setReason("");
      if (failed.length > 0) {
        setMessage(`${cancelled.size} cancelled, ${failed.length} could not be: ${failed.join("; ")}`);
      }
    }
  }

  /** A reserved number is removed from the record; an issued invoice is cancelled and stays on it. */
  async function confirmCancel() {
    if (!cancelling) return;
    const deleting = cancelling.status === "draft";
    if (!deleting && !reason.trim()) return;
    setBusyId(cancelling.id);
    setMessage("");
    try {
      const response = deleting
        ? await fetch(`/api/invoices/${cancelling.id}`, { method: "DELETE" })
        : await fetch(`/api/invoices/${cancelling.id}/cancel`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ reason }),
          });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || (deleting ? "The number could not be deleted." : "The invoice could not be cancelled."));
      setCancelling(null);
      setReason("");
      // An open notice may name the invoice just cancelled.
      setNotifyItems(null);
      // It leaves the issued list and joins the cancelled box.
      await Promise.all([mutate(ISSUED_INVOICES_KEY), mutate(CANCELLED_INVOICES_KEY)]);
    } catch (e) {
      setCancelling(null);
      setMessage(e instanceof Error ? e.message : "The request failed.");
    } finally {
      setBusyId(null);
    }
  }

  const busy = (invoice: SavedInvoice, action: typeof busyAction) => busyId === invoice.id && busyAction === action;
  const spinner = <BusyRing size={18} />;

  return (
    <>
    {/* Never shown here: copied into the tab a preview opens. */}
    <div ref={preparingRef} hidden>
      <LoadingBlock text="Preparing the PDF..." size={56} row={false} className="min-h-[90vh]" />
    </div>
    {reserved.length > 0 && (
      <GlassCard className="p-4 md:p-6 space-y-2 animate-[fadeIn_0.3s_ease-in-out]">
        <h2 className="text-base font-semibold text-[#2D2A28] dark:text-white">
          Reserved numbers <span className="text-sm font-normal text-slate-500 dark:text-slate-400">
            - waiting for the PDF{onPickReserved && ". Select the one your file is for."}
          </span>
        </h2>
        <ul className="space-y-1">
          {reserved.map((invoice) => {
            const picked = selectedReserved.includes(invoice.number);
            const Row = onPickReserved ? "label" : "div";
            return (
              <li
                key={invoice.id}
                className={`flex items-center gap-3 rounded-xl border-2 px-3 text-sm transition-colors duration-300 ease-in-out ${
                  picked
                    ? "border-[#0057BC] bg-[#0057BC]/10 dark:border-[#00A3DE] dark:bg-[#00A3DE]/15"
                    : `border-transparent ${onPickReserved ? "hover:bg-[#0057BC]/5 dark:hover:bg-[#00A3DE]/10" : ""}`
                }`}
              >
                <Row className={`flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1 py-2 ${onPickReserved ? "cursor-pointer" : ""}`}>
                  {onPickReserved && (
                    <input
                      type="checkbox"
                      className="w-4 h-4 accent-[#0057BC]"
                      aria-label={`Upload the file as ${invoice.number}`}
                      checked={picked}
                      onChange={() => onPickReserved(invoice.number)}
                    />
                  )}
                  <span className={`font-medium tabular-nums ${picked ? "text-[#0057BC] dark:text-[#00A3DE] font-bold" : "text-[#2D2A28] dark:text-white"}`}>
                    {invoice.number}
                  </span>
                  <span className="tabular-nums text-slate-500 dark:text-slate-400" title={invoice.createdBy ? `Reserved by ${invoice.createdBy}` : undefined}>
                    Reserved {localStamp(invoice.createdOn) || "-"}
                  </span>
                  {picked && <span className="rounded-full bg-[#0057BC] px-2 py-0.5 text-xs font-medium text-white">Selected for upload</span>}
                </Row>
              {canCancel && (
                <button
                  type="button"
                  title="Delete this reserved number"
                  onClick={() => {
                    setCancelling(invoice);
                    setReason("");
                    setMessage("");
                  }}
                  disabled={sendingNotice}
                  className="shrink-0 inline-flex items-center gap-1 text-red-600 dark:text-red-400 hover:underline disabled:opacity-40 disabled:no-underline"
                >
                  <Trash2 className="w-4 h-4" />
                  Delete
                </button>
              )}
              </li>
            );
          })}
        </ul>
      </GlassCard>
    )}
    <div ref={listRef} style={{ minHeight }}>
    {/* From lg up the card is wider than the page column (centred on it by a margin, not a transform: a transform would make the dialogs below `fixed` to the card), so a 13-inch screen
        shows every column; it never exceeds the window minus 4rem each side. */}
    <GlassCard className="p-4 md:p-6 space-y-4 lg:w-[min(calc(100vw-8rem),88rem)] lg:ml-[calc((100%-min(100vw-8rem,88rem))/2)]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-[#2D2A28] dark:text-white">Saved invoices</h2>
        <div role="group" aria-label="Show invoices" className="inline-flex gap-1 rounded-full bg-slate-100 dark:bg-slate-800 p-1">
          {SOURCE_FILTERS.map(({ key, label }) => (
            <button
              key={key}
              type="button"
              aria-pressed={sourceFilter === key}
              onClick={() => {
                holdPlace();
                setSourceFilter(key);
              }}
              className={`rounded-full px-3 py-1 text-xs font-semibold whitespace-nowrap transition-all duration-300 ease-in-out ${
                sourceFilter === key
                  ? "bg-white dark:bg-slate-950 text-[#0057BC] dark:text-[#00A3DE] shadow-sm"
                  : "text-slate-500 dark:text-slate-400 hover:text-[#2D2A28] dark:hover:text-white"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div role="group" aria-label="Show by mail status" className="inline-flex gap-1 rounded-full bg-slate-100 dark:bg-slate-800 p-1 sm:mr-auto lg:mr-0">
          {MAIL_FILTERS.map(({ key, label }) => (
            <button
              key={key}
              type="button"
              aria-pressed={mailFilter === key}
              onClick={() => {
                holdPlace();
                setMailFilter(key);
              }}
              className={`rounded-full px-3 py-1 text-xs font-semibold whitespace-nowrap transition-all duration-300 ease-in-out ${
                mailFilter === key
                  ? "bg-white dark:bg-slate-950 text-[#0057BC] dark:text-[#00A3DE] shadow-sm"
                  : "text-slate-500 dark:text-slate-400 hover:text-[#2D2A28] dark:hover:text-white"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          aria-pressed={showNotes}
          onClick={() => setShowNotes((v) => !v)}
          className={`hidden lg:inline-flex lg:mr-auto items-center gap-1.5 rounded-xl border px-3 py-1.5 text-sm font-semibold whitespace-nowrap transition-all duration-300 ease-in-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0057BC]/40 ${
            showNotes
              ? "bg-[#0057BC] text-white border-[#0057BC] hover:bg-[#004494] dark:bg-[#00A3DE] dark:border-[#00A3DE] dark:text-slate-950"
              : "bg-white dark:bg-slate-900 text-[#0057BC] dark:text-[#00A3DE] border-[#0057BC]/50 dark:border-[#00A3DE]/50 hover:bg-[#0057BC]/10 dark:hover:bg-[#00A3DE]/15"
          }`}
        >
          <StickyNote className="h-4 w-4" aria-hidden="true" />
          {showNotes ? "Hide notes" : "Show notes"}
        </button>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <input
              className={`${TOOL} w-full pl-9 pr-3 placeholder:text-slate-400`}
              placeholder="Search number or customer"
              aria-label="Search invoices"
              value={query}
              onChange={(e) => {
                holdPlace();
                setQuery(e.target.value);
              }}
            />
          </div>
          {/* One control: what to sort by, and which way. */}
          <div className={`${TOOL} flex items-center`}>
            <div className="relative h-full">
              <select
                aria-label="Sort by"
                className="h-full appearance-none rounded-l-xl bg-transparent pl-3 pr-8 outline-none focus-visible:ring-2 focus-visible:ring-[#0057BC]/40"
                value={sortKey}
                onChange={(e) => setSortKey(e.target.value as SortKey)}
              >
                {Object.entries(SORTS).map(([key, { label }]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
            </div>
            <button
              type="button"
              onClick={() => setAscending((v) => !v)}
              aria-label={ascending ? "Ascending - switch to descending" : "Descending - switch to ascending"}
              title={ascending ? "Ascending" : "Descending"}
              className="flex h-full w-9 items-center justify-center rounded-r-xl border-l border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors duration-300 ease-in-out"
            >
              {ascending ? <ArrowUp className="h-4 w-4" aria-hidden="true" /> : <ArrowDown className="h-4 w-4" aria-hidden="true" />}
            </button>
          </div>
        </div>
      </div>

      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error.message}
        </p>
      )}
      {message && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {message}
        </p>
      )}

      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[#0057BC]/30 dark:border-[#00A3DE]/40 bg-[#0057BC]/5 dark:bg-[#00A3DE]/10 px-3 py-2 text-sm">
          <span className="text-[#2D2A28] dark:text-white">{selected.size} selected</span>
          <button
            type="button"
            onClick={() => prepareNotice(selected, "selected")}
            disabled={preparing !== null || sendingNotice}
            className="inline-flex items-center gap-1.5 text-[#0057BC] dark:text-[#00A3DE] font-medium hover:underline disabled:opacity-50"
          >
            {preparing === "selected" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}
            Send completion notice
          </button>
          {canCancel && (
            <button
              type="button"
              onClick={() => {
                setBulkOpen(true);
                setReason("");
                setMessage("");
              }}
              disabled={pickedMine.length === 0 || sendingNotice}
              className="inline-flex items-center gap-1.5 text-red-600 dark:text-red-400 font-medium hover:underline disabled:opacity-40 disabled:no-underline"
            >
              <Ban className="w-4 h-4" />
              Cancel selected
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setSelected(new Set());
              setNotifyItems(null);
            }}
            disabled={sendingNotice}
            className="ml-auto text-slate-500 dark:text-slate-400 hover:underline disabled:opacity-40 disabled:no-underline"
          >
            Clear
          </button>
        </div>
      )}

      {(notifyItems || preparing) && (
        <div ref={notifyRef} className="scroll-mt-20">
          {/* Opened the moment the button is pressed; the invoices' lines are read meanwhile. */}
          {!notifyItems && (
            <GlassCard className="p-4 md:p-6 min-h-[25rem]">
              <div role="status">
                <LoadingBlock text="Preparing the mail..." />
              </div>
            </GlassCard>
          )}
          {notifyItems && <NotifyPanel
            key={notifyItems.map((i) => i.invoice.id).join()}
            title="Send completion notice"
            items={notifyItems}
            customers={customerData?.customers ?? []}
            onClose={() => setNotifyItems(null)}
            onBusyChange={setSendingNotice}
          />}
        </div>
      )}

      <div className={`relative ${table.more || table.moreLeft ? "pt-9" : ""}`}>
      <div ref={table.boxRef} onScroll={table.measure} className="relative overflow-x-auto">
        <table className="w-full min-w-[880px] lg:min-w-[1100px] text-sm">
          <thead>
            <tr className="text-left text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
              <th className="py-2 pr-2 w-8">
                {canCancel && <input
                  type="checkbox"
                  aria-label="Select every issued invoice shown"
                  className="w-4 h-4 accent-[#0057BC]"
                  checked={allTicked}
                  disabled={notifiable.length === 0}
                  onChange={() =>
                    setSelected((s) => {
                      const next = new Set(s);
                      for (const i of notifiable) {
                        if (allTicked) next.delete(i.id);
                        else next.add(i.id);
                      }
                      return next;
                    })
                  }
                />}
              </th>
              <th className="py-2 pr-3 font-semibold">Number</th>
              <th className="py-2 pr-3 font-semibold">Title</th>
              <th className="py-2 pr-3 font-semibold">Customer</th>
              <th className="py-2 pr-3 font-semibold hidden lg:table-cell">Description</th>
              <th className="py-2 pr-3 font-semibold text-right">Amount (JPY)</th>
              {showNotes && <th className="py-2 pr-3 font-semibold hidden lg:table-cell">Note</th>}
              <th className="py-2 pr-3 font-semibold">Date</th>
              <th className="py-2 pr-3 font-semibold whitespace-nowrap">Created</th>
              <th className="py-2 pr-3 font-semibold">Created by</th>
              <th className="py-2 pr-3 font-semibold">Status</th>
              <th className="py-2 font-semibold">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map((invoice) => (
              <tr key={invoice.id} className="border-b border-slate-100 dark:border-slate-800 align-middle">
                <td className="py-2 pr-2">
                  {canCancel && invoice.status === "issued" && (
                    <input
                      type="checkbox"
                      aria-label={`Select ${invoice.number}`}
                      className="w-4 h-4 accent-[#0057BC]"
                      checked={selected.has(invoice.id)}
                      onChange={() => toggle(invoice.id)}
                    />
                  )}
                </td>
                <td className="py-2 pr-3 font-medium tabular-nums whitespace-nowrap text-[#2D2A28] dark:text-white">
                  {invoice.number}
                  <NumberChips invoice={invoice} />
                </td>
                <td className="py-2 pr-3 text-slate-700 dark:text-slate-200">{invoice.title}</td>
                {/* The abbreviation (the Excel's "Claim to" code) only; the full name is in the hover and still searchable. */}
                <td className="py-2 pr-3 whitespace-nowrap text-slate-700 dark:text-slate-200" title={invoice.customerName || undefined}>
                  {invoice.customerCode || invoice.customerName}
                </td>
                <td className="py-2 pr-3 hidden lg:table-cell text-slate-700 dark:text-slate-200">
                  <div className="max-w-[16rem] break-words" title={invoice.description || undefined}>
                    {invoice.description || "-"}
                  </div>
                </td>
                <td className="py-2 pr-3 text-right tabular-nums">¥{formatAmount(invoice.total, 0)}</td>
                {showNotes && (
                  <td className="py-2 pr-3 hidden lg:table-cell text-slate-700 dark:text-slate-200">
                    <div className="max-w-[16rem] break-words whitespace-pre-line animate-[fadeIn_0.3s_ease-in-out]">{invoice.descriptionNote || "-"}</div>
                  </td>
                )}
                <td className="py-2 pr-3 tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-300">{invoice.invoiceDate}</td>
                <td className="py-2 pr-3 tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-300" title={invoice.createdBy ? `Created by ${invoice.createdBy}` : undefined}>
                  {localStamp(invoice.createdOn) || "-"}
                </td>
                <td className="py-2 pr-3 text-slate-600 dark:text-slate-300">{invoice.createdBy || "-"}</td>
                <td className="py-2 pr-3" title={invoice.status === "cancelled" ? invoice.cancelReason : undefined}>
                  {/* One mark: an issued invoice is Sent (soft blue, with a tick) or Not sent (a hollow dot and plain text, quiet until it matters); a cancelled one says so. One hue (rule 33). */}
                  <span
                    tabIndex={invoice.status === "issued" ? 0 : undefined}
                    className={`relative group/tip inline-flex items-center gap-1.5 whitespace-nowrap rounded-full py-0.5 text-xs font-medium ${
                      invoice.status !== "issued"
                        ? "px-2 border bg-white text-[#2D2A28] border-[#2D2A28]/40 dark:bg-transparent dark:text-slate-300 dark:border-slate-500"
                        : invoice.noticeSentOn
                          ? "px-2 bg-[#0057BC]/10 text-[#0057BC] dark:bg-[#00A3DE]/15 dark:text-[#00A3DE]"
                          : "text-slate-600 dark:text-slate-300"
                    }`}
                  >
                    {invoice.status === "issued" && invoice.noticeSentOn && <Check className="h-3 w-3" aria-hidden="true" />}
                    {invoice.status === "issued" && !invoice.noticeSentOn && (
                      <span className="h-2 w-2 rounded-full border-[1.5px] border-slate-400 dark:border-slate-500" aria-hidden="true" />
                    )}
                    {invoice.status !== "issued" ? STATUS_LABELS[invoice.status] : invoice.noticeSentOn ? "Sent" : "Not sent"}
                    {invoice.status === "issued" && <Tip>{invoice.noticeSentOn ? `Notice mail sent ${localStamp(invoice.noticeSentOn)}` : "Issued; the notice mail has not been sent yet"}</Tip>}
                  </span>
                </td>
                <td className="py-2 whitespace-nowrap">
                  {hasDocument(invoice) && (
                    <>
                      <button
                        type="button"
                        onClick={() => download(invoice, "preview")}
                        aria-label="Preview"
                        disabled={busyId === invoice.id}
                        className="inline-flex items-center gap-1 relative group/tip mr-3 text-[#0057BC] dark:text-[#00A3DE] hover:underline disabled:opacity-50"
                      >
                        {busy(invoice, "preview") ? spinner : <FileSearch className="w-4 h-4" />}
                        <Tip>Preview</Tip>
                      </button>
                      {invoice.hasDetail && (
                        <button
                          type="button"
                          onClick={() => download(invoice, "preview", "detail")}
                          aria-label="Preview the detail PDF"
                          disabled={busyId === invoice.id}
                          className="relative group/tip inline-flex items-center gap-1 mr-3 text-[#0057BC] dark:text-[#00A3DE] hover:underline disabled:opacity-50"
                        >
                          {busy(invoice, "detail") ? spinner : <FileText className="w-4 h-4" aria-hidden="true" />}
                          <Tip>Preview the detail PDF</Tip>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => download(invoice)}
                        aria-label="Download PDF"
                        disabled={busyId === invoice.id}
                        className="inline-flex items-center gap-1 relative group/tip mr-3 text-[#0057BC] dark:text-[#00A3DE] hover:underline disabled:opacity-50"
                      >
                        {busy(invoice, "save") ? spinner : <Download className="w-4 h-4" />}
                        <Tip>Download PDF</Tip>
                      </button>
                    </>
                  )}
                  {canCancel && invoice.source === "uploaded" && invoice.status === "issued" && !invoice.hasDetail && (
                    <label
                      aria-label="Attach the detail PDF"
                      className="relative group/tip inline-flex items-center gap-1 mr-3 cursor-pointer text-slate-500 dark:text-slate-400 hover:underline focus-within:ring-2 focus-within:ring-[#0057BC]/40"
                    >
                      {busy(invoice, "attach") ? spinner : <Paperclip className="w-4 h-4" />}
                      <Tip>Attach the detail PDF</Tip>
                      <input
                        type="file"
                        accept=".pdf,application/pdf"
                        className="sr-only"
                        onChange={(e) => {
                          attachDetail(invoice, e.target.files?.[0]);
                          e.target.value = "";
                        }}
                      />
                    </label>
                  )}
                  {canCancel && invoice.status === "issued" && (
                    <button
                      type="button"
                      onClick={() => prepareNotice(new Set([invoice.id]), invoice.id)}
                      aria-label="Send completion notice"
                      disabled={preparing !== null || sendingNotice}
                      className={`relative group/tip inline-flex items-center gap-1 mr-3 text-[#0057BC] dark:text-[#00A3DE] hover:underline ${sendingNotice ? "disabled:opacity-50" : ""}`}
                   >
                      {preparing === invoice.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}
                      <Tip>Send completion notice</Tip>
                    </button>
                  )}
                  {canCancel && invoice.status !== "cancelled" && (invoice.status !== "issued" || invoice.mine) && (
                    <button
                      type="button"
                      aria-label="Cancel this invoice"
                      onClick={() => {
                        setCancelling(invoice);
                        setReason("");
                        setMessage("");
                      }}
                      disabled={sendingNotice}
                      className="relative group/tip inline-flex items-center gap-1 text-red-600 dark:text-red-400 hover:underline disabled:opacity-40 disabled:no-underline"
                   >
                      <Ban className="w-4 h-4" />
                      <Tip end>Cancel this invoice</Tip>
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {!isLoading && !error && shown.length === 0 && (
              <tr>
                <td colSpan={10} className="py-6 text-center text-slate-500 dark:text-slate-400">
                  {issued.length ? "No invoice matches the search and filter." : "No invoice has been issued yet."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {table.moreLeft && (
        <>
          <button
            type="button"
            onClick={() => table.boxRef.current?.scrollBy({ left: -400, behavior: "smooth" })}
            className="absolute left-1 top-0 inline-flex items-center gap-1 rounded-full bg-[#0057BC] px-3 py-1 text-xs font-semibold text-white shadow-md transition-colors duration-300 ease-in-out hover:bg-[#004494]"
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            More columns
          </button>
        </>
      )}
      {table.more && (
        <>
          <button
            type="button"
            onClick={() => table.boxRef.current?.scrollBy({ left: 400, behavior: "smooth" })}
            className="absolute right-1 top-0 inline-flex items-center gap-1 rounded-full bg-[#0057BC] px-3 py-1 text-xs font-semibold text-white shadow-md transition-colors duration-300 ease-in-out hover:bg-[#004494]"
          >
            More columns
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </>
      )}
      </div>
      {data?.truncated && (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Showing the newest {data.limit} issued invoices. Search by number or customer to find an older one.
        </p>
      )}

      {/* Cancelled invoices, put away: closed until asked for. */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-700">
        <button
          type="button"
          onClick={() => setShowCancelled((open) => !open)}
          aria-expanded={showCancelled}
          aria-controls="cancelled-invoices"
          className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm font-semibold text-[#2D2A28] dark:text-white hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors duration-300 ease-in-out rounded-xl"
        >
          <Archive className="w-4 h-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
          Cancelled invoices
          <span className="rounded-full border border-[#2D2A28]/40 dark:border-slate-500 px-2 py-0.5 text-xs font-medium text-[#2D2A28] dark:text-slate-300">
            {cancelledData ? (narrowed ? `${cancelledShown.length} of ${cancelledData.invoices.length}` : cancelledData.invoices.length) : "..."}
          </span>
          <ChevronDown
            aria-hidden="true"
            className={`ml-auto w-4 h-4 text-slate-500 dark:text-slate-400 transition-transform duration-300 ease-in-out ${showCancelled ? "rotate-180" : ""}`}
          />
        </button>
        {showCancelled && (
          <div id="cancelled-invoices" className="px-4 pb-4 animate-[fadeIn_0.3s_ease-in-out]">
            {cancelledError && (
              <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                {cancelledError.message}
              </p>
            )}
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1040px] text-sm">
                <thead>
                  <tr className="text-left text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
                    <th className="py-2 pr-3 font-semibold">Number</th>
                    <th className="py-2 pr-3 font-semibold">Title</th>
                    <th className="py-2 pr-3 font-semibold">Customer</th>
                    <th className="py-2 pr-3 font-semibold text-right">Amount (JPY)</th>
                    {showNotes && <th className="py-2 pr-3 font-semibold">Note</th>}
                    <th className="py-2 pr-3 font-semibold">Date</th>
                    <th className="py-2 pr-3 font-semibold whitespace-nowrap">Created</th>
                    <th className="py-2 pr-3 font-semibold">Created by</th>
                    <th className="py-2 pr-3 font-semibold whitespace-nowrap">Cancelled</th>
                    <th className="py-2 pr-3 font-semibold">Reason</th>
                    <th className="py-2 font-semibold">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {cancelledShown.map((invoice) => (
                    <tr key={invoice.id} className="border-b border-slate-100 dark:border-slate-800 align-middle">
                      <td className="py-2 pr-3 font-medium tabular-nums whitespace-nowrap text-[#2D2A28] dark:text-white">
                        {invoice.number}
                        <NumberChips invoice={invoice} />
                      </td>
                      <td className="py-2 pr-3 text-slate-700 dark:text-slate-200">{invoice.customerName ? invoice.title : "-"}</td>
                      <td className="py-2 pr-3 whitespace-nowrap text-slate-700 dark:text-slate-200" title={invoice.customerName || undefined}>{invoice.customerCode || invoice.customerName || "-"}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{invoice.total ? `¥${formatAmount(invoice.total, 0)}` : "-"}</td>
                      {showNotes && (
                        <td className="py-2 pr-3 text-slate-700 dark:text-slate-200 max-w-[16rem] break-words whitespace-pre-line">{invoice.descriptionNote || "-"}</td>
                      )}
                      <td className="py-2 pr-3 tabular-nums text-slate-600 dark:text-slate-300">{invoice.customerName ? invoice.invoiceDate : "-"}</td>
                      <td className="py-2 pr-3 tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-300" title={invoice.createdBy ? `Created by ${invoice.createdBy}` : undefined}>
                        {localStamp(invoice.createdOn) || "-"}
                      </td>
                      <td className="py-2 pr-3 text-slate-600 dark:text-slate-300">{invoice.createdBy || "-"}</td>
                      <td className="py-2 pr-3 tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-300">{localStamp(invoice.modifiedOn) || "-"}</td>
                      <td className="py-2 pr-3 text-slate-600 dark:text-slate-300 max-w-[16rem] break-words">{invoice.cancelReason || "-"}</td>
                      <td className="py-2 whitespace-nowrap">
                        {hasDocument(invoice) && (
                          <>
                            <button
                              type="button"
                              onClick={() => download(invoice, "preview")}
                              disabled={busyId === invoice.id}
                              className="inline-flex items-center gap-1 mr-3 text-[#0057BC] dark:text-[#00A3DE] hover:underline disabled:opacity-50"
                            >
                              {busy(invoice, "preview") ? spinner : <FileSearch className="w-4 h-4" />}
                              Preview
                            </button>
                            <button
                              type="button"
                              onClick={() => download(invoice)}
                              disabled={busyId === invoice.id}
                              className="inline-flex items-center gap-1 text-[#0057BC] dark:text-[#00A3DE] hover:underline disabled:opacity-50"
                            >
                              {busy(invoice, "save") ? spinner : <Download className="w-4 h-4" />}
                              PDF
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                  {cancelledData && cancelledShown.length === 0 && (
                    <tr>
                      <td colSpan={10} className="py-6 text-center text-slate-500 dark:text-slate-400">
                        {cancelledData.invoices.length ? "No cancelled invoice matches the search and filter." : "No invoice has been cancelled."}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {cancelledData?.truncated && (
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Showing the newest {cancelledData.limit} cancelled invoices.</p>
            )}
          </div>
        )}
      </div>

      {bulkOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm animate-[fadeIn_0.3s_ease-in-out] px-3">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Cancel the selected invoices"
            className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl max-w-md w-full max-h-[90vh] overflow-y-auto p-5 space-y-3 animate-[popIn_0.3s_ease-in-out]"
          >
            <h3 className="text-lg font-semibold text-[#2D2A28] dark:text-white">
              Cancel {bulkProgress?.total ?? pickedMine.length} {(bulkProgress?.total ?? pickedMine.length) === 1 ? "invoice" : "invoices"}?
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Each number stays on record as Cancelled and is not used again. One reason is recorded for all of them.
            </p>
            {pickedIssued.length > pickedMine.length && (
              <p role="status" className="text-sm font-medium text-slate-700 dark:text-slate-200">
                {pickedIssued.length - pickedMine.length} of the {pickedIssued.length} ticked can only be cancelled by the person who created them, so they are left out.
              </p>
            )}
            <ul className="max-h-40 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-sm tabular-nums text-slate-700 dark:text-slate-200 space-y-0.5">
              {pickedMine.map((invoice) => (
                <li key={invoice.id}>
                  {invoice.number} <span className="text-slate-500 dark:text-slate-400">- {invoice.customerName}, ¥{formatAmount(invoice.total, 0)}</span>
                </li>
              ))}
            </ul>
            <textarea
              className={`${FIELD} w-full`}
              rows={3}
              maxLength={1000}
              aria-label="Reason for cancelling"
              autoFocus
              value={reason}
              disabled={bulkProgress !== null}
              onChange={(e) => setReason(e.target.value)}
            />
            <div className="flex items-center justify-end gap-3">
              {bulkProgress && (
                <span className="mr-auto text-sm text-slate-500 dark:text-slate-400">
                  Cancelling {bulkProgress.done} of {bulkProgress.total}...
                </span>
              )}
              <button
                type="button"
                onClick={() => setBulkOpen(false)}
                disabled={bulkProgress !== null}
                className="px-4 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-600 disabled:opacity-50"
              >
                Keep invoices
              </button>
              <button
                type="button"
                onClick={confirmBulkCancel}
                disabled={!reason.trim() || pickedMine.length === 0 || bulkProgress !== null}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm rounded-lg bg-red-600 text-white disabled:opacity-50"
              >
                {bulkProgress && <Loader2 className="w-4 h-4 animate-spin" />}
                Cancel {bulkProgress?.total ?? pickedMine.length} {(bulkProgress?.total ?? pickedMine.length) === 1 ? "invoice" : "invoices"}
              </button>
            </div>
          </div>
        </div>
      )}

      {cancelling && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm animate-[fadeIn_0.3s_ease-in-out] px-3">
          <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl max-w-md w-full p-5 space-y-3 animate-[popIn_0.3s_ease-in-out]">
            <h3 className="text-lg font-semibold text-[#2D2A28] dark:text-white">
              {cancelling.status === "draft" ? "Delete" : "Cancel"} {cancelling.number}?
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {cancelling.status === "draft"
                ? "The reserved number is removed from the record. If it is the newest number, the next one reserved or issued gets it again; otherwise it stays unused."
                : "The number stays on record as Cancelled and is not used again. Enter the reason."}
            </p>
            {cancelling.status !== "draft" && (
              <textarea
                className={`${FIELD} w-full`}
                rows={3}
                maxLength={1000}
                aria-label="Reason for cancelling"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            )}
            <div className="flex justify-end gap-3">
              <button type="button" onClick={() => setCancelling(null)} className="px-4 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-600">
                {cancelling.status === "draft" ? "Keep number" : "Keep invoice"}
              </button>
              <button
                type="button"
                onClick={confirmCancel}
                disabled={(cancelling.status !== "draft" && !reason.trim()) || busyId === cancelling.id}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm rounded-lg bg-red-600 text-white disabled:opacity-50"
              >
                {busyId === cancelling.id && <Loader2 className="w-4 h-4 animate-spin" />}
                {cancelling.status === "draft" ? "Delete number" : "Cancel invoice"}
              </button>
            </div>
          </div>
        </div>
      )}
    </GlassCard>
    </div>
    </>
  );
}
