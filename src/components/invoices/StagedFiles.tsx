"use client";

import { useRef, useState } from "react";
import { Paperclip, X } from "lucide-react";
import { ATTACHMENT_ACCEPT_ATTR, formatBytes, screenAttachment } from "@/lib/notify/attachments";

/**
 * Files a person picks on a review row **before issuing**: an order form, an Excel breakdown. They wait in the
 * browser; right after the invoice is issued each one is saved with it (the same store as step 3's Attach files),
 * so the notice mail carries them and they can be sent again later.
 */
export function useStagedFiles() {
  const [files, setFiles] = useState<Record<string, File[]>>({});
  const [problem, setProblem] = useState<Record<string, string>>({});
  return {
    files,
    problem,
    filesOf: (key: string): File[] => files[key] ?? [],
    add: (key: string, picked: FileList | null) => {
      if (!picked || picked.length === 0) return;
      const have = [...(files[key] ?? [])];
      const issues: string[] = [];
      for (const file of Array.from(picked)) {
        const screened = screenAttachment(file, have);
        if ("problem" in screened) issues.push(screened.problem);
        else have.push(file);
      }
      setFiles((all) => ({ ...all, [key]: have }));
      setProblem((all) => ({ ...all, [key]: issues.join(" ") }));
    },
    remove: (key: string, index: number) => setFiles((all) => ({ ...all, [key]: (all[key] ?? []).filter((_, i) => i !== index) })),
    /** A new file starts over. */
    reset: () => {
      setFiles({});
      setProblem({});
    },
  };
}

export type StagedFiles = ReturnType<typeof useStagedFiles>;

/**
 * Save the staged files with the invoices just issued. `pairs` says which invoice came from which review row.
 * Returns a sentence about what could not be kept ("" when all went through): the invoice is issued either way,
 * and step 3 can attach the rest.
 */
export async function keepStagedFiles(staged: StagedFiles, pairs: Array<{ rowKey: string; invoiceId: string; number: string }>): Promise<string> {
  const failed: string[] = [];
  for (const { rowKey, invoiceId, number } of pairs) {
    for (const file of staged.filesOf(rowKey)) {
      const form = new FormData();
      form.set("file", file);
      try {
        const response = await fetch(`/api/invoices/${invoiceId}/attachments`, { method: "POST", body: form });
        if (!response.ok) failed.push(`${file.name} (${number})`);
      } catch {
        failed.push(`${file.name} (${number})`);
      }
    }
  }
  return failed.length > 0 ? `The invoices are issued, but these files could not be kept: ${failed.join(", ")}. Attach them again in step 3.` : "";
}

/** The paperclip button beside Add description. */
export function StagedFilesButton({ staged, rowKey, label, disabled }: { staged: StagedFiles; rowKey: string; label: string; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const count = staged.filesOf(rowKey).length;
  return (
    <>
      <button
        type="button"
        aria-label={`Attach files to the invoice for ${label}`}
        disabled={disabled}
        onClick={() => input.current?.click()}
        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold whitespace-nowrap transition-colors duration-300 ease-in-out disabled:opacity-40 disabled:cursor-not-allowed ${
          count > 0
            ? "bg-[#0057BC]/10 text-[#0057BC] border-[#0057BC]/30 dark:bg-[#00A3DE]/15 dark:text-[#00A3DE] dark:border-[#00A3DE]/40"
            : "border-[#0057BC]/50 dark:border-[#00A3DE]/50 text-[#0057BC] dark:text-[#00A3DE] hover:bg-[#0057BC]/10 dark:hover:bg-[#00A3DE]/15"
        }`}
      >
        <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
        {count > 0 ? `Files (${count})` : "Attach files"}
      </button>
      <input
        ref={input}
        type="file"
        multiple
        accept={ATTACHMENT_ACCEPT_ATTR}
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          staged.add(rowKey, e.currentTarget.files);
          e.currentTarget.value = "";
        }}
      />
    </>
  );
}

/** Under a review row: the chosen files with a remove button each, and what was refused. Nothing while empty. */
export function StagedFilesRow({ staged, rowKey, colSpan, disabled }: { staged: StagedFiles; rowKey: string; colSpan: number; disabled?: boolean }) {
  const files = staged.filesOf(rowKey);
  const problem = staged.problem[rowKey];
  if (files.length === 0 && !problem) return null;
  return (
    <tr className="border-b border-slate-100 dark:border-slate-800">
      <td colSpan={colSpan} className="pb-3 pr-3">
        <div className="flex flex-col gap-1.5 text-xs animate-[fadeIn_0.3s_ease-in-out]">
          {files.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-slate-500 dark:text-slate-400">Saved with the invoice when it is issued:</span>
              {files.map((file, i) => (
                <span key={`${file.name}-${i}`} className="inline-flex items-center gap-1 rounded-full bg-slate-100 dark:bg-slate-800 pl-2.5 pr-1 py-0.5 text-slate-700 dark:text-slate-200">
                  {file.name} <span className="text-slate-500 dark:text-slate-400">({formatBytes(file.size)})</span>
                  <button
                    type="button"
                    aria-label={`Remove ${file.name}`}
                    disabled={disabled}
                    onClick={() => staged.remove(rowKey, i)}
                    className="rounded-full p-0.5 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                </span>
              ))}
            </div>
          )}
          {problem && (
            <p role="alert" className="text-red-600 dark:text-red-400">
              {problem}
            </p>
          )}
        </div>
      </td>
    </tr>
  );
}
