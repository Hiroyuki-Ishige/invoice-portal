/**
 * Sending the app's mail through Graph, as the signed-in user: the invitation, the registration
 * request and the invoice notice.
 *
 * Browser-side on purpose: `/me/sendMail` needs the user's own delegated token, so the mail comes
 * from the person who acted, not from a service account nobody recognises.
 *
 * **Never throws.** Every failure is returned as a value for the caller to show: a mail that did not
 * go must not make the work before it (a registration, an issued invoice) look failed.
 */

import {
  type GraphFileAttachment,
} from "./attachments";
import { isNotifiableAddress } from "./route-notification";
import { buildInviteMessage, type InviteMessageInput } from "./invite-mail";
import {
  buildRegistrationRequest,
  type RegistrationRequestInput,
} from "./registration-request";
import { buildInvoiceNotice, type InvoiceNoticeInput } from "./invoice-notice";

const GRAPH_SEND_MAIL = "https://graph.microsoft.com/v1.0/me/sendMail";

export interface SendOutcome {
  sent: number;
  /**
   * What went wrong, if anything did. Shown as a notice, never as an error.
   *
   * **Can be set alongside a non-zero `sent`**: a message can go to four people
   * and be refused for a fifth. Read `sent` to decide whether anything happened
   * and `problem` to decide whether to say something about it - testing only
   * `problem` reports a partial send as a total failure.
   */
  problem?: string;
  /** Set when Graph refused for sending too fast (429): how long to wait before trying again. */
  retryAfterSeconds?: number;
}

/** Waited when a 429 names no time, or the browser is not allowed to read it. */
const DEFAULT_RETRY_SECONDS = 30;
const MAX_RETRY_SECONDS = 120;

/** `Retry-After` as seconds to wait, kept within 1 and the maximum. */
function retrySeconds(header: string | null): number {
  const seconds = Math.ceil(Number(header));
  return seconds > 0 ? Math.min(seconds, MAX_RETRY_SECONDS) : DEFAULT_RETRY_SECONDS;
}

/**
 * Common Graph refusals, said in terms of what to do about them.
 *
 * A raw "403 ErrorAccessDenied" sends an operator to the wrong place: the usual
 * cause is that `Mail.Send` has never been consented for this app, which is an
 * Azure AD change, not a mailbox problem.
 */
function explain(status: number, attachmentCount = 0): string {
  // A message too big for one request comes back as 413, and sometimes as a
  // bare 400 - which reads as "the app is broken" unless the attachments are
  // named as the likely cause.
  if ((status === 413 || status === 400) && attachmentCount > 0)
    return "The message was refused - the attachments are probably too large. Remove one and try again.";
  if (status === 413) return "The message was refused as too large.";
  if (status === 403)
    return "Sending mail was refused. Mail.Send may not be consented for this app in Azure AD.";
  if (status === 401) return "The sign-in has expired - sign in again to send notifications.";
  if (status === 404)
    return "This account has no mailbox of its own, so it cannot send the notification.";
  if (status === 429) return "Microsoft 365 is limiting how fast mail is sent. Try again in a minute.";
  return `Graph refused the message (${status}).`;
}

/**
 * What every subject line this app sends starts with, so an inbox rule can gather its mail without
 * reading the body.
 */
export const APP_SUBJECT_PREFIX = "[Invoice Portal]";

/** Put the marker at the head of a subject, once: a subject that already starts with it is kept. */
function withSubjectPrefix(subject: string): string {
  const trimmed = subject.trim();
  if (trimmed.toLowerCase().startsWith(APP_SUBJECT_PREFIX.toLowerCase())) return trimmed;
  return `${APP_SUBJECT_PREFIX} ${trimmed}`.trim();
}

/** A message ready for Graph: the two lines of it, and who gets it. */
export interface GraphMessage {
  subject: string;
  html: string;
  to: Array<{ name: string; email: string }>;
  /**
   * People copied in. Screened by the same tenant rule as `to`, and **never a substitute for it**: a
   * message with nobody in To is refused even when this list is full.
   */
  cc?: Array<{ name: string; email: string }>;
  /** Files sent with the message - invoice PDFs. See `attachments.ts` for the size limit. */
  attachments?: GraphFileAttachment[];
}

/**
 * Put one message on Graph. **The only place this app calls `/me/sendMail`**, so what a refusal
 * means and whether a copy lands in Sent Items are decided once.
 *
 * The domain rule (`isNotifiableAddress()`) is applied here, the last point before the send. It is
 * **not a security control**: this runs in the browser on the user's own token, and they could as
 * well write the mail in Outlook. It keeps a mistyped or stale address from being mailed.
 */
