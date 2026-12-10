"use client";

import { ClaimInvoiceScreen, type ParsedClaimBook } from "@/components/invoices/ClaimInvoiceScreen";
import { PATENT_RD_KINDS, PATENT_SHEET_NAME, RD_SHEET_NAME, parsePatentRdWorkbook } from "@/lib/invoice/patent-sheet";
import { formatAmount } from "@/lib/utils/format";

/** `特許・研究費用計算`: R&D and Patent, each with its New Business part. */
async function parse(file: ArrayBuffer): Promise<ParsedClaimBook> {
  const parsed = await parsePatentRdWorkbook(file);
  const mismatches = parsed.checks.filter((c) => c.sum !== c.sheetTotal);
  return {
    claimMonth: parsed.claimMonth,
    lines: parsed.lines.map((line) => ({ ...line, label: PATENT_RD_KINDS[line.kind].label })),
    warnings: parsed.warnings,
    checkNote:
      parsed.checks.length === 0
        ? "The Excel has no totals to cross-check."
        : mismatches.length === 0
          ? "The patent totals match the Excel."
          : mismatches
              .map(
                (c) =>
                  `${PATENT_RD_KINDS[c.kind].label}: the rows add up to ¥${formatAmount(c.sum, 0)} but the Excel total is ¥${formatAmount(c.sheetTotal, 0)}.`
              )
              .join(" "),
  };
}

export default function Page() {
  return (
    <ClaimInvoiceScreen
      invoiceType="patent-rd"
      heading="Patent & R&D invoices"
      subtitle="Upload the monthly Patent & R&D Excel file to create invoices (PDF)."
      uploadHelp={`Choose the .xlsm / .xlsx of 特許・研究費用計算. The sheets that are read are ${RD_SHEET_NAME} and ${PATENT_SHEET_NAME}.`}
      inputId="patent-rd-file"
      parse={parse}
    />
  );
}
