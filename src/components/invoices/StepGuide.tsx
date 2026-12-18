import { Check } from "lucide-react";

const STEPS = [
  { title: "Upload", note: "Read the Excel file in your browser." },
  {
    title: "Review and issue",
    note: "Saves the invoices and takes their numbers. No mail is sent.",
  },
  {
    title: "Send the notices",
    note: "Optional. A mail goes out only when you press Send.",
  },
] as const;

/**
 * The three steps of making invoices, with the one the person is on. Issuing and sending are two steps on
 * purpose: pressing Issue only saves, and the person is told so before they press it.
 */
export function StepGuide({ current }: { current: 1 | 2 | 3 }) {
  return (
    // From sm up the guide stays under the header while the page scrolls, so the person always sees where they are.
    // (On a phone it is three stacked cards, too tall to pin.) The offset is the header: 4px band + h-14 / md:h-16.
    <div className="sm:sticky sm:top-[3.75rem] md:top-[4.25rem] z-30 -mx-3 md:-mx-6 px-3 md:px-6 py-2 sm:bg-white/90 sm:dark:bg-[#2D2A28]/90 sm:backdrop-blur-md">
      <ol
        aria-label="Steps"
        className="grid grid-cols-1 sm:grid-cols-3 gap-10 sm:gap-12"
      >
        {STEPS.map((step, index) => {
          const n = index + 1;
          const done = n < current;
          const on = n === current;
          const arrowTone = done
            ? "text-[#0057BC] dark:text-[#00A3DE]"
            : "text-slate-300 dark:text-slate-600";
          return (
            <li
              key={step.title}
              aria-current={on ? "step" : undefined}
              className={`relative flex items-start gap-3 rounded-xl border p-3 transition-all duration-300 ease-in-out ${
                on
                  ? "border-[#0057BC]/40 bg-[#0057BC]/5 dark:border-[#00A3DE]/50 dark:bg-[#00A3DE]/10"
                  : "border-slate-200 dark:border-slate-700 bg-transparent"
              }`}
            >
              {/* The arrow to the next step: down on a phone, across from sm up. It is blue once this step is done. */}
              {n < STEPS.length && (
                <>
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 32"
                    fill="none"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className={`absolute left-[0.9rem] top-full h-8 w-6 sm:hidden stroke-current transition-colors duration-300 ease-in-out ${arrowTone}`}
                  >
                    <path d="M12 3 V27 M5 20 L12 27 L19 20" />
                  </svg>
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 48 24"
                    fill="none"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className={`absolute left-full top-1/2 hidden h-6 w-12 -translate-y-1/2 sm:block stroke-current transition-colors duration-300 ease-in-out ${arrowTone}`}
                  >
                    <path d="M5 12 H43 M35 5 L43 12 L35 19" />
                  </svg>
                </>
              )}
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold tabular-nums transition-all duration-300 ease-in-out ${
                  done
                    ? "bg-[#0057BC] text-white dark:bg-[#00A3DE] dark:text-slate-950"
                    : on
                      ? "border-2 border-[#0057BC] text-[#0057BC] dark:border-[#00A3DE] dark:text-[#00A3DE]"
                      : "border border-slate-300 dark:border-slate-600 text-slate-400"
                }`}
              >
                {done ? <Check className="h-4 w-4" aria-hidden="true" /> : n}
              </span>
              <span className="min-w-0">
                <span
                  className={`block text-sm font-semibold ${on || done ? "text-[#2D2A28] dark:text-white" : "text-slate-500 dark:text-slate-400"}`}
                >
                  {step.title}
                </span>
                <span className="block text-xs text-slate-500 dark:text-slate-400">
                  {step.note}
                </span>
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
