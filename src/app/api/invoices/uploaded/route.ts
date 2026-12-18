/**
 * Register an invoice made outside the app.
 *
 * POST (multipart: `meta` JSON, `file` PDF): fill the reserved record of that number - or make one
 * for a number that was not reserved - store the PDF in it, and mark it issued.
 *
 * The record stays "Reserved" until the PDF is in, so a failure part way is retried by sending the
 * same file again.
 */

import { NextRequest, NextResponse } from "next/server";
import { requireIssuer } from "@/lib/auth/require-issuer";
import { CUSTOMER_ENTITY_SET, mapDataverseToCustomer } from "@/lib/invoice/customer-record";
import { fiscalYearOf } from "@/lib/invoice/dates";
import {
  INVOICE_ENTITY_SET,
  INVOICE_FIELDS,
  LINE_ENTITY_SET,
  LINE_FIELDS,
  LINE_INVOICE_LOOKUP,
  LINE_LOGICAL_NAME,
  SOURCE_VALUES,
  STATUS_VALUES,
  TITLE_VALUES,
  mapDataverseToInvoice,
  statusFromValue,
} from "@/lib/invoice/invoice-record";
import { SequenceError, raiseLastSequence } from "@/lib/invoice/sequence";
import { ALLOW_TEST_DUPLICATES, MAX_UPLOAD_BYTES, splitNumber, testNumber, validateUpload } from "@/lib/invoice/uploaded-invoice";
import {
  createDataverseRecord,
  queryDataverseAll,
  sanitizeODataString,
  updateDataverseRecord,
  uploadFileColumn,
} from "@/lib/providers/dataverse/client";
import { getNavigationPropertyNames } from "@/lib/providers/dataverse/navigation-properties";
import { readPdfUpload } from "@/lib/invoice/pdf-upload";
import { handleApiError } from "@/lib/utils/api-helpers";

type Row = Record<string, unknown>;

const byNumber = async (token: string, number: string): Promise<Row | undefined> =>
  (await queryDataverseAll<Row>(token, INVOICE_ENTITY_SET, { filter: `${INVOICE_FIELDS.number} eq '${sanitizeODataString(number)}'` }))[0];

