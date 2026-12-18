/**
 * Invoices API
 *
 * GET:  saved invoices, newest first (optional `status`; `open` = issued and reserved)
 * POST: issue invoices from the claim sheet - takes the next numbers, saves header and line
 *       for each, returns what was saved and what failed
 *
 * The saved data is the record; the PDF is rebuilt from it (`docs/invoice-design.md`).
 */

import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { DATAVERSE_COOKIES } from "@/lib/providers/dataverse/middleware";
import {
  createDataverseRecord,
  deleteDataverseRecord,
  queryDataverseAll,
} from "@/lib/providers/dataverse/client";
import { getNavigationPropertyNames } from "@/lib/providers/dataverse/navigation-properties";
import { areaDeniedResponse, checkArea, deniedResponse } from "@/lib/auth/require-signed-in";
import { invoiceScopeOfCaller, scopeAllows, scopeFilter } from "@/lib/auth/invoice-scope";
import { requireIssuer } from "@/lib/auth/require-issuer";
import { CUSTOMER_ENTITY_SET, mapDataverseToCustomer } from "@/lib/invoice/customer-record";
import { fiscalYearOf } from "@/lib/invoice/dates";
import { formatInvoiceNumber } from "@/lib/invoice/invoice-number";
import {
  INVOICE_ENTITY_SET,
  INVOICE_FIELDS,
  LINE_ENTITY_SET,
  LINE_FIELDS,
  LINE_INVOICE_LOOKUP,
  LINE_LOGICAL_NAME,
  STATUS_VALUES,
  TITLE_VALUES,
  isCreator,
  mapDataverseToInvoice,
  validateIssueRequest,
  type IssueRequestItem,
  type SavedInvoice,
} from "@/lib/invoice/invoice-record";
import { SequenceError, takeNumbers } from "@/lib/invoice/sequence";
import { handleApiError } from "@/lib/utils/api-helpers";

/**
 * Why one document could not be saved, when Dataverse's answer says something the person can act on.
 * Each of these is fixed by Admin > Setup > Invoice tables (Top up), not by trying again:
 * - the statement longer than the column (HOMT's R&D page, 2026-11-30 and 12-01: the column had been made
 *   with a limit of 4,000 characters, and that page is about 6,000) - it used to be reported as "no column";
 * - no column for the statement at all;
 * - no CREDIT NOTE option on the title yet (added 2026-12-02).
 */
function saveFailureReason(error: unknown, item: IssueRequestItem): string {
  const detail = String((error as { detail?: unknown })?.detail ?? error);
  const topUp = "Run Admin > Setup > Invoice tables (Top up), then issue this one again.";
  if (item.statement && detail.includes(INVOICE_FIELDS.statement)) {
    return /maximum allowed length/i.test(detail)
      ? `The statement page is longer than the invoice table allows. ${topUp}`
      : `The invoice table has no column for the statement page yet. ${topUp}`;
  }
  if (item.title === "CREDIT NOTE" && detail.includes(INVOICE_FIELDS.title)) {
    return `The invoice table does not have the CREDIT NOTE title yet. ${topUp}`;
  }
  return "It could not be saved.";
}

/** A list shows the newest this many and says so when there are more (rule 44). */
const LIST_LIMIT = 500;

