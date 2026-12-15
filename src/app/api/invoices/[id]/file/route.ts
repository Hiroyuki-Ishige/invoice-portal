/**
 * The stored files of an uploaded invoice.
 *
 * GET ?kind=invoice|detail: the PDF, for those who may see the invoice
 * PUT (multipart `file`):    attach the breakdown PDF to an invoice that has none
 */

import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { invoiceScopeOfCaller, scopeAllows } from "@/lib/auth/invoice-scope";
import { requireIssuer } from "@/lib/auth/require-issuer";
import { areaDeniedResponse, checkArea, deniedResponse } from "@/lib/auth/require-signed-in";
import { INVOICE_ENTITY_SET, INVOICE_FIELDS, mapDataverseToInvoice, type SavedInvoice } from "@/lib/invoice/invoice-record";
import { readPdfUpload } from "@/lib/invoice/pdf-upload";
import { MAX_UPLOAD_BYTES } from "@/lib/invoice/uploaded-invoice";
import { DATAVERSE_COOKIES } from "@/lib/providers/dataverse/middleware";
import { downloadFileColumn, queryDataverseAll, uploadFileColumn, validateUUID } from "@/lib/providers/dataverse/client";
import { handleApiError } from "@/lib/utils/api-helpers";

type Context = { params: Promise<{ id: string }> };

async function readInvoice(token: string, id: string): Promise<SavedInvoice | null> {
  const rows = await queryDataverseAll<Record<string, unknown>>(token, INVOICE_ENTITY_SET, {
    filter: `${INVOICE_FIELDS.id} eq ${id}`,
  });
  return rows.length === 0 ? null : mapDataverseToInvoice(rows[0]);
}

const notFound = () => NextResponse.json({ error: "File not found" }, { status: 404 });

export async function GET(request: NextRequest, { params }: Context) {
  try {
    const check = await checkArea("invoices", "read");
    if (!check.user) return areaDeniedResponse(check);
    const token = (await cookies()).get(DATAVERSE_COOKIES.ACCESS_TOKEN)!.value;

    const { id } = await params;
    if (!validateUUID(id)) return NextResponse.json({ error: "Invalid invoice ID" }, { status: 400 });
    const detail = request.nextUrl.searchParams.get("kind") === "detail";

    const invoice = await readInvoice(token, id);
    const scope = await invoiceScopeOfCaller();
    if (!scope) return deniedResponse("not_permitted");
    // Another company's invoice answers the same as one that does not exist.
    if (!invoice || !scopeAllows(scope, invoice.customerCode)) return notFound();

    const bytes = await downloadFileColumn(token, INVOICE_ENTITY_SET, id, detail ? INVOICE_FIELDS.detailFile : INVOICE_FIELDS.file);
    if (!bytes) return notFound();
    const name = `${invoice.number.replace(/[^\w-]/g, "_")}${detail ? "_detail" : ""}.pdf`;
    return new NextResponse(bytes, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${name}"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    return handleApiError(error, "Invoice file API GET");
  }
}

export async function PUT(request: NextRequest, { params }: Context) {
  try {
    const issuer = await requireIssuer();
    if ("refused" in issuer) return issuer.refused;
    const { token } = issuer;

    const { id } = await params;
    if (!validateUUID(id)) return NextResponse.json({ error: "Invalid invoice ID" }, { status: 400 });
    const invoice = await readInvoice(token, id);
    if (!invoice) return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
    if (invoice.source !== "uploaded" || invoice.status !== "issued") {
      return NextResponse.json({ error: "A detail file can be attached only to an issued, uploaded invoice." }, { status: 409 });
    }
    if (invoice.hasDetail) return NextResponse.json({ error: "A detail file is already attached." }, { status: 409 });

    const upload = await readPdfUpload(request, MAX_UPLOAD_BYTES);
    if ("error" in upload) return NextResponse.json({ error: upload.error }, { status: 400 });
    await uploadFileColumn(token, INVOICE_ENTITY_SET, id, INVOICE_FIELDS.detailFile, upload.bytes, `${invoice.number}_detail.pdf`);
    return NextResponse.json({ success: true });
  } catch (error) {
    return handleApiError(error, "Invoice file API PUT");
  }
}
