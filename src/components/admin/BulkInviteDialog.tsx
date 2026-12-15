"use client";

/**
 * Send the app link to several users: who it goes to, then one mail each, then what happened.
 * **Nothing is sent until Send is pressed.** One at a time, because each mail names its reader and
 * their role, and the sends share one Graph token. Stop leaves the rest unsent; a mail refused for
 * sending too fast (429) is waited out and tried once more, and the next one waits too if that was
 * refused as well. Render it only while it should be up.
 */

import { useEffect, useRef, useState } from "react";
import { Send, X } from "lucide-react";
import { BusyRing } from "@/components/ui/Loading";
import { PRIMARY_ACTION_FILL } from "@/components/ui/Button";
import type { UserProfile } from "@/lib/types/user-profile";

/** Failures in a row after which the rest is not tried. Meant for a shared cause (permission,
    network); it does not tell that apart from three bad addresses, and those stay ticked. */
const STOP_AFTER_FAILURES = 3;

interface Failure {
  user: UserProfile;
  message: string;
}

export function BulkInviteDialog({
  recipients,
  send,
  onClose,
}: {
  recipients: UserProfile[];
  /** Mail one person. Never throws. */
  send: (user: UserProfile) => Promise<{ ok: boolean; message: string; retryAfterSeconds?: number }>;
  /** `unsent` is who did not get the mail - everybody, when nothing was tried. */
  onClose: (unsent: UserProfile[]) => void;
}) {
  const [phase, setPhase] = useState<"confirm" | "sending" | "done">("confirm");
  const [sentCount, setSentCount] = useState(0);
  const [failures, setFailures] = useState<Failure[]>([]);
  /* Both stop further mails: leaving the screen ends the loop, Stop records the rest as not sent. */
  const abandoned = useRef(false);
  const stopped = useRef(false);
  const [stopping, setStopping] = useState(false);
  /** Seconds Graph asked us to wait, while waiting. */
  const [waiting, setWaiting] = useState(0);

  useEffect(() => {
    abandoned.current = false;
    return () => {
      abandoned.current = true;
    };
  }, []);

  const unsent = phase === "done" ? failures.map((failure) => failure.user) : recipients;
  const close = () => {
    if (phase !== "sending") onClose(unsent);
  };

  useEffect(() => {
    if (phase !== "sending") return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [phase]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  /** One second at a time, so Stop and leaving the screen cut the wait short. Counted against the
      clock, because a hidden tab's timers are slowed. */
  const pause = async (seconds: number) => {
    const until = Date.now() + seconds * 1000;
    while (Date.now() < until && !stopped.current && !abandoned.current) {
      setWaiting(Math.ceil((until - Date.now()) / 1000));
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    setWaiting(0);
  };

  const start = async () => {
    setPhase("sending");
    let inARow = 0;
    let reason = "";
    for (const user of recipients) {
      if (abandoned.current) return;
      if (stopped.current || inARow >= STOP_AFTER_FAILURES) {
        const message = stopped.current ? "Not sent - stopped." : `Not tried. ${reason}`;
        setFailures((list) => [...list, { user, message }]);
        continue;
      }
      let result = await send(user);
      if (!result.ok && result.retryAfterSeconds) {
        await pause(result.retryAfterSeconds);
        if (abandoned.current) return;
        if (!stopped.current) result = await send(user);
      }
      if (result.ok) {
        inARow = 0;
        setSentCount((count) => count + 1);
      } else {
        inARow += 1;
        reason = result.message;
        setFailures((list) => [...list, { user, message: result.message }]);
      }
      /* Still limited after the retry: hold the next mail back too, if there is one to send. */
      const more = user !== recipients[recipients.length - 1] && inARow < STOP_AFTER_FAILURES;
      if (!result.ok && result.retryAfterSeconds && more) await pause(result.retryAfterSeconds);
    }
    setPhase("done");
  };

  const count = recipients.length;
  const people = count === 1 ? "person" : "people";
  const title =
    phase === "confirm"
      ? `Send the app link to ${count} ${people}?`
      : phase === "sending"
        ? waiting > 0
          ? `Waiting ${waiting}s (sending limit)...`
          : `Sending ${Math.min(sentCount + failures.length + 1, count)} of ${count}...`
        : `Sent to ${sentCount} of ${count} ${people}`;
  const rows =
    phase === "done" && failures.length > 0
      ? failures.map(({ user, message }) => ({ user, detail: message }))
      : recipients.map((user) => ({ user, detail: "" }));

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 backdrop-blur-sm p-3 animate-[fadeIn_0.3s_ease-in-out]"
      onClick={close}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white dark:bg-slate-800 shadow-2xl animate-[popIn_0.3s_ease-in-out]"
      >
        <div className="flex items-start gap-3 px-5 py-4">
          <div className="min-w-0 flex-1">
            <h3 role="status" className="text-lg font-semibold text-[#2D2A28] dark:text-white">{title}</h3>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              {phase === "done"
                ? failures.length > 0
                  ? "These did not get the mail. They stay selected, so you can try again."
                  : "Everybody selected got the mail. Copies are in your Sent Items."
                : "Each person gets their own invitation mail from your mailbox. You are not copied; the copies are in your Sent Items."}
            </p>
          </div>
          {phase !== "sending" && (
            <button
              type="button"
              onClick={close}
              aria-label="Close"
              className="shrink-0 rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-700"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        <ul className="min-h-0 flex-1 overflow-y-auto border-y border-slate-100 dark:border-slate-700 px-5 py-2">
          {rows.map(({ user, detail }) => (
            <li key={user.id} className="py-1.5 text-sm">
              <span className="block truncate text-[#2D2A28] dark:text-white">{user.displayName || user.email}</span>
              <span className="block break-all text-slate-500 dark:text-slate-400">{user.email}</span>
              {detail && <span className="block text-red-600 dark:text-red-400">{detail}</span>}
            </li>
          ))}
        </ul>

        <div className="flex justify-end gap-3 bg-slate-50 dark:bg-slate-900/40 px-5 py-3">
          {phase === "done" ? (
            <button
              type="button"
              onClick={close}
              autoFocus
              className={`rounded-full px-5 py-2 text-sm font-semibold ${PRIMARY_ACTION_FILL} transition-colors duration-300 ease-in-out`}
            >
              OK
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={
                  phase === "sending"
                    ? () => {
                        stopped.current = true;
                        setStopping(true);
                      }
                    : close
                }
                disabled={stopping}
                className="rounded-full border border-slate-300 dark:border-slate-600 px-5 py-2 text-sm font-semibold text-[#2D2A28] dark:text-white hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 transition-colors duration-300 ease-in-out"
              >
                {phase !== "sending" ? "Cancel" : stopping ? "Stopping..." : "Stop"}
              </button>
              <button
                type="button"
                onClick={start}
                disabled={phase === "sending"}
                className={`inline-flex items-center gap-2 rounded-full px-5 py-2 text-sm font-semibold ${PRIMARY_ACTION_FILL} disabled:opacity-60 transition-colors duration-300 ease-in-out`}
              >
                {phase === "sending" ? <BusyRing size={16} /> : <Send className="w-4 h-4" aria-hidden="true" />}
                {phase === "sending" ? "Sending..." : `Send ${count} ${count === 1 ? "mail" : "mails"}`}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