export async function GET(request: NextRequest) {
  try {
    const check = await checkArea("invoices", "read");
    if (!check.user) return areaDeniedResponse(check);
    const token = (await cookies()).get(DATAVERSE_COOKIES.ACCESS_TOKEN)!.value;

    const status = request.nextUrl.searchParams.get("status");
    const statusValue = status && status in STATUS_VALUES ? STATUS_VALUES[status as keyof typeof STATUS_VALUES] : null;

    // A User sees only the companies registered to them; Admin and F&A Admin see all (`invoice-scope.ts`).
    const scope = await invoiceScopeOfCaller();
    if (!scope) return deniedResponse("not_permitted");
    if (!scope.all && scope.codes.length === 0) return NextResponse.json({ invoices: [], truncated: false, limit: LIST_LIMIT });
    const conditions = [
      status === "open"
        ? `(${INVOICE_FIELDS.status} eq ${STATUS_VALUES.issued} or ${INVOICE_FIELDS.status} eq ${STATUS_VALUES.draft})`
        : statusValue === null
          ? null
          : `${INVOICE_FIELDS.status} eq ${statusValue}`,
      scopeFilter(scope, INVOICE_FIELDS.customerCode),
    ].filter((c): c is string => c !== null);

    // One more than shown, to know whether the list was cut off.
    const records = await queryDataverseAll<Record<string, unknown>>(token, INVOICE_ENTITY_SET, {
      filter: conditions.length > 0 ? conditions.join(" and ") : undefined,
      orderby: `${INVOICE_FIELDS.fiscalYear} desc,${INVOICE_FIELDS.sequence} desc`,
      top: LIST_LIMIT + 1,
    });
    const me = check.user.userId;
    const invoices = records
      .slice(0, LIST_LIMIT)
      .map(mapDataverseToInvoice)
      .filter((i) => scopeAllows(scope, i.customerCode))
      .map(({ createdById, ...rest }) => ({ ...rest, mine: isCreator(createdById, me) })); // the id itself stays on the server

    // The description is on the line, one per invoice: read them in one go rather than one request per row.
    // Only lines made since the oldest listed invoice (a line is made with, or after, its header), so the
    // read grows with the list and not with the whole table. The description is a convenience: if the
    // lines cannot be read, the list still comes back, with it empty.
    const shown = records.slice(0, LIST_LIMIT);
    const oldest = shown.map((r) => r.createdon).filter((v): v is string => typeof v === "string").sort()[0];
    if (invoices.length > 0 && oldest) {
      try {
        const lines = await queryDataverseAll<Record<string, unknown>>(token, LINE_ENTITY_SET, {
          select: [LINE_FIELDS.description, `_${LINE_INVOICE_LOOKUP}_value`],
          filter: `createdon ge ${oldest}`,
        });
        const byInvoice = new Map<string, string>();
        for (const line of lines) {
          const owner = line[`_${LINE_INVOICE_LOOKUP}_value`];
          if (typeof owner === "string" && !byInvoice.has(owner)) byInvoice.set(owner, String(line[LINE_FIELDS.description] ?? ""));
        }
        for (const invoice of invoices) invoice.description = byInvoice.get(invoice.id) ?? "";
      } catch {
        // Left empty.
      }
    }
    return NextResponse.json({ invoices, truncated: records.length > LIST_LIMIT, limit: LIST_LIMIT });
  } catch (error) {
    return handleApiError(error, "Invoices API GET");
  }
}

