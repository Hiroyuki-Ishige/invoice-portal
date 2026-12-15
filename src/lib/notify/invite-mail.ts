/**
 * The message that tells somebody they now have an account here. It shares `mail-shell` for the
 * letterhead and is sent by `sendInvitation()` in `send-mail.ts`, which adds the subject marker.
 *
 * It goes out from the admin who granted the access, on their own `/me/sendMail`, so it comes from a
 * colleague rather than a no-reply address. That is what makes its link safe to click, and why there
 * is no token or secret in it: **this is a notice, not a credential**. The reader signs in with
 * their own Microsoft 365 account, the profile already exists, and the link is the plain Home URL.
 */

// Relative rather than `@/...`: a mail builder stays runnable from a script (`npm run eval`, a
// throwaway check), where the path alias does not resolve.
import { ROLE_HINTS, ROLE_LABELS, type UserRole } from "../types/user-profile";
import { homeUrl } from "../utils/app-url";
import { escapeHtml, renderMailShell } from "./mail-shell";

export interface InviteMessageInput {
  /** The new user, as the profile records them. Used in the greeting. */
  displayName: string;
  /** The address the profile was created under - the account they sign in as. */
  email: string;
  role: UserRole;
  /** The admin sending it. Empty is tolerated - the sentence just drops the name. */
  invitedBy: string;
  /** `window.location.origin` - the link has to point at the deployment in use. */
  origin: string;
}

export const INVITE_SUBJECT = "You have access to Invoice Portal";

/**
 * The invitation, ready for `sendGraphMail`.
 *
 * Everything interpolated is escaped here: the shell does not sanitise its
 * `bodyHtml`. Nothing in this message is typed by anyone, but a display name
 * arrives from the directory and is free text all the same.
 */
export function buildInviteMessage(input: InviteMessageInput): { subject: string; html: string } {
  const firstName = (input.displayName || input.email.split("@")[0]).trim();
  const greeting = `Hello ${escapeHtml(firstName)},`;
  const opener = input.invitedBy
    ? `${escapeHtml(input.invitedBy)} has given you access to <strong>Invoice Portal</strong>, ` +
      "the portal for creating, issuing and managing invoices."
    : "You have been given access to <strong>Invoice Portal</strong>, " +
      "the portal for creating, issuing and managing invoices.";

  // The scheme is checked, not assumed, and only then escaped. `escapeHtml`
  // stops a string breaking out of the attribute; it does **not** stop the URL
  // itself meaning something else, and `javascript:` in an `href` is exactly
  // that (`mail-shell.ts` says so where `escapeHtml` is defined). Today the
  // only caller passes `window.location.origin`, which cannot be anything but
  // `scheme://host` - so this is here for the next caller, who will pass a
  // configured value. There is nothing to encode: the path is a literal.
  const origin = /^https?:\/\//i.test(input.origin) ? input.origin : "";
  const link = escapeHtml(homeUrl(origin));
  // The MFA guide is a public page (no sign-in), in both languages - the reader may not be able to
  // sign in until they have read it.
  const guideEn = escapeHtml(`${origin}/guide/mfa`);
  const guideJa = escapeHtml(`${origin}/guide/mfa?lang=ja`);

  return {
    subject: INVITE_SUBJECT,
    html: renderMailShell({
      eyebrow: "Access granted",
      bodyHtml: `
        <p style="margin:0 0 12px">${greeting}</p>
        <p style="margin:0 0 12px">${opener}</p>
        <p style="margin:0">
          Sign in with your usual Microsoft 365 account - there is no separate
          password to set up.
        </p>
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"
               style="margin:18px 0 0">
          <tr>
            <td style="padding:16px 18px;background:#e6eef8;border-left:4px solid #0057BC;
                       border-radius:0 8px 8px 0;font-size:14px;color:#2D2A28">
              <div style="font-size:15px;font-weight:700;color:#0057BC;margin:0 0 6px">
                First time? Set up your second sign-in check (MFA)
              </div>
              <div style="margin:0 0 12px">
                Microsoft asks for a second check with the Microsoft Authenticator app on your
                phone the first time you sign in. It takes about five minutes. Read the guide
                with pictures first:
              </div>
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td style="background:#0057BC;border-radius:6px;padding:9px 18px">
                    <a href="${guideEn}" style="color:#ffffff;font-weight:700;text-decoration:none">English guide</a>
                  </td>
                  <td width="10"></td>
                  <td style="background:#0057BC;border-radius:6px;padding:9px 18px">
                    <a href="${guideJa}" style="color:#ffffff;font-weight:700;text-decoration:none">日本語ガイド</a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>`,
      facts: [
        { label: "Sign in as", value: input.email, strong: true },
        { label: "Role", value: `${ROLE_LABELS[input.role]} - ${ROLE_HINTS[input.role]}` },
      ],
      ctaLabel: "Open Invoice Portal",
      ctaHref: link,
      footnote:
        "Sent by Invoice Portal. Replying to this message will reach the sender, not the app.",
    }),
  };
}
