"use client";

import { useEffect, useRef, useState } from "react";
import { mutate } from "swr";
import Link from "next/link";
import { Check, Eye, Loader2, Mail, Paperclip, X } from "lucide-react";
import { UserSearchSelect, type Office365User } from "@/components/ui/UserSearchSelect";
import { GlassCard } from "@/components/ui/GlassCard";
import { PRIMARY_ACTION_FILL } from "@/components/ui/Button";
import { useAuth } from "@/components/providers/AuthProvider";
import type { Customer } from "@/lib/invoice/customer-record";
import type { SavedAttachment, SavedInvoice } from "@/lib/invoice/invoice-record";
import { APP_SUBJECT_PREFIX, sendInvoiceNotice } from "@/lib/notify/send-mail";
import { buildInvoiceNotice, type InvoiceNoticeInput } from "@/lib/notify/invoice-notice";
import { MailPreviewModal, type MailPreviewProps } from "@/components/ui/MailPreviewModal";
import { CANCELLED_INVOICES_KEY, ISSUED_INVOICES_KEY } from "@/components/invoices/shared";
import {
  ATTACHMENT_ACCEPT_ATTR,
  MAX_ATTACHMENT_BYTES,
  attachmentTypeOf,
  formatBytes,
  screenAttachment,
  type GraphFileAttachment,
} from "@/lib/notify/attachments";

/** One invoice just issued, with what the mail needs of it. */
export interface NotifyItem {
  invoice: SavedInvoice;
  /** What the invoice prints in its Description column. */
  description: string;
  /** The PDF made from the saved invoice (an object URL), when there is one. */
  fileUrl?: string;
  fileName?: string;
  /** Makes the PDF when there is none yet - an invoice picked from the saved list, rebuilt from its saved data. */
  makePdf?: () => Promise<Blob>;
  /** Reads the detail PDF an ad-hoc invoice was registered with; only set when it has one. */
  makeDetailPdf?: () => Promise<Blob>;
}

type Status = { state: "idle" } | { state: "sending" } | { state: "sent"; note?: string } | { state: "failed"; message: string };

/** A file kept with an invoice that could not be fetched for the mail: its message names the file and is safe to show. */
class KeptFileError extends Error {}

/** The address of a directory person - the same order the rest of the app reads it in. */
const addressOf = (user: Office365User): string => (user.mail || user.email || user.userPrincipalName || "").trim();

/** The saved addresses followed by the ones added here, without the same address twice. */
function mergeAddresses(saved: string[], added: string[]): string[] {
  const seen = new Set(saved.map((a) => a.toLowerCase()));
  return [...saved, ...added.filter((a) => !seen.has(a.toLowerCase()))];
}

/** A file's bytes as base64, the way Graph takes an attachment. */
async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(binary);
}

/**
 * After issuing: tell each site's accounting by mail, one message per company listing all of
 * its invoices of this batch.
 *
 * **Not sent by issuing.** The mail leaves the company, so the person sees who it goes to
 * (To and Cc, kept in Admin > Mail Notifications) and presses Send. It goes from their own
 * mailbox, like the invitation. A company with no recipient set is listed and skipped.
 */