export async function POST(request: NextRequest) {
  try {
    const issuer = await requireIssuer();
    if ("refused" in issuer) return issuer.refused;
    const { token } = issuer;

    const parsed = validateIssueRequest(await request.json().catch(() => null));
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const req = parsed.value;

    const customers = new Map(
      (await queryDataverseAll<Record<string, unknown>>(token, CUSTOMER_ENTITY_SET))
        .map(mapDataverseToCustomer)
        .map((customer) => [customer.code.toLowerCase(), customer] as const)
    );
    const unknown = req.items.filter((item) => !customers.has(item.claimTo.toLowerCase()));
    if (unknown.length > 0) {
      return NextResponse.json(
        { error: `No customer is registered with the code ${[...new Set(unknown.map((i) => i.claimTo))].join(", ")}.` },
        { status: 400 }
      );
    }

    const [year, month] = req.invoiceDate.split("-").map(Number);
    const fiscalYear = fiscalYearOf({ year, month });

    let first: number;
    try {
      first = await takeNumbers(token, fiscalYear, req.items.length);
    } catch (error) {
      if (error instanceof SequenceError) {
        return NextResponse.json({ error: error.message, code: `SEQUENCE_${error.code.toUpperCase()}` }, { status: 409 });
      }
      throw error;
    }

    const lineNav = (await getNavigationPropertyNames(token, LINE_LOGICAL_NAME)).get(LINE_INVOICE_LOOKUP);
    if (!lineNav) {
      return NextResponse.json(
        { error: "The invoice tables are incomplete (the line has no link to its invoice). Run Admin > Setup first." },
        { status: 409 }
      );
    }

    const saved: SavedInvoice[] = [];
    /** Which request item each saved invoice came from - a company can appear twice, so the code cannot say. */
    const itemIndexes: number[] = [];
    const failed: Array<{ claimTo: string; index: number; error: string }> = [];

    // One at a time and in order, so the numbers are in the order of the sheet.
    for (const [index, item] of req.items.entries()) {
      const customer = customers.get(item.claimTo.toLowerCase())!;
      const sequence = first + index;
      let headerId: string | null = null;
      try {
        const header = await createDataverseRecord<Record<string, unknown>>(token, INVOICE_ENTITY_SET, {
          [INVOICE_FIELDS.number]: formatInvoiceNumber(fiscalYear, sequence),
          [INVOICE_FIELDS.fiscalYear]: fiscalYear,
          [INVOICE_FIELDS.sequence]: sequence,
          [INVOICE_FIELDS.title]: TITLE_VALUES[item.title],
          [INVOICE_FIELDS.status]: STATUS_VALUES.issued,
          [INVOICE_FIELDS.invoiceDate]: req.invoiceDate,
          [INVOICE_FIELDS.currency]: "JPY",
          [INVOICE_FIELDS.total]: item.amount,
          [INVOICE_FIELDS.monthLabel]: req.monthLabel,
          [INVOICE_FIELDS.customerCode]: customer.code,
          [INVOICE_FIELDS.customerName]: customer.name,
          [INVOICE_FIELDS.customerAddress]: customer.addressLines.join("\n"),
          [INVOICE_FIELDS.customerTradingPartnerId]: customer.tradingPartnerId,
          [INVOICE_FIELDS.paymentTerms]: customer.paymentTerms,
          // Only when there is a page 2: a one-page invoice must still save before the column is topped up.
          ...(item.statement ? { [INVOICE_FIELDS.statement]: JSON.stringify(item.statement) } : {}),
          // Only when something was added: the column exists after a Top up, and an invoice without a note must not need it.
          ...(item.descriptionNote ? { [INVOICE_FIELDS.descriptionNote]: item.descriptionNote } : {}),
        });
        headerId = String(header[INVOICE_FIELDS.id]);

        await createDataverseRecord(token, LINE_ENTITY_SET, {
          [LINE_FIELDS.description]: item.description,
          [LINE_FIELDS.lineNo]: 1,
          [LINE_FIELDS.amount]: item.amount,
          [LINE_FIELDS.sourceRow]: item.claimTo,
          [`${lineNav}@odata.bind`]: `/${INVOICE_ENTITY_SET}(${headerId})`,
        });
        saved.push({ ...mapDataverseToInvoice(header), descriptionNote: item.descriptionNote });
        itemIndexes.push(index);
      } catch (error) {
        console.error(`[Invoices API] Could not save ${item.claimTo}:`, error);
        // A header without its line is not an invoice: take it back if possible.
        if (headerId) await deleteDataverseRecord(token, INVOICE_ENTITY_SET, headerId).catch(() => undefined);
        failed.push({ claimTo: item.claimTo, index, error: saveFailureReason(error, item) });
      }
    }

    return NextResponse.json({ invoices: saved, itemIndexes, failed }, { status: failed.length === 0 ? 201 : 207 });
  } catch (error) {
    return handleApiError(error, "Invoices API POST");
  }
}
