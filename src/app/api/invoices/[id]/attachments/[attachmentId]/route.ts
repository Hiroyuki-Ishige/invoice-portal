/**
 * One kept file of an invoice.
 *
 * GET:    the file, for those who may see the invoice
 * DELETE: remove it (Admin and F&A Admin)
 */

import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { invoiceScopeOfCaller, scopeAllows } from "@/lib/auth/invoice-scope";
import { requireIssuer } from "@/lib/auth/require-issuer";
import { areaDeniedResponse, checkArea } from "@/lib/auth/require-signed-in";
import {
  ATTACHMENT_ENTITY_SET,
  ATTACHMENT_FIELDS,
  ATTACHMENT_INVOICE_LOOKUP,
  INVOICE_ENTITY_SET,
  INVOICE_FIELDS,
  mapDataverseToAttachment,
  mapDataverseToInvoice,
} from "@/lib/invoice/invoice-record";
import { attachmentTypeOf } from "@/lib/notify/attachments";
import { deleteDataverseRecord, downloadFileColumn, queryDataverseAll, validateUUID } from "@/lib/providers/dataverse/client";
import { DATAVERSE_COOKIES } from "@/lib/providers/dataverse/middleware";
import { handleApiError } from "@/lib/utils/api-helpers";

type Context = { params: Promise<{ id: string; attachmentId: string }> };
type Row = Record<string, unknown>;

const notFound = () => NextResponse.json({ error: "File not found" }, { status: 404 });

/** The kept file's row, only when it belongs to that invoice (an id from another invoice is "not found"). */
async function ownRow(token: string, invoiceId: string, attachmentId: string): Promise<Row | null> {
  const rows = await queryDataverseAll<Row>(token, ATTACHMENT_ENTITY_SET, {
    filter: `${ATTACHMENT_FIELDS.id} eq ${attachmentId} and _${ATTACHMENT_INVOICE_LOOKUP}_value eq ${invoiceId}`,
  });
  return rows[0] ?? null;
}

async function mayOpen(token: string, invoiceId: string): Promise<boolean> {
  const rows = await queryDataverseAll<Row>(token, INVOICE_ENTITY_SET, { filter: `${INVOICE_FIELDS.id} eq ${invoiceId}` });
  const scope = await invoiceScopeOfCaller();
  return rows.length > 0 && !!scope && scopeAllows(scope, mapDataverseToInvoice(rows[0]).customerCode);
}

export async function GET(_request: NextRequest, { params }: Context) {
  try {
    const check = await checkArea("invoices", "read");
    if (!check.user) return areaDeniedResponse(check);
    const token = (await cookies()).get(DATAVERSE_COOKIES.ACCESS_TOKEN)!.value;
    const { id, attachmentId } = await params;
    if (!validateUUID(id) || !validateUUID(attachmentId)) return NextResponse.json({ error: "Invalid ID" }, { status: 400 });
    if (!(await mayOpen(token, id))) return notFound();
    const row = await ownRow(token, id, attachmentId);
    if (!row) return notFound();

    const bytes = await downloadFileColumn(token, ATTACHMENT_ENTITY_SET, attachmentId, ATTACHMENT_FIELDS.file);
    if (!bytes) return notFound();
    const { name } = mapDataverseToAttachment(row);
    return new NextResponse(bytes, {
      headers: {
        "Content-Type": attachmentTypeOf(name) ?? "application/octet-stream",
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    return handleApiError(error, "Invoice attachment API GET");
  }
}

export async function DELETE(_request: NextRequest, { params }: Context) {
  try {
    const issuer = await requireIssuer();
    if ("refused" in issuer) return issuer.refused;
    const { id, attachmentId } = await params;
    if (!validateUUID(id) || !validateUUID(attachmentId)) return NextResponse.json({ error: "Invalid ID" }, { status: 400 });
    if (!(await ownRow(issuer.token, id, attachmentId))) return notFound();
    await deleteDataverseRecord(issuer.token, ATTACHMENT_ENTITY_SET, attachmentId);
    return NextResponse.json({ success: true });
  } catch (error) {
    return handleApiError(error, "Invoice attachment API DELETE");
  }
}
