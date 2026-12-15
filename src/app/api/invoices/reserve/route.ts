/**
 * Reserve an invoice number for a document made outside the app.
 *
 * POST: take the next number in the date's fiscal year and save a "Reserved" record for it
 */

import { NextRequest, NextResponse } from "next/server";
import { requireIssuer } from "@/lib/auth/require-issuer";
import { fiscalYearOf, parseDateInput } from "@/lib/invoice/dates";
import { formatInvoiceNumber } from "@/lib/invoice/invoice-number";
import { INVOICE_ENTITY_SET, INVOICE_FIELDS, SOURCE_VALUES, STATUS_VALUES, TITLE_VALUES } from "@/lib/invoice/invoice-record";
import { SequenceError, takeNumbers } from "@/lib/invoice/sequence";
import { createDataverseRecord, queryDataverseAll } from "@/lib/providers/dataverse/client";
import { handleApiError } from "@/lib/utils/api-helpers";

export async function POST(request: NextRequest) {
  try {
    const issuer = await requireIssuer();
    if ("refused" in issuer) return issuer.refused;
    const { token } = issuer;

    const body = (await request.json().catch(() => null)) as { invoiceDate?: unknown } | null;
    const invoiceDate = typeof body?.invoiceDate === "string" ? body.invoiceDate : "";
    const date = parseDateInput(invoiceDate);
    if (!date) return NextResponse.json({ error: "The invoice date is not valid." }, { status: 400 });

    // Asked before any number is taken: without the column every save fails and the numbers are lost.
    try {
      await queryDataverseAll(token, INVOICE_ENTITY_SET, { select: [INVOICE_FIELDS.source], top: 1 });
    } catch (error) {
      console.error("[Reserve API] The source column could not be read:", error);
      return NextResponse.json({ error: "Run Admin > Setup > Invoice tables (Top up) first." }, { status: 409 });
    }

    const fiscalYear = fiscalYearOf(date);
    let sequence: number;
    try {
      sequence = await takeNumbers(token, fiscalYear, 1);
    } catch (error) {
      if (error instanceof SequenceError) return NextResponse.json({ error: error.message }, { status: 409 });
      throw error;
    }

    const number = formatInvoiceNumber(fiscalYear, sequence);
    await createDataverseRecord(token, INVOICE_ENTITY_SET, {
      [INVOICE_FIELDS.number]: number,
      [INVOICE_FIELDS.fiscalYear]: fiscalYear,
      [INVOICE_FIELDS.sequence]: sequence,
      [INVOICE_FIELDS.title]: TITLE_VALUES.INVOICE,
      [INVOICE_FIELDS.status]: STATUS_VALUES.draft,
      [INVOICE_FIELDS.source]: SOURCE_VALUES.uploaded,
      [INVOICE_FIELDS.invoiceDate]: invoiceDate,
      [INVOICE_FIELDS.currency]: "JPY",
      [INVOICE_FIELDS.total]: 0,
    });
    return NextResponse.json({ number }, { status: 201 });
  } catch (error) {
    return handleApiError(error, "Reserve API");
  }
}
