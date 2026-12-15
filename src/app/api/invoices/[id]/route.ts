/**
 * Invoice Detail API
 *
 * GET: one saved invoice with its lines - what the PDF is rebuilt from
 * DELETE: remove a reserved number that no PDF was uploaded for (Admin and F&A Admin)
 */

import { isTestNumber } from "@/lib/invoice/uploaded-invoice";
import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { DATAVERSE_COOKIES } from "@/lib/providers/dataverse/middleware";
import { DataverseError, deleteDataverseRecord, queryDataverseAll, validateUUID } from "@/lib/providers/dataverse/client";
import { areaDeniedResponse, checkArea, deniedResponse } from "@/lib/auth/require-signed-in";
import { invoiceScopeOfCaller, scopeAllows } from "@/lib/auth/invoice-scope";
import { requireIssuer } from "@/lib/auth/require-issuer";
import { releaseNumber } from "@/lib/invoice/sequence";
import {
  INVOICE_ENTITY_SET,
  INVOICE_FIELDS,
  LINE_ENTITY_SET,
  LINE_FIELDS,
  LINE_INVOICE_LOOKUP,
  mapDataverseToInvoice,
} from "@/lib/invoice/invoice-record";
import { handleApiError } from "@/lib/utils/api-helpers";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, { params }: Context) {
  try {
    const check = await checkArea("invoices", "read");
    if (!check.user) return areaDeniedResponse(check);
    const token = (await cookies()).get(DATAVERSE_COOKIES.ACCESS_TOKEN)!.value;

    const { id } = await params;
    if (!validateUUID(id)) return NextResponse.json({ error: "Invalid invoice ID" }, { status: 400 });

    const headers = await queryDataverseAll<Record<string, unknown>>(token, INVOICE_ENTITY_SET, {
      filter: `${INVOICE_FIELDS.id} eq ${id}`,
    });
    if (headers.length === 0) return NextResponse.json({ error: "Invoice not found" }, { status: 404 });

    // A User may open only the invoices of the companies registered to them - and is told "not found"
    // for the rest, the same as for an id that does not exist.
    const scope = await invoiceScopeOfCaller();
    if (!scope) return deniedResponse("not_permitted");
    if (!scopeAllows(scope, mapDataverseToInvoice(headers[0]).customerCode)) {
      return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
    }

    const lines = await queryDataverseAll<Record<string, unknown>>(token, LINE_ENTITY_SET, {
      filter: `_${LINE_INVOICE_LOOKUP}_value eq ${id}`,
      orderby: `${LINE_FIELDS.lineNo} asc`,
    });
    return NextResponse.json({
      invoice: mapDataverseToInvoice(headers[0]),
      lines: lines.map((line) => ({
        description: String(line[LINE_FIELDS.description] ?? ""),
        amount: Number(line[LINE_FIELDS.amount] ?? 0),
      })),
    });
  } catch (error) {
    return handleApiError(error, "Invoice API GET");
  }
}

export async function DELETE(_request: NextRequest, { params }: Context) {
  try {
    const issuer = await requireIssuer();
    if ("refused" in issuer) return issuer.refused;
    const { token } = issuer;

    const { id } = await params;
    if (!validateUUID(id)) return NextResponse.json({ error: "Invalid invoice ID" }, { status: 400 });

    const rows = await queryDataverseAll<Record<string, unknown>>(token, INVOICE_ENTITY_SET, {
      filter: `${INVOICE_FIELDS.id} eq ${id}`,
    });
    if (rows.length === 0) return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
    // Only a number nothing was ever registered under. An issued invoice is cancelled, never deleted.
    if (mapDataverseToInvoice(rows[0]).status !== "draft") {
      return NextResponse.json({ error: "Only a reserved number can be deleted." }, { status: 409 });
    }

    try {
      // Conditional on the version read: a PDF being registered under it wins over the delete.
      const etag = rows[0]["@odata.etag"];
      await deleteDataverseRecord(token, INVOICE_ENTITY_SET, id, typeof etag === "string" ? etag : undefined);
    } catch (error) {
      if (error instanceof DataverseError && error.status === 412) {
        return NextResponse.json({ error: "The number was changed by somebody else. Reload and try again." }, { status: 409 });
      }
      throw error;
    }

    // A spare `-TEST` row carries the sequence of a number already used: giving that back would hand the number out twice.
    if (isTestNumber(String(rows[0][INVOICE_FIELDS.number]))) return NextResponse.json({ success: true });

    // The record is gone whatever happens here; a number not given back is only a gap.
    await releaseNumber(token, Number(rows[0][INVOICE_FIELDS.fiscalYear]), Number(rows[0][INVOICE_FIELDS.sequence])).catch(
      (error) => console.error("Invoice API DELETE: the number was not given back", error)
    );
    return NextResponse.json({ success: true });
  } catch (error) {
    return handleApiError(error, "Invoice API DELETE");
  }
}
