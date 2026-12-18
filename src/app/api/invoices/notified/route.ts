/**
 * Invoice Notified API
 *
 * POST `{ ids, sent }`: record that the completion notice of these invoices went out (`sent: true`, now) or take
 * the record back (`sent: false`, back to Pending). The mail itself is sent from the person's own mailbox in the
 * browser; this only keeps the fact, so the saved list can say Sent / Pending. Admin and F&A Admin (`requireIssuer`).
 */

import { NextRequest, NextResponse } from "next/server";
import { requireIssuer } from "@/lib/auth/require-issuer";
import { INVOICE_ENTITY_SET, INVOICE_FIELDS, statusFromValue } from "@/lib/invoice/invoice-record";
import { DataverseError, queryDataverseAll, updateDataverseRecord, validateUUID } from "@/lib/providers/dataverse/client";
import { handleApiError } from "@/lib/utils/api-helpers";

/** One company's mail covers a few invoices; a bulk tick a few dozen. */
const MAX_IDS = 100;

export async function POST(request: NextRequest) {
  try {
    const issuer = await requireIssuer();
    if ("refused" in issuer) return issuer.refused;

    const body = (await request.json().catch(() => null)) as { ids?: unknown; sent?: unknown } | null;
    const ids = Array.isArray(body?.ids) ? body.ids : [];
    if (ids.length === 0 || ids.length > MAX_IDS || !ids.every((id) => typeof id === "string" && validateUUID(id))) {
      return NextResponse.json({ error: "Invalid invoice IDs" }, { status: 400 });
    }
    if (typeof body?.sent !== "boolean") return NextResponse.json({ error: "Say whether the notice was sent." }, { status: 400 });

    const value = body.sent ? new Date().toISOString() : null;
    for (const id of ids as string[]) {
      // Only an issued invoice: writing a cancelled one would move its `modifiedon`, which is what the list shows as the cancel time.
      const [row] = await queryDataverseAll<Record<string, unknown>>(issuer.token, INVOICE_ENTITY_SET, {
        filter: `${INVOICE_FIELDS.id} eq ${id}`,
        select: [INVOICE_FIELDS.id, INVOICE_FIELDS.status],
      });
      if (!row || statusFromValue(row[INVOICE_FIELDS.status]) !== "issued") continue;
      const etag = row["@odata.etag"];
      try {
        await updateDataverseRecord(issuer.token, INVOICE_ENTITY_SET, id, { [INVOICE_FIELDS.noticeSentOn]: value }, typeof etag === "string" ? etag : "*");
      } catch (error) {
        // Changed meanwhile (cancelled, say): leave it; the mail itself has gone.
        if (!(error instanceof DataverseError && error.status === 412)) throw error;
      }
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    return handleApiError(error, "Invoice notified API");
  }
}