export function NotifyPanel({
  items,
  customers,
  title = "3. Send the notices to each site's accounting",
  onClose,
  onBusyChange,
}: {
  items: NotifyItem[];
  customers: Customer[];
  title?: string;
  /** Cancel: put the panel away without sending. Mail can still be sent from the saved list. */
  onClose: () => void;
  /** Told when a send run starts and ends, so that nothing outside rebuilds or closes the panel meanwhile. */
  onBusyChange?: (busy: boolean) => void;
}) {
  const { user, getGraphMailAccessToken, getGraphAccessToken } = useAuth();
  /** Recipients added here for this send only, per company (they are not saved to Admin > Mail Notifications). */
  const [extra, setExtra] = useState<Record<string, { to: string[]; cc: string[] }>>({});
  /** Which list the next person picked for a company goes into. */
  const [addTo, setAddTo] = useState<Record<string, "to" | "cc">>({});
  const [attach, setAttach] = useState(true);
  /** The detail PDFs are not attached unless the sender ticks it: it is a second file the company may not need. */
  const [attachDetail, setAttachDetail] = useState(false);
  const hasDetails = items.some((i) => i.makeDetailPdf);
  const [status, setStatus] = useState<Record<string, Status>>({});
  /** The extra files kept with each invoice (a purchase order, a spreadsheet), by invoice id; they go with its mail every time it is sent. */
  const [kept, setKept] = useState<Record<string, SavedAttachment[]>>({});
  const [uploading, setUploading] = useState<Record<string, boolean>>({});
  const [extraProblem, setExtraProblem] = useState<Record<string, string>>({});
  /** The mail being previewed (nothing is sent), if the dialog is open. */
  const [preview, setPreview] = useState<Omit<MailPreviewProps, "onClose"> | null>(null);
  /**
   * The addresses (and so the companies) taken **out** of this send - everything is in until unticked, which is
   * the default asked for. Keyed `to|company|address` / `cc|company|address`. A company with no To left is skipped.
   */
  const [off, setOff] = useState<Set<string>>(new Set());
  /** True from the moment Send is pressed to the end of the run - before any row says "sending" (the token is awaited first), so a quick second press cannot start a second run and mail everybody twice. */
  const running = useRef(false);
  /** The same span as `running`, for the buttons: Cancel must not look as if it stopped a run already started. */
  const [busy, setBusy] = useState(false);

  const groups = new Map<string, NotifyItem[]>();
  for (const item of items) {
    const key = item.invoice.customerCode.toLowerCase();
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  /** Put a person picked from the registered users on this company's To or Cc, ticked. */
  const addRecipient = (company: string, kind: "to" | "cc", address: string) => {
    if (running.current) return;
    const clean = address.trim();
    const row = rows.find((r) => r.key === company);
    // Already on this company's To or Cc (saved or added): once is enough, the same person is not put on both.
    if (!clean || !row || [...row.to, ...row.cc].some((a) => a.toLowerCase() === clean.toLowerCase())) return;
    setExtra((all) => {
      const mine = all[company] ?? { to: [], cc: [] };
      return { ...all, [company]: { ...mine, [kind]: [...mine[kind], clean] } };
    });
  };
  const removeRecipient = (company: string, kind: "to" | "cc", address: string) => {
    if (running.current) return;
    setExtra((all) => {
      const mine = all[company];
      if (!mine) return all;
      return { ...all, [company]: { ...mine, [kind]: mine[kind].filter((a) => a !== address) } };
    });
    // A stale "unticked" mark would otherwise hide the same address when it is added again.
    setOff((current) => {
      const next = new Set(current);
      next.delete(addrKey(kind, company, address));
      return next;
    });
  };
  const addrKey = (kind: "to" | "cc", company: string, address: string) => `${kind}|${company}|${address}`;
  const rows = [...groups.entries()].map(([key, list]) => {
    const customer = customers.find((c) => c.code.toLowerCase() === key);
    const saved = { to: customer?.notifyTo ?? [], cc: customer?.notifyCc ?? [] };
    const to = mergeAddresses(saved.to, extra[key]?.to ?? []);
    const cc = mergeAddresses(saved.cc, extra[key]?.cc ?? []);
    return {
      key,
      list,
      customer,
      to,
      cc,
      toSel: to.filter((a) => !off.has(addrKey("to", key, a))),
      ccSel: cc.filter((a) => !off.has(addrKey("cc", key, a))),
    };
  });
  type Row = (typeof rows)[number];
  /** Rows that could still be sent (a recipient exists, not sent yet) - what the ticks are about. */
  const choosable = rows.filter((r) => r.to.length > 0 && status[r.key]?.state !== "sent");
  const sendable = choosable.filter((r) => r.toSel.length > 0);

  /* Nothing may be re-ticked while mails are going out: the send reads the ticks as they were when it started. */
  const toggleAddress = (kind: "to" | "cc", company: string, address: string) =>
    setOff((current) => {
      if (running.current || rows.some((r) => status[r.key]?.state === "sending")) return current;
      const next = new Set(current);
      const key = addrKey(kind, company, address);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  /** Tick or untick every address of the given companies at once. */
  const setRows = (targets: Row[], on: boolean) =>
    setOff((current) => {
      if (running.current || rows.some((r) => status[r.key]?.state === "sending")) return current;
      const next = new Set(current);
      for (const row of targets) {
        for (const address of row.to) (on ? next.delete(addrKey("to", row.key, address)) : next.add(addrKey("to", row.key, address)));
        for (const address of row.cc) (on ? next.delete(addrKey("cc", row.key, address)) : next.add(addrKey("cc", row.key, address)));
      }
      return next;
    });

  const senderName = user?.userMetadata?.displayName || user?.email || "Invoice Portal";

  /** What one company's mail says - the same for the preview and for the send, so they cannot differ. */
  function noticeFor(list: NotifyItem[]): Omit<InvoiceNoticeInput, "attached"> {
    const first = list[0].invoice;
    return {
      customerName: first.customerName,
      invoiceDate: first.invoiceDate,
      monthLabel: first.monthLabel,
      senderName,
      origin: window.location.origin,
      invoices: list.map(({ invoice, description }) => ({
        number: invoice.number,
        title: invoice.title,
        description,
        amount: invoice.total,
      })),
    };
  }

  function previewRow(row: Row) {
    const withPdf = row.list.filter((item) => item.fileUrl || item.makePdf);
    const details = attach && attachDetail ? row.list.filter((item) => item.makeDetailPdf) : [];
    const { subject, html } = buildInvoiceNotice({ ...noticeFor(row.list), attached: attach && withPdf.length > 0 });
    setPreview({
      to:
        row.toSel.length > 0
          ? row.toSel.join("; ")
          : row.to.length > 0
            ? "(no recipient is ticked - no mail would be sent)"
            : `(no recipient is set for ${row.customer?.code ?? "this company"} - no mail would be sent)`,
      cc: row.ccSel.join("; "),
      subject: `${APP_SUBJECT_PREFIX} ${subject}`,
      // The files kept with the invoices go whatever "Attach the PDFs" says, so the preview lists them too.
      attachments: [
        ...(attach ? [...withPdf.map((item) => item.fileName ?? `${item.invoice.number}.pdf`), ...details.map((item) => `${item.invoice.number}-detail.pdf`)] : []),
        ...keptOf(row).map((file) => file.name),
      ],
      html,
    });
  }

  /** Send the given companies' mails (all the ticked ones, or just one) - one run at a time. */
  async function runSend(targets: Row[]) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    onBusyChange?.(true);
    try {
      await sendRows(targets);
    } finally {
      running.current = false;
      setBusy(false);
      onBusyChange?.(false);
    }
  }

  const sendAll = () => runSend(sendable);

  async function loadKept(invoiceId: string) {
    try {
      const response = await fetch(`/api/invoices/${invoiceId}/attachments`);
      const data = await response.json().catch(() => ({}));
      if (response.ok) setKept((all) => ({ ...all, [invoiceId]: (data.attachments ?? []) as SavedAttachment[] }));
    } catch {
      // The list stays as it was; sending without them is refused below if one is still unknown.
    }
  }
  // What is already kept, for the invoices of this panel. The key of the panel changes with its invoices.
  useEffect(() => {
    void Promise.all(items.map((i) => loadKept(i.invoice.id)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** The kept files of a company's invoices, in the order of its numbers. */
  const keptOf = (row: { list: NotifyItem[] }) => row.list.flatMap((i) => (kept[i.invoice.id] ?? []).map((file) => ({ ...file, invoiceId: i.invoice.id, number: i.invoice.number })));

  async function addExtras(row: { key: string; list: NotifyItem[] }, files: FileList | null) {
    if (!files || files.length === 0) return;
    // One company's mail covers all its invoices, so the files are kept with the first one.
    const target = row.list[0].invoice.id;
    const have = keptOf(row).map((f) => ({ name: f.name, size: f.size }));
    const problems: string[] = [];
    setUploading((all) => ({ ...all, [row.key]: true }));
    for (const file of Array.from(files)) {
      const screened = screenAttachment(file, have);
      if ("problem" in screened) {
        problems.push(screened.problem);
        continue;
      }
      const form = new FormData();
      form.set("file", file);
      try {
        const response = await fetch(`/api/invoices/${target}/attachments`, { method: "POST", body: form });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) problems.push(data.error || `${file.name} could not be kept.`);
        else have.push({ name: file.name, size: file.size });
      } catch {
        problems.push(`${file.name} could not be kept.`);
      }
    }
    await loadKept(target);
    setUploading((all) => ({ ...all, [row.key]: false }));
    setExtraProblem((all) => ({ ...all, [row.key]: problems.join(" ") }));
  }
  async function removeExtra(row: { key: string }, invoiceId: string, attachmentId: string) {
    setExtraProblem((all) => ({ ...all, [row.key]: "" }));
    try {
      const response = await fetch(`/api/invoices/${invoiceId}/attachments/${attachmentId}`, { method: "DELETE" });
      if (!response.ok) setExtraProblem((all) => ({ ...all, [row.key]: "The file could not be removed." }));
    } catch {
      setExtraProblem((all) => ({ ...all, [row.key]: "The file could not be removed." }));
    }
    await loadKept(invoiceId);
  }

  /** Keep the fact that these invoices' notice went out, so the saved list says Sent. Best effort: the mail is already gone. */
  async function markNotified(ids: string[]): Promise<boolean> {
    try {
      const response = await fetch("/api/invoices/notified", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids, sent: true }),
      });
      if (!response.ok) return false;
      await Promise.all([mutate(ISSUED_INVOICES_KEY), mutate(CANCELLED_INVOICES_KEY)]);
      return true;
    } catch {
      return false;
    }
  }

  async function sendRows(targets: Row[]) {
    // Opens a Microsoft sign-in window when the token cannot be had silently - this runs from the Send click.
    const token = await getGraphMailAccessToken();
    for (const row of targets) {
      setStatus((s) => ({ ...s, [row.key]: { state: "sending" } }));
      try {
        const pdfs: GraphFileAttachment[] = [];
        let bytes = 0;
        if (attach) {
          for (const item of row.list) {
            const [blob, detail] = await Promise.all([
              item.fileUrl ? fetch(item.fileUrl).then((r) => r.blob()) : item.makePdf ? item.makePdf() : Promise.resolve(null),
              attachDetail && item.makeDetailPdf ? item.makeDetailPdf() : Promise.resolve(null),
            ]);
            for (const [file, name] of [
              [blob, item.fileName ?? `${item.invoice.number}.pdf`],
              [detail, `${item.invoice.number}-detail.pdf`],
            ] as const) {
              if (!file) continue;
              bytes += file.size;
              pdfs.push({ "@odata.type": "#microsoft.graph.fileAttachment", name, contentType: "application/pdf", contentBytes: await toBase64(file) });
            }
          }
        }
        // The files kept with these invoices go too, every time. Unknown (not read yet) is not "none": a mail must not leave without them.
        if (row.list.some((i) => kept[i.invoice.id] === undefined)) {
          setStatus((s) => ({ ...s, [row.key]: { state: "failed", message: "The files kept with these invoices could not be read yet. Wait a moment and try again." } }));
          continue;
        }
        const extra = keptOf(row);
        bytes += extra.reduce((total, f) => total + f.size, 0);
        // One message carries a few MB at most; say so here rather than let Graph refuse the whole mail.
        if (bytes > MAX_ATTACHMENT_BYTES) {
          setStatus((s) => ({
            ...s,
            [row.key]: {
              state: "failed",
              message: `The attachments are ${(bytes / 1024 / 1024).toFixed(1)} MB, more than one mail can carry. Untick "Also attach the detail PDFs", remove an extra file, or send this company's files from Outlook.`,
            },
          }));
          continue;
        }
        for (const file of extra) {
          const response = await fetch(`/api/invoices/${file.invoiceId}/attachments/${file.id}`);
          if (!response.ok) throw new KeptFileError(`${file.name} could not be read. Nothing was sent to this company.`);
          pdfs.push({
            "@odata.type": "#microsoft.graph.fileAttachment",
            name: file.name,
            contentType: attachmentTypeOf(file.name) ?? "application/octet-stream",
            contentBytes: await toBase64(await response.blob()),
          });
        }
        const outcome = await sendInvoiceNotice(
          noticeFor(row.list),
          row.toSel,
          row.ccSel,
          pdfs,
          token
        );
        const recorded = outcome.sent > 0 ? await markNotified(row.list.map((i) => i.invoice.id)) : true;
        const note = [outcome.problem, recorded ? "" : "The list could not be marked Sent."].filter(Boolean).join(" ") || undefined;
        setStatus((s) => ({
          ...s,
          [row.key]: outcome.sent > 0 ? { state: "sent", note } : { state: "failed", message: outcome.problem ?? "It could not be sent." },
        }));
      } catch (error) {
        // A kept file that could not be read says which one; anything else stays generic (it may carry details).
        const message = error instanceof KeptFileError ? error.message : "It could not be sent.";
        setStatus((s) => ({ ...s, [row.key]: { state: "failed", message } }));
      }
    }
  }

  /** From the Send press (the token is awaited before any row says "sending") to the end of the run. */
  const sending = busy || rows.some((r) => status[r.key]?.state === "sending");

  return (
    <GlassCard className="p-4 md:p-6 space-y-4">
      <div className="flex items-center gap-2">
        <Mail className="w-5 h-5 text-[#0057BC] dark:text-[#00A3DE]" />
        <h2 className="text-base font-semibold text-[#2D2A28] dark:text-white">{title}</h2>
      </div>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        One mail per company, from your own mailbox. Recipients are kept in{" "}
        <Link href="/admin/notifications" className="underline">
          Admin &gt; Mail Notifications
        </Link>
        .
      </p>

      {choosable.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <span className="text-slate-600 dark:text-slate-300">
            {sendable.length} of {choosable.length} {choosable.length === 1 ? "mail" : "mails"} selected
          </span>
          <button type="button" onClick={() => setRows(choosable, true)} disabled={sending} className="text-[#0057BC] dark:text-[#00A3DE] hover:underline disabled:opacity-40 disabled:no-underline">
            Select all
          </button>
          <button type="button" onClick={() => setRows(choosable, false)} disabled={sending} className="text-slate-500 dark:text-slate-400 hover:underline disabled:opacity-40 disabled:no-underline">
            Select none
          </button>
        </div>
      )}

      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {rows.map((row) => {
          const st = status[row.key] ?? { state: "idle" as const };
          return (
            <li key={row.key} className="py-3 text-sm space-y-1">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <span className="font-medium text-[#2D2A28] dark:text-white">
                  {row.to.length > 0 && st.state !== "sent" && (
                    <input
                      type="checkbox"
                      aria-label={`Send the mail to ${row.list[0].invoice.customerName}`}
                      className="mr-2 w-4 h-4 align-[-2px] accent-[#0057BC]"
                      checked={row.toSel.length > 0}
                      disabled={sending}
                      onChange={(e) => setRows([row], e.target.checked)}
                    />
                  )}
                  {row.list[0].invoice.customerName}{" "}
                  <span className="font-normal text-slate-500 dark:text-slate-400">({row.list.map((i) => i.invoice.number).join(", ")})</span>
                </span>
                <span className="inline-flex flex-wrap items-center gap-x-4 gap-y-1">
                  <button
                    type="button"
                    onClick={() => previewRow(row)}
                    className="inline-flex items-center gap-1 text-[#0057BC] dark:text-[#00A3DE] hover:underline"
                  >
                    <Eye className="w-4 h-4" aria-hidden="true" />
                    Preview mail
                  </button>
                  {row.to.length > 0 && st.state !== "sent" && (
                    <button
                      type="button"
                      onClick={() => runSend([row])}
                      disabled={sending || row.toSel.length === 0}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#0057BC]/50 dark:border-[#00A3DE]/50 px-2.5 py-1 font-semibold text-[#0057BC] dark:text-[#00A3DE] hover:bg-[#0057BC]/10 dark:hover:bg-[#00A3DE]/15 transition-colors duration-300 ease-in-out disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Mail className="w-4 h-4" aria-hidden="true" />
                      Send this mail
                    </button>
                  )}
                </span>
                {st.state === "sending" && (
                  <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
                    <Loader2 className="w-4 h-4 animate-spin" /> Sending...
                  </span>
                )}
                {st.state === "sent" && (
                  <span className="inline-flex items-center gap-1 text-[#0057BC] dark:text-[#00A3DE]">
                    <Check className="w-4 h-4" /> Sent
                  </span>
                )}
              </div>
              {row.to.length > 0 || row.cc.length > 0 ? (
                <div className="space-y-1 text-slate-600 dark:text-slate-300">
                  {(["to", "cc"] as const).map((kind) => {
                    const addresses = kind === "to" ? row.to : row.cc;
                    if (addresses.length === 0) return null;
                    return (
                      <div key={kind} className="flex flex-wrap items-center gap-x-4 gap-y-1">
                        <span className="w-6 text-slate-500 dark:text-slate-400">{kind === "to" ? "To:" : "Cc:"}</span>
                        {addresses.map((address) => (
                          <label key={address} className={`inline-flex items-center gap-1.5 break-all ${st.state === "sent" ? "" : "cursor-pointer"}`}>
                            {st.state !== "sent" && (
                              <input
                                type="checkbox"
                                className="w-4 h-4 accent-[#0057BC]"
                                checked={!off.has(addrKey(kind, row.key, address))}
                                disabled={sending}
                                onChange={() => toggleAddress(kind, row.key, address)}
                              />
                            )}
                            {address}
                            {st.state !== "sent" && extra[row.key]?.[kind].includes(address) && (
                              <button
                                type="button"
                                aria-label={`Remove ${address}`}
                                disabled={sending}
                                onClick={(e) => {
                                  e.preventDefault();
                                  removeRecipient(row.key, kind, address);
                                }}
                                className="rounded-full p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40"
                              >
                                <X className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            )}
                          </label>
                        ))}
                      </div>
                    );
                  })}
                  {st.state !== "sent" && row.toSel.length === 0 && (
                    <p className="text-slate-500 dark:text-slate-400">No To address is ticked, so no mail will be sent to this company.</p>
                  )}
                </div>
              ) : (
                <p className="text-slate-500 dark:text-slate-400">
                  No recipient is set for {row.customer?.code ?? "this company"}, so no mail will be sent unless you add one below. To keep recipients, set them in{" "}
                  <Link href="/admin/notifications" className="underline">
                    Admin &gt; Mail Notifications
                  </Link>
                  .
                </p>
              )}
              {st.state !== "sent" && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <div role="group" aria-label="Add the person to" className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 text-xs">
                    {(["to", "cc"] as const).map((kind) => {
                      const on = (addTo[row.key] ?? "to") === kind;
                      return (
                        <button
                          key={kind}
                          type="button"
                          aria-pressed={on}
                          disabled={sending}
                          onClick={() => setAddTo((all) => ({ ...all, [row.key]: kind }))}
                          className={`px-2.5 py-1 rounded-md font-medium transition-colors duration-300 ease-in-out ${
                            on ? "bg-white dark:bg-slate-600 text-[#0057BC] dark:text-[#00A3DE] shadow-sm" : "text-slate-500 dark:text-slate-400"
                          }`}
                        >
                          {kind === "to" ? "To" : "Cc"}
                        </button>
                      );
                    })}
                  </div>
                  <div className="w-72 max-w-full">
                    {/* Always empty after a pick, so the next person can be searched straight away. */}
                    <UserSearchSelect
                      selectedUser={null}
                      onSelect={(picked) => {
                        if (picked) addRecipient(row.key, addTo[row.key] ?? "to", addressOf(picked));
                      }}
                      getAccessToken={getGraphAccessToken}
                      placeholder="Add a registered user to this mail..."
                      leadIcon="plus"
                      registeredOnly
                      disabled={sending}
                      compact
                    />
                  </div>
                </div>
              )}
              {st.state !== "sent" && (
                <div className="space-y-1 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {/* The input stays in the label (sr-only) so the keyboard can still reach it. */}
                    <label className={`inline-flex items-center gap-1.5 rounded-lg border border-[#0057BC]/50 dark:border-[#00A3DE]/50 px-2.5 py-1 text-xs font-semibold text-[#0057BC] dark:text-[#00A3DE] transition-colors duration-300 ease-in-out focus-within:ring-2 focus-within:ring-[#0057BC]/40 ${sending || uploading[row.key] ? "opacity-40" : "cursor-pointer hover:bg-[#0057BC]/10 dark:hover:bg-[#00A3DE]/15"}`}>
                      {uploading[row.key] ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />}
                      {uploading[row.key] ? "Keeping..." : "Attach files"}
                      <input
                        type="file"
                        multiple
                        accept={ATTACHMENT_ACCEPT_ATTR}
                        disabled={sending || uploading[row.key]}
                        className="sr-only"
                        onChange={(e) => {
                          const input = e.currentTarget;
                          void addExtras(row, input.files).finally(() => {
                            input.value = "";
                          });
                        }}
                      />
                    </label>
                    {keptOf(row).map((file) => (
                      <span key={file.id} className="inline-flex items-center gap-1 rounded-full bg-slate-100 dark:bg-slate-800 pl-2.5 pr-1 py-0.5 text-xs text-slate-700 dark:text-slate-200">
                        {file.name} <span className="text-slate-500 dark:text-slate-400">({formatBytes(file.size)}{row.list.length > 1 ? `, ${file.number}` : ""})</span>
                        <button
                          type="button"
                          aria-label={`Remove ${file.name}`}
                          disabled={sending || uploading[row.key]}
                          onClick={() => removeExtra(row, file.invoiceId, file.id)}
                          className="rounded-full p-0.5 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40"
                        >
                          <X className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </span>
                    ))}
                  </div>
                  {extraProblem[row.key] && (
                    <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                      {extraProblem[row.key]}
                    </p>
                  )}
                </div>
              )}
              {st.state === "sent" && st.note && <p className="text-slate-500 dark:text-slate-400">{st.note}</p>}
              {st.state === "failed" && (
                <p role="alert" className="text-red-600 dark:text-red-400">
                  {st.message}
                </p>
              )}
            </li>
          );
        })}
      </ul>

      <div className="flex flex-wrap items-center gap-4">
        <button
          type="button"
          disabled={sendable.length === 0 || busy}
          onClick={sendAll}
          className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl font-semibold transition-colors duration-300 ease-in-out disabled:opacity-40 disabled:cursor-not-allowed ${PRIMARY_ACTION_FILL}`}
        >
          {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}
          {sendable.length === 0
            ? choosable.length > 0
              ? "No mail selected"
              : "Nothing to send"
            : `Send ${sendable.length} ${sendable.length === 1 ? "mail" : "mails"}`}
        </button>
        <button
          type="button"
          onClick={onClose}
          disabled={busy}
          className="px-5 py-2.5 rounded-xl font-semibold border border-slate-900 dark:border-slate-300 bg-white dark:bg-slate-900 text-slate-900 dark:text-white hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors duration-300 ease-in-out disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {choosable.length > 0 ? "Cancel" : "Close"}
        </button>
        <label className="inline-flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300 cursor-pointer">
          <input type="checkbox" checked={attach} onChange={(e) => setAttach(e.target.checked)} className="w-4 h-4 accent-[#0057BC]" />
          Attach the PDFs
        </label>
        {hasDetails && (
          <label className={`inline-flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300 ${attach ? "cursor-pointer" : "opacity-40"}`}>
            <input type="checkbox" checked={attach && attachDetail} disabled={!attach} onChange={(e) => setAttachDetail(e.target.checked)} className="w-4 h-4 accent-[#0057BC]" />
            Also attach the detail PDFs
          </label>
        )}
      </div>
      {preview && <MailPreviewModal {...preview} onClose={() => setPreview(null)} />}
    </GlassCard>
  );
}
