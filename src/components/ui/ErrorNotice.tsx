"use client";

import { useEffect, useRef } from "react";
import { AlertTriangle } from "lucide-react";

/**
 * An error the reader must not miss: a tinted box with an icon and a heavier line, scrolled into view when it
 * appears (a plain red line under a long card went unseen). Red is allowed here: it is a refusal.
 */
export function ErrorNotice({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [children]);
  return (
    <div
      ref={ref}
      role="alert"
      className={`flex items-start gap-3 rounded-xl border border-red-300 dark:border-red-500/50 bg-red-50 dark:bg-red-500/10 px-4 py-3 animate-[fadeIn_0.3s_ease-in-out] ${className}`}
    >
      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600 dark:text-red-400" aria-hidden="true" />
      <p className="text-sm font-semibold text-red-700 dark:text-red-300">{children}</p>
    </div>
  );
}
