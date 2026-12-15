# Dataverse

**Applies to:** `src/lib/providers/**`, `src/app/api/**`, `src/lib/invoice/*-record.ts`.

## Tables

| Table | Holds |
|-------|-------|
| `hi_invoice` / `hi_invoiceline` | invoices and their lines |
| `hi_invoicesequence` | the last number used per fiscal year |
| `hi_invoicecustomer` | the customer master |
| `hi_invoiceuserprofile` | the app's users (not CAPEX's `hi_userprofile`) |

Names, choice values and limits live in `lib/invoice/*-record.ts` and `lib/types/user-profile.ts`, never in a
second place. **Creating or changing a table or column needs the owner's confirmation**; they press the button
in Admin > Setup (Create / Top up). Say so whenever merged code adds a column.

## Reading and writing

- Use `client.ts`: `queryDataverseAll` (every page), `createDataverseRecord`, `updateDataverseRecord`,
  `deleteDataverseRecord`. `queryDataverse` / `queryDataverseRaw` **drop `@odata.nextLink`**: not for a list
  that can exceed one page.
- An ID in a path goes through `validateUUID()`; a string in `$filter` through `sanitizeODataString()`.
- A lookup in a filter is `_name_value`.
- Ask for a lookup's name from its annotation (`..._value@OData.Community.Display.V1.FormattedValue`) rather
  than `$expand`.
- **Writes that depend on what was read send `If-Match`** with the row's `@odata.etag`; 412 means somebody else
  got there. A PATCH without it is an upsert. Never retry an unconditional write.

## Numbering

`lib/invoice/sequence.ts` is the only writer of the counter. Gaps are tolerated, duplicates are not. The one way
down is `releaseNumber` (the newest reserved number, deleted before anything was made for it).

## Binding a lookup

`@odata.bind` takes the **navigation property** name, which is not the column name and whose casing cannot be
guessed. Ask `getNavigationPropertyNames()` (`navigation-properties.ts`).

## File columns (`hi_file`, `hi_detailfile`)

Made by Admin > Setup (`FileAttributeMetadata`, `MaxSizeInKB`). Upload is one `PATCH .../<set>(id)/<column>`
with `Content-Type: application/octet-stream` and `x-ms-file-name` (ASCII only); download is
`GET .../<column>/$value` (`uploadFileColumn` / `downloadFileColumn`). Vercel limits a request body to 4.5MB, so a file is at most 4MB and is checked as a PDF (`%PDF-`) before it is stored (`lib/invoice/pdf-upload.ts`).

## Errors: read the body

- A 400 or 403 says what is wrong **only in the response body** (the column, or the privilege such as
  `prvCreate...`). `DataverseError.detail` carries it.
- API routes answer through `handleApiError()`, which names the missing privilege or the over-long column and
  keeps the rest out of production responses.
- A 403 on create may be a privilege on **another** table: `Append` / `Append To`, or Read on Currency for a
  Money column (amounts here are Decimal for that reason).
- Rows built the same way in a loop fail the same way: stop after a few.
