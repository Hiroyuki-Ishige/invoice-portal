"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Database, Loader2 } from "lucide-react";
import { Header } from "@/components/ui/Header";
import { GlassCard } from "@/components/ui/GlassCard";
import { AdminScreenGate, useAdminAccess } from "@/components/admin/AdminScreenGate";

/**
 * Setup (prototype): the User Profile table is the only table this app needs
 * to sign anybody in. Invoice tables are added here as they are designed -
 * tables come only from Admin > Setup (CLAUDE.md).
 */
interface TableStatus {
  exists: boolean;
  tableName: string;
  missingColumns?: string[];
  /** What Update would change. Empty means the table is up to date and the button has nothing to do. */
  pending?: string[];
}

/**
 * One table's card: whether it exists, and the button that creates it or tops up its
 * columns. Every table is the same shape, so each is one `<TableCard>` and not a copy.
 */
function TableCard({ title, endpoint }: { title: string; endpoint: string }) {
  const [status, setStatus] = useState<TableStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  /** The check itself failed - the card says so and offers Retry, rather than waiting forever. */
  const [checkFailed, setCheckFailed] = useState(false);

  const check = useCallback(async () => {
    try {
      const response = await fetch(endpoint);
      const data = await response.json();
      if (!response.ok) { setMessage(data.error || "Could not check the table."); setCheckFailed(true); return; }
      setStatus(data);
      setCheckFailed(false);
    } catch {
      setMessage("Network error. Could not check the table.");
      setCheckFailed(true);
    }
  }, [endpoint]);

  useEffect(() => { void check(); }, [check]);

  const create = async () => {
    setBusy(true); setMessage(null);
    try {
      const response = await fetch(endpoint, { method: "POST" });
      const data = await response.json();
      setMessage(response.ok ? data.message || "Done." : data.error || "Failed.");
      await check();
    } catch {
      setMessage("Network error. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const pending = status?.pending ?? status?.missingColumns ?? [];
  /* Greyed out when the table is there and nothing is out of date. A check that could not
     run leaves it pressable (message shown) - never "nothing to do" by default (rule 6). */
  const upToDate = status !== null && status.exists && pending.length === 0;
  return (
    <GlassCard className="p-5">
      <div className="flex items-center gap-3">
        <Database className="w-5 h-5 text-[#0057BC] dark:text-[#00A3DE]" />
        <div className="flex-1">
          <p className="font-semibold text-[#2D2A28] dark:text-white">{title}</p>
          <p className="text-sm text-[#B0B5B5]">
            {status === null
              ? checkFailed ? "Could not check the table" : "Checking..."
              : !status.exists
                ? `${status.tableName} does not exist yet`
                : pending.length > 0
                  ? `${status.tableName} exists - to update: ${pending.join(", ")}`
                  : `${status.tableName} exists - up to date`}
          </p>
        </div>
        <button
          onClick={status === null && checkFailed ? () => { setMessage(null); void check(); } : create}
          disabled={busy || (status === null && !checkFailed) || upToDate}
          title={upToDate ? "Nothing to update" : undefined}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0057BC] text-white disabled:bg-slate-200 disabled:text-slate-400 dark:disabled:bg-slate-700 dark:disabled:text-slate-500 disabled:cursor-not-allowed"
        >
          {busy && <Loader2 className="w-4 h-4 animate-spin" />}
          {status === null && checkFailed ? "Retry" : status?.exists ? "Update" : "Create table"}
        </button>
      </div>
      {message && <p className="mt-3 text-sm text-[#2D2A28] dark:text-white">{message}</p>}
    </GlassCard>
  );
}

/**
 * Where the hand-numbered invoices stopped, per fiscal year. The app numbers from the next one.
 * It only ever goes up: lowering it could hand out a number that was already issued.
 */
function InvoiceNumbersCard() {
  const [rows, setRows] = useState<Array<{ fiscalYear: number; last: number }> | null>(null);
  const [max, setMax] = useState(999);
  const [fiscalYear, setFiscalYear] = useState("");
  const [last, setLast] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/admin/invoice-sequence");
      const data = await response.json();
      if (!response.ok) { setMessage(data.error || "Could not read the invoice numbers."); return; }
      setRows(data.sequences);
      setMax(data.max);
    } catch {
      setMessage("Network error. Could not read the invoice numbers.");
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const save = async () => {
    setBusy(true); setMessage(null);
    try {
      const response = await fetch("/api/admin/invoice-sequence", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fiscalYear: Number(fiscalYear), last: Number(last) }),
      });
      const data = await response.json();
      setMessage(response.ok ? "Saved." : data.error || "Failed.");
      if (response.ok) { setLast(""); await load(); }
    } catch {
      setMessage("Network error. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const valid = Number.isInteger(Number(fiscalYear)) && Number(fiscalYear) >= 2000 && last !== "" && Number.isInteger(Number(last)) && Number(last) >= 0 && Number(last) <= max;
  const field = "rounded-md border border-slate-900 dark:border-slate-300 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-2.5 py-1.5 text-sm w-full";
  return (
    <GlassCard className="p-5 space-y-3">
      <div className="flex items-center gap-3">
        <Database className="w-5 h-5 text-[#0057BC] dark:text-[#00A3DE]" />
        <div className="flex-1">
          <p className="font-semibold text-[#2D2A28] dark:text-white">Invoice numbers</p>
          <p className="text-sm text-[#B0B5B5]">
            The last number used in each fiscal year (starts 1 April). New invoices continue from the next one, up to {max}.
          </p>
        </div>
      </div>
      <ul className="text-sm text-[#2D2A28] dark:text-white space-y-1">
        {rows === null ? <li className="text-[#B0B5B5]">Checking...</li> : rows.length === 0 ? (
          <li className="text-[#B0B5B5]">No year has been started. Set the number the hand-numbered invoices reached (0 if none).</li>
        ) : rows.map((r) => <li key={r.fiscalYear}>FY{r.fiscalYear}: last used {r.last}</li>)}
      </ul>
      <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-3 items-end">
        <label className="flex flex-col gap-1 text-sm text-slate-600 dark:text-slate-300">
          Fiscal year (e.g. 2026)
          <input type="number" inputMode="numeric" className={field} value={fiscalYear} onChange={(e) => setFiscalYear(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-sm text-slate-600 dark:text-slate-300">
          Last number used (e.g. 182)
          <input type="number" inputMode="numeric" min={0} max={max} className={field} value={last} onChange={(e) => setLast(e.target.value)} />
        </label>
        <button onClick={save} disabled={busy || !valid} className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#0057BC] text-white disabled:opacity-50">
          {busy && <Loader2 className="w-4 h-4 animate-spin" />}
          Save
        </button>
      </div>
      {message && <p className="text-sm text-[#2D2A28] dark:text-white">{message}</p>}
    </GlassCard>
  );
}

export default function AdminSetupPage() {
  const access = useAdminAccess("admin-setup");
  if (access !== "allowed") return <AdminScreenGate state={access} need="admin-setup" />;

  return (
    <div className="min-h-screen flex flex-col bg-white dark:bg-[#2D2A28]">
      <Header />
      <main className="flex-1 py-8 px-4 md:px-6">
        <div className="max-w-3xl mx-auto">
          <Link href="/admin" className="inline-flex items-center gap-2 text-[#B0B5B5] hover:text-[#0057BC] mb-4 text-sm md:text-base">
            <ArrowLeft className="w-4 h-4" /> Admin Tools
          </Link>
          <h1 className="text-2xl md:text-3xl font-bold text-[#2D2A28] dark:text-white mb-4">Setup</h1>
          <div className="space-y-4">
            <TableCard title="User table (Invoice Portal users)" endpoint="/api/admin/setup/userprofile-table" />
            <TableCard title="Invoice Customer table" endpoint="/api/admin/setup/customer-table" />
            <TableCard title="Invoice tables (Invoice, Invoice Line, Invoice Sequence, Invoice Attachment)" endpoint="/api/admin/setup/invoice-tables" />
            <InvoiceNumbersCard />
          </div>
        </div>
      </main>
    </div>
  );
}
