"use client";

/**
 * The menu's "Copy Home link": puts the Home screen's address on the clipboard, for pasting into a
 * chat or a mail of your own. The side rail and the header's phone menu both draw it, and each frame
 * passes its own classes.
 */

import { useEffect, useRef, useState } from "react";
import { Check, Link2 } from "lucide-react";

export function CopyHomeLink({
  showLabel,
  className,
}: {
  /** False on a folded rail: the icon alone, and the label becomes the tooltip. */
  showLabel: boolean;
  className: string;
}) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  /* Read when pressed, so it is the deployment in use (production in production). */
  const homeUrl = () => `${window.location.origin}/dashboard`;

  const copy = async () => {
    if (timer.current) clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(homeUrl());
      setState("copied");
      timer.current = setTimeout(() => setState("idle"), 2000);
    } catch {
      // Clipboard access can be refused: keep the address on screen to select by hand.
      setState("failed");
    }
  };

  const label = state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : "Copy Home link";

  return (
    <div>
      <button
        type="button"
        onClick={copy}
        title={showLabel ? undefined : state === "failed" ? `Copy failed: ${homeUrl()}` : label}
        aria-label={showLabel ? undefined : label}
        className={className}
      >
        <span className="shrink-0 text-slate-400 dark:text-slate-500">
          {state === "copied" ? (
            <Check className="w-5 h-5 text-[#0057BC] dark:text-[#00A3DE]" aria-hidden="true" />
          ) : (
            <Link2 className="w-5 h-5" aria-hidden="true" />
          )}
        </span>
        {showLabel && <span role="status" className="truncate">{label}</span>}
      </button>
      {showLabel && state === "failed" && (
        <p role="alert" className="px-2.5 pt-1 text-xs break-all select-all text-red-600 dark:text-red-400">
          {homeUrl()}
        </p>
      )}
    </div>
  );
}
