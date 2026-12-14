"use client";

/**
 * The menu's "Copy Home link": puts the Home screen's address on the clipboard, for pasting into a
 * chat or a mail of your own. The side rail and the header's phone menu both draw it, and each frame
 * passes its own classes.
 */

import { AlertCircle, Check, Link2 } from "lucide-react";
import { useCopyToClipboard } from "@/hooks/useCopyToClipboard";
import { homeUrl } from "@/lib/utils/app-url";

export function CopyHomeLink({
  showLabel,
  className,
}: {
  /** False on a folded rail: the icon alone, and the label becomes the tooltip. */
  showLabel: boolean;
  className: string;
}) {
  const { state, copy } = useCopyToClipboard();
  /* Read when used, so it is the deployment in use (production in production). */
  const url = () => homeUrl(window.location.origin);
  const label = state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : "Copy Home link";

  return (
    <div>
      <button
        type="button"
        onClick={() => copy(url())}
        title={showLabel ? undefined : state === "failed" ? `Copy failed: ${url()}` : label}
        aria-label={showLabel ? undefined : label}
        className={className}
      >
        <span className="shrink-0 text-slate-400 dark:text-slate-500">
          {state === "copied" ? (
            <Check className="w-5 h-5 text-[#0057BC] dark:text-[#00A3DE]" aria-hidden="true" />
          ) : state === "failed" ? (
            <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400" aria-hidden="true" />
          ) : (
            <Link2 className="w-5 h-5" aria-hidden="true" />
          )}
        </span>
        {showLabel && <span role="status" className="truncate">{label}</span>}
      </button>
      {/* A folded rail has no room for the address: there the icon changes and the tooltip says it. */}
      {showLabel && state === "failed" && (
        <p role="alert" className="px-2.5 pt-1 text-xs break-all select-all text-red-600 dark:text-red-400">
          {url()}
        </p>
      )}
    </div>
  );
}
