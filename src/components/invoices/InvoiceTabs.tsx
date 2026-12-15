"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Building2, FilePlus2, FlaskConical, Receipt, Upload } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { mayCancelInvoices } from "@/lib/types/user-profile";

const UPLOAD_HREF = "/invoices/upload";

/** The two ways an invoice gets into the app. */
const MODES = [
  { href: "/invoices", label: "Create new", note: "from an Excel file", Icon: FilePlus2 },
  { href: UPLOAD_HREF, label: "Upload ad-hoc invoice", note: "a PDF already made", Icon: Upload },
] as const;

/** The monthly Excel files an invoice is created from. */
const TABS = [
  { href: "/invoices", label: "Expenses", note: "(paid on behalf)", Icon: Receipt },
  { href: "/invoices/ga", label: "Expenses", note: "(GA)", Icon: Building2 },
  { href: "/invoices/patent-rd", label: "Patent & R&D", note: null, Icon: FlaskConical },
] as const;

/**
 * Two levels, so that creating and uploading are never taken for each other: first which of the two,
 * as large filled tabs, and under "Create new" which Excel file, as a segmented control. Those who
 * may not issue see only the second.
 */
export function InvoiceTabs() {
  const pathname = usePathname();
  const { role, user } = useAuth();
  const uploading = pathname === UPLOAD_HREF;

  return (
    <div className="space-y-3">
      {mayCancelInvoices(role, user?.email) && (
        <nav aria-label="Create or upload" className="grid grid-cols-2 gap-2 md:gap-3">
          {MODES.map(({ href, label, note, Icon }) => {
            const active = (href === UPLOAD_HREF) === uploading;
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={`flex items-center justify-center gap-2 md:gap-3 rounded-2xl border-2 px-3 py-3 md:py-4 transition-all duration-300 ease-in-out ${
                  active
                    ? "border-[#0057BC] bg-[#0057BC] text-white shadow-md"
                    : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-[#0057BC] dark:hover:border-[#00A3DE]"
                }`}
              >
                <Icon className="w-5 h-5 md:w-6 md:h-6 shrink-0" aria-hidden="true" />
                <span className="leading-tight">
                  <span className="block text-sm md:text-base font-bold">{label}</span>
                  <span className={`block text-xs ${active ? "text-white/80" : "text-slate-500 dark:text-slate-400"}`}>{note}</span>
                </span>
              </Link>
            );
          })}
        </nav>
      )}

      {!uploading && (
        <nav
          aria-label="Excel file"
          className="inline-flex max-w-full items-stretch gap-1 rounded-2xl bg-slate-100 dark:bg-slate-800 p-1 border border-slate-200 dark:border-slate-700"
        >
          {TABS.map(({ href, label, note, Icon }) => {
            const active = pathname === href;
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={`inline-flex items-center gap-2 rounded-xl px-2.5 sm:px-3.5 md:px-5 py-2 text-sm font-semibold whitespace-nowrap transition-all duration-300 ease-in-out ${
                  active
                    ? "bg-white dark:bg-slate-950 text-[#0057BC] dark:text-[#00A3DE] shadow-md ring-1 ring-[#0057BC]/15 dark:ring-[#00A3DE]/30"
                    : "text-slate-600 dark:text-slate-300 hover:text-[#2D2A28] dark:hover:text-white hover:bg-white/60 dark:hover:bg-slate-700/60"
                }`}
              >
                <Icon className="hidden sm:block w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="text-center leading-tight">
                  {label}
                  {note && <span className="block text-xs font-medium">{note}</span>}
                </span>
              </Link>
            );
          })}
        </nav>
      )}
    </div>
  );
}
