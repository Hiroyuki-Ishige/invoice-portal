/**
 * The extra files kept with an issued invoice (a purchase order, a spreadsheet), so they can go with its
 * notice mail whenever it is sent.
 *
 * GET:  the list (name and size), for those who may see the invoice
 * POST: (multipart `file`) keep one more file - one per request, at most 4 MB (the hosting's body limit).
 *       Admin and F&A Admin; only an issued invoice.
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
  ATTACHMENT_LOGICAL_NAME,
  ATTACHMENT_NAME_LIMIT,
  INVOICE_ENTITY_SET,
  INVOICE_FIELDS,
  mapDataverseToAttachment,
  mapDataverseToInvoice,
} from "@/lib/invoice/invoice-record";
import { MAX_UPLOAD_BYTES } from "@/lib/invoice/uploaded-invoice";
import { attachmentTypeOf } from "@/lib/notify/attachments";
import {
  createDataverseRecord,
  deleteDataverseRecord,
  queryDataverseAll,
  uploadFileColumn,
  validateUUID,
} from "@/lib/providers/dataverse/client";
import { getNavigationPropertyNames } from "@/lib/providers/dataverse/navigation-properties";
import { DATAVERSE_COOKIES } from "@/lib/providers/dataverse/middleware";
import { handleApiError } from "@/lib/utils/api-helpers";

type Context = { params: Promise<{ id: string }> };
type Row = Record<string, unknown>;

/** The invoice, if it exists and the caller may see its company. */
async function visibleInvoice(token: string, id: string) {
  const rows = await queryDataverseAll<Row>(token, INVOICE_ENTITY_SET, { filter: `${INVOICE_FIELDS.id} eq ${id}` });
  if (rows.length === 0) return null;
  const invoice = mapDataverseToInvoice(rows[0]);
  const scope = await invoiceScopeOfCaller();
  return scope && scopeAllows(scope, invoice.customerCode) ? invoice : null;
}

export async function GET(_request: NextRequest, { params }: Context) {
  try {
    const check = await checkArea("invoices", "read");
    if (!check.user) return areaDeniedResponse(check);
    const token = (await cookies()).get(DATAVERSE_COOKIES.ACCESS_TOKEN)!.value;
    const { id } = await params;
    if (!validateUUID(id)) return NextResponse.json({ error: "Invalid invoice ID" }, { status: 400 });
    if (!(await visibleInvoice(token, id))) return NextResponse.json({ error: "Invoice not found" }, { status: 404 });

    const rows = await queryDataverseAll<Row>(token, ATTACHMENT_ENTITY_SET, {
      select: [ATTACHMENT_FIELDS.id, ATTACHMENT_FIELDS.name, ATTACHMENT_FIELDS.size],
      filter: `_${ATTACHMENT_INVOICE_LOOKUP}_value eq ${id}`,
      orderby: "createdon asc",
    });
    return NextResponse.json({ attachments: rows.map(mapDataverseToAttachment) });
  } catch (error) {
    return handleApiError(error, "Invoice attachments API GET");
  }
}

export async function POST(request: NextRequest, { params }: Context) {
  let createdId = "";
  let token = "";
  try {
    const issuer = await requireIssuer();
    if ("refused" in issuer) return issuer.refused;
    token = issuer.token;
    const { id } = await params;
    if (!validateUUID(id)) return NextResponse.json({ error: "Invalid invoice ID" }, { status: 400 });
    const invoice = await visibleInvoice(token, id);
    if (!invoice) return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
    if (invoice.status !== "issued") return NextResponse.json({ error: "Files can be kept only with an issued invoice." }, { status: 409 });

    const form = await request.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) return NextResponse.json({ error: "No file was received." }, { status: 400 });
    const name = file.name.trim();
    if (!name || name.length > ATTACHMENT_NAME_LIMIT) return NextResponse.json({ error: "The file name is not valid." }, { status: 400 });
    // The extension decides what it is (the same list the mail uses).
    if (!attachmentTypeOf(name)) {
      return NextResponse.json({ error: `${name} is not a picture, PDF, Excel, Word or text file.` }, { status: 400 });
    }
    if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json({ error: `${name} must be between 1 byte and ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.` }, { status: 400 });
    }

    const nav = (await getNavigationPropertyNames(token, ATTACHMENT_LOGICAL_NAME)).get(ATTACHMENT_INVOICE_LOOKUP);
    if (!nav) return NextResponse.json({ error: "The attachment table is not set up. Run Admin > Setup first." }, { status: 409 });

    const row = await createDataverseRecord<Row>(token, ATTACHMENT_ENTITY_SET, {
      [ATTACHMENT_FIELDS.name]: name,
      [ATTACHMENT_FIELDS.size]: file.size,
      [`${nav}@odata.bind`]: `/${INVOICE_ENTITY_SET}(${id})`,
    });
    createdId = String(row[ATTACHMENT_FIELDS.id]);
    // The header carries the name as ASCII only; the real name is the record's.
    const extension = name.split(".").pop()!.toLowerCase().replace(/[^a-z0-9]/g, "");
    await uploadFileColumn(token, ATTACHMENT_ENTITY_SET, createdId, ATTACHMENT_FIELDS.file, await file.arrayBuffer(), `attachment.${extension}`);
    return NextResponse.json({ attachment: mapDataverseToAttachment(row) }, { status: 201 });
  } catch (error) {
    // A row without its file is not an attachment: take it back.
    if (createdId && token) await deleteDataverseRecord(token, ATTACHMENT_ENTITY_SET, createdId).catch(() => undefined);
    return handleApiError(error, "Invoice attachments API POST");
  }
}
