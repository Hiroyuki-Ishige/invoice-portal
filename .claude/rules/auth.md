# Authentication and authorisation

**Applies to:** `src/app/auth/**`, `src/app/api/**`, `src/lib/auth/**`, `src/lib/providers/dataverse/msal-*`.

## Sign-in

Azure AD / Entra ID, single tenant, through MSAL.js in the browser. The IDs come from
`NEXT_PUBLIC_AZURE_CLIENT_ID` / `_TENANT_ID` (registration details in `CLAUDE.md`), never from a document.

- The redirect URI is built in `msal-config.ts` from the current origin on localhost and production, and from
  `NEXT_PUBLIC_APP_URL` otherwise (preview hostnames are not registered). `NEXT_PUBLIC_AZURE_REDIRECT_URI` is
  only read on the server.
- MSAL is browser-only: import it dynamically.
- MSAL caches in **`localStorage`**, so the session survives closing the browser. That is why there is an idle
  timeout, and why signing out for idleness must clear MSAL's cache as well as the cookies.
- Graph scopes are asked for separately (`GRAPH_SCOPES`), so a missing `Mail.Send` consent does not break user
  search.

## Session cookies

`/api/auth/dataverse/token` puts the token in HTTP-only cookies (`DATAVERSE_COOKIES`, names `dv_*`), checking
the request's origin on POST and DELETE. A silent refresh (`refresh: true`) never revives a session that has
gone idle. `dv_last_seen` measures the person, not the token (`lib/auth/idle-session.ts`,
`NEXT_PUBLIC_SESSION_IDLE_HOURS`, default 24).

## Who may do what

**A `dv_access_token` cookie proves nothing by itself.** Who the caller is comes from asking Dataverse on the
server, never from a cookie's presence or a value in the request.

- `src/proxy.ts` only refuses unregistered or deactivated accounts on `/api/*`. **Every route checks its own
  permission** (`lib/auth/require-signed-in.ts`: `checkArea`, `checkSuperAdmin`, `checkAdmin`,
  `checkMayCancelInvoices`).
- Routes that make or change an invoice use `requireIssuer()` (edit right **and** sees every company).
- Reading invoices is narrowed by `invoiceScopeOfCaller()`: a User sees only their companies, and is told
  "not found" for the rest.
- Areas are rows of `ACCESS_AREAS` (`lib/auth/permissions.ts`); a new screen needs a row and its gate.
- Hiding a control is not a check.
- A super admin is matched by object ID (`lib/auth/super-admin.ts`), never by an email string alone.

## Mail and HTML

- Every value that goes into a mail body is passed through `escapeHtml()`; mail leaves the company.
- Mail is sent only through `sendGraphMail()` (`lib/notify/send-mail.ts`), and a recipient only if `isNotifiableAddress()` accepts it.
  Nothing is sent automatically: the person sees the recipients and sends from their own mailbox.
- `dangerouslySetInnerHTML` only with sanitised HTML (DOMPurify).
- Do not `console.log` a request body, an Excel's cells or a mail body.

`UPN` (the sign-in name) and `email` can differ; match people the way `lib/auth` already does.