export async function sendGraphMail(
  message: GraphMessage,
  graphToken: string | null
): Promise<SendOutcome> {
  const addressed = message.to.filter((person) => person.email);
  const recipients = addressed.filter((person) => isNotifiableAddress(person.email));
  /* Copies go through the identical filter - one rule, not a second spelling of
     it (rule 20). An outside address is no more mailable for being in Cc. */
  const copiedTo = (message.cc ?? []).filter((person) => person.email);
  const copies = copiedTo.filter((person) => isNotifiableAddress(person.email));
  const refused =
    addressed.length - recipients.length + (copiedTo.length - copies.length);

  if (recipients.length === 0) {
    return {
      sent: 0,
      problem:
        refused > 0
          ? "Those addresses are outside the organisation, so nothing was sent."
          : "There is no email address to send to.",
    };
  }
  if (!graphToken) {
    return { sent: 0, problem: "Could not get permission to send mail - this mail was not sent." };
  }

  const subject = withSubjectPrefix(message.subject);
  const html = message.html;

  try {
    const response = await fetch(GRAPH_SEND_MAIL, {
      method: "POST",
      headers: { Authorization: `Bearer ${graphToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        message: {
          subject,
          body: { contentType: "HTML", content: html },
          toRecipients: recipients.map((person) => ({
            emailAddress: { address: person.email, name: person.name },
          })),
          ...(copies.length
            ? {
                ccRecipients: copies.map((person) => ({
                  emailAddress: { address: person.email, name: person.name },
                })),
              }
            : {}),
          ...(message.attachments?.length ? { attachments: message.attachments } : {}),
        },
        // Kept, so the sender has their own record of what was sent and to whom.
        saveToSentItems: true,
      }),
    });

    if (!response.ok) {
      return {
        sent: 0,
        problem: explain(response.status, message.attachments?.length),
        retryAfterSeconds: response.status === 429 ? retrySeconds(response.headers.get("Retry-After")) : undefined,
      };
    }
    // Sent, but not to everyone asked for. Reported rather than swallowed: the
    // sender is looking at a list of names and has no other way to learn that
    // one of them was dropped.
    /* **`sent` counts To, never Cc**, and the two callers that read it are why.
       Both ask "did this message reach anybody it was addressed to", and a
       message that reached only its copies did not. The Cc addresses that were
       refused are still reported through `problem`, because the sender is
       looking at a list of names and has no other way to learn one was
       dropped. */
    return {
      sent: recipients.length,
      problem:
        refused > 0
          ? `${refused} ${refused === 1 ? "address was" : "addresses were"} outside the organisation and ${refused === 1 ? "was" : "were"} not mailed.`
          : undefined,
    };
  } catch {
    return { sent: 0, problem: "Could not reach Microsoft 365 - this mail was not sent." };
  }
}

/**
 * Tell somebody they now have an account. **The one way an invitation is sent.**
 *
 * User Management asks for this three ways - Register & Send Invitation, Send App
 * Link on a row, and Send App Link for the ticked rows - and none of them chooses
 * the marker or the wording. That is the whole reason this exists rather than each caller
 * assembling a `GraphMessage`: the invitation sent on creation and the one sent
 * a week later from the list are the same message, or the second is a puzzle.
 */
export async function sendInvitation(
  invite: Omit<InviteMessageInput, "origin">,
  graphToken: string | null,
  /** Copied in - the admin pressing the button, so they keep a copy in their own inbox. Empty for a
      bulk send, where Sent Items keeps each one. */
  cc: Array<{ name: string; email: string }> = []
): Promise<SendOutcome> {
  const { subject, html } = buildInviteMessage({ ...invite, origin: window.location.origin });
  return sendGraphMail(
    {
      subject,
      html,
      to: [{ name: invite.displayName || invite.email, email: invite.email }],
      cc,
    },
    graphToken
  );
}

/**
 * Ask the Admins to register (or switch back on) the account that is signed in.
 * **The one way a registration request is sent** - from `AccessDenied`, the
 * screen an account this app will not let in sees instead of the app.
 *
 * Sent from the requester's own mailbox, like everything else here: it needs
 * only their Microsoft 365 sign-in and `Mail.Send`, never Dataverse, which is
 * exactly what an unregistered account may not have. The caller chooses who to
 * ask (the Admin profiles, or the super admins when those could not be read);
 * the wording, marker and link are this file's.
 */
export async function sendRegistrationRequest(
  request: Omit<RegistrationRequestInput, "origin">,
  to: { name: string; email: string }[],
  graphToken: string | null
): Promise<SendOutcome> {
  const { subject, html } = buildRegistrationRequest({ ...request, origin: window.location.origin });
  return sendGraphMail({ subject, html, to }, graphToken);
}

/**
 * Tell a site's accounting that invoices were issued to it. **The one way that mail is sent.**
 *
 * Sent from the signed-in user's own mailbox, like the invitation, after they have seen who it
 * goes to. `to` and `cc` are the customer's addresses (Admin > Mail Notifications), screened by
 * the same tenant rule as every other mail. `pdfs` are the invoices' files, when they go along.
 */
export async function sendInvoiceNotice(
  notice: Omit<InvoiceNoticeInput, "attached">,
  to: string[],
  cc: string[],
  pdfs: GraphFileAttachment[],
  graphToken: string | null
): Promise<SendOutcome> {
  const { subject, html } = buildInvoiceNotice({ ...notice, attached: pdfs.length > 0 });
  const person = (email: string) => ({ name: email, email });
  return sendGraphMail(
    {
      subject,
      html,
      to: to.map(person),
      cc: cc.map(person),
      attachments: pdfs,
    },
    graphToken
  );
}
