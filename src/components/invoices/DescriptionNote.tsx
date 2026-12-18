"use client";

import { useState } from "react";
import { MessageSquarePlus, Pencil } from "lucide-react";
import { INVOICE_LIMITS } from "@/lib/invoice/invoice-record";
import { MAX_NOTE_LINES } from "@/lib/invoice/description-note";

/** The first row whose added note would not fit under its description once printed, as a sentence; "" when all fit. */
export async function noteTooLong(rows: Array<{ label: string; note: string }>): Promise<string> {
  const { countWrappedNoteLines } = await import("@/lib/invoice/build-pdf");
  for (const { label, note } of rows) {
    if (!note) continue;
    const lines = await countWrappedNoteLines(note);
    if (lines > MAX_NOTE_LINES) return `The description added for ${label} takes ${lines} lines once printed; at most ${MAX_NOTE_LINES} fit. Shorten it.`;
  }
  return "";
}
import { FIELD } from "@/components/invoices/shared";

/**
 * The extra lines a person may add under an invoice's Description before issuing (a PO number, a remark).
 * They are printed under the first line, saved with the invoice, and shown in the saved list's Note column.
 */
export function useDescriptionNotes() {
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<Set<string>>(new Set());
  return {
    notes,
    open,
    /** What a row will print under its description ("" when nothing was added). */
    noteOf: (key: string) => notes[key]?.trim() ?? "",
    setNote: (key: string, value: string) => setNotes((all) => ({ ...all, [key]: value })),
    toggle: (key: string) =>
      setOpen((all) => {
        const next = new Set(all);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      }),
    /** A new file starts over. */
    reset: () => {
      setNotes({});
      setOpen(new Set());
    },
  };
}

export type DescriptionNotes = ReturnType<typeof useDescriptionNotes>;

/** The button at the end of a review row: Add description, or Edit description once something was written. */
export function DescriptionNoteButton({ notes, rowKey, label, disabled }: { notes: DescriptionNotes; rowKey: string; label: string; disabled?: boolean }) {
  const has = notes.noteOf(rowKey) !== "";
  const Icon = has ? Pencil : MessageSquarePlus;
  return (
    <button
      type="button"
      aria-expanded={notes.open.has(rowKey)}
      aria-label={`${has ? "Edit" : "Add"} description for ${label}`}
      disabled={disabled}
      onClick={() => notes.toggle(rowKey)}
      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold whitespace-nowrap transition-colors duration-300 ease-in-out disabled:opacity-40 disabled:cursor-not-allowed ${
        has
          ? "bg-[#0057BC]/10 text-[#0057BC] border-[#0057BC]/30 dark:bg-[#00A3DE]/15 dark:text-[#00A3DE] dark:border-[#00A3DE]/40"
          : "border-[#0057BC]/50 dark:border-[#00A3DE]/50 text-[#0057BC] dark:text-[#00A3DE] hover:bg-[#0057BC]/10 dark:hover:bg-[#00A3DE]/15"
      }`}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {has ? "Edit description" : "Add description"}
    </button>
  );
}

/** The row under a review row where the lines are typed. Renders nothing while closed. */
export function DescriptionNoteRow({ notes, rowKey, label, colSpan, disabled }: { notes: DescriptionNotes; rowKey: string; label: string; colSpan: number; disabled?: boolean }) {
  if (!notes.open.has(rowKey)) return null;
  const value = notes.notes[rowKey] ?? "";
  return (
    <tr className="border-b border-slate-100 dark:border-slate-800">
      <td colSpan={colSpan} className="pb-3 pr-3">
        <label className="flex flex-col gap-1.5 text-xs text-slate-500 dark:text-slate-400 animate-[fadeIn_0.3s_ease-in-out]">
          Added to the description of {label} (printed under its first line; up to {MAX_NOTE_LINES} lines)
          <textarea
            rows={3}
            disabled={disabled}
            maxLength={INVOICE_LIMITS.descriptionNote}
            className={`${FIELD} disabled:opacity-50`}
            value={value}
            onChange={(e) => notes.setNote(rowKey, e.target.value)}
          />
        </label>
      </td>
    </tr>
  );
}