export async function POST(request: NextRequest) {
  try {
    const issuer = await requireIssuer();
    if ("refused" in issuer) return issuer.refused;
    const { token } = issuer;

    const upload = await readPdfUpload(request, MAX_UPLOAD_BYTES);
    if ("error" in upload) return NextResponse.json({ error: upload.error }, { status: 400 });
    const checked = validateUpload(upload.meta);
    if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 });
    const req = checked.value;
    const parts = splitNumber(req.number)!;

    const customer = (await queryDataverseAll<Row>(token, CUSTOMER_ENTITY_SET))
      .map(mapDataverseToCustomer)
      .find((c) => c.code.toLowerCase() === req.customerCode.toLowerCase());
    if (!customer) return NextResponse.json({ error: `No customer is registered with the code ${req.customerCode}.` }, { status: 400 });

    // Which record takes it: the reserved one, a new one, or (in trial) a spare `-TEST` number.
    let number = req.number;
    let row = await byNumber(token, number);
    for (let attempt = 1; row && statusFromValue(row[INVOICE_FIELDS.status]) !== "draft"; attempt++) {
      if (!ALLOW_TEST_DUPLICATES || attempt > 9) {
        return NextResponse.json({ error: `${req.number} is already used.` }, { status: 409 });
      }
      number = testNumber(req.number, attempt);
      row = await byNumber(token, number);
    }

    const lineNav = (await getNavigationPropertyNames(token, LINE_LOGICAL_NAME)).get(LINE_INVOICE_LOOKUP);
    if (!lineNav) {
      return NextResponse.json({ error: "The invoice tables are incomplete. Run Admin > Setup first." }, { status: 409 });
    }

    if (!row) {
      if (number === req.number) {
        // A mistyped year would start that year's numbering.
        const [year, month] = req.invoiceDate.split("-").map(Number);
        if (parts.fiscalYear !== fiscalYearOf({ year, month })) {
          return NextResponse.json({ error: `${number} is not a number of the invoice date's fiscal year.` }, { status: 400 });
        }
        try {
          // Before the record exists, so the app cannot hand the same number out meanwhile.
          await raiseLastSequence(token, parts.fiscalYear, parts.sequence);
        } catch (error) {
          if (error instanceof SequenceError) return NextResponse.json({ error: error.message }, { status: 409 });
          throw error;
        }
      }
      row = await createDataverseRecord<Row>(token, INVOICE_ENTITY_SET, {
        [INVOICE_FIELDS.number]: number,
        [INVOICE_FIELDS.fiscalYear]: parts.fiscalYear,
        [INVOICE_FIELDS.sequence]: parts.sequence,
        [INVOICE_FIELDS.title]: TITLE_VALUES[req.title],
        [INVOICE_FIELDS.status]: STATUS_VALUES.draft,
        [INVOICE_FIELDS.source]: SOURCE_VALUES.uploaded,
        [INVOICE_FIELDS.invoiceDate]: req.invoiceDate,
        [INVOICE_FIELDS.currency]: "JPY",
        [INVOICE_FIELDS.total]: req.amount,
      });
    }
    const id = String(row[INVOICE_FIELDS.id]);

    await uploadFileColumn(token, INVOICE_ENTITY_SET, id, INVOICE_FIELDS.file, upload.bytes, `${number}.pdf`);

    const line = {
      [LINE_FIELDS.description]: req.description,
      [LINE_FIELDS.lineNo]: 1,
      [LINE_FIELDS.amount]: req.amount,
      [LINE_FIELDS.sourceRow]: customer.code,
    };
    const [existing] = await queryDataverseAll<Row>(token, LINE_ENTITY_SET, { filter: `_${LINE_INVOICE_LOOKUP}_value eq ${id}` });
    if (existing) await updateDataverseRecord(token, LINE_ENTITY_SET, String(existing[LINE_FIELDS.id]), line);
    else await createDataverseRecord(token, LINE_ENTITY_SET, { ...line, [`${lineNav}@odata.bind`]: `/${INVOICE_ENTITY_SET}(${id})` });

    // Read again (the file changed the row's version), and issue only if nobody else has meanwhile.
    const fresh = await byNumber(token, number);
    if (!fresh || statusFromValue(fresh[INVOICE_FIELDS.status]) !== "draft") {
      return NextResponse.json({ error: `${number} was changed by somebody else. Reload and try again.` }, { status: 409 });
    }
    const etag = fresh["@odata.etag"];
    await updateDataverseRecord(
      token,
      INVOICE_ENTITY_SET,
      id,
      {
        [INVOICE_FIELDS.status]: STATUS_VALUES.issued,
        [INVOICE_FIELDS.title]: TITLE_VALUES[req.title],
        [INVOICE_FIELDS.invoiceDate]: req.invoiceDate,
        [INVOICE_FIELDS.total]: req.amount,
        [INVOICE_FIELDS.monthLabel]: req.monthLabel,
        [INVOICE_FIELDS.customerCode]: customer.code,
        [INVOICE_FIELDS.customerName]: customer.name,
        [INVOICE_FIELDS.customerAddress]: customer.addressLines.join("\n"),
        [INVOICE_FIELDS.customerTradingPartnerId]: customer.tradingPartnerId,
        [INVOICE_FIELDS.paymentTerms]: customer.paymentTerms,
        // Only when there is one: the column exists after a Top up, and an invoice without a note must not need it.
        ...(req.descriptionNote ? { [INVOICE_FIELDS.descriptionNote]: req.descriptionNote } : {}),
      },
      typeof etag === "string" ? etag : "*"
    );
    const saved = await byNumber(token, number);
    return NextResponse.json({ invoice: mapDataverseToInvoice(saved ?? fresh) }, { status: 201 });
  } catch (error) {
    return handleApiError(error, "Uploaded invoice API");
  }
}
