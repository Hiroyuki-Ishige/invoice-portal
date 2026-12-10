"use client";

import { ClaimInvoiceScreen, type ParsedClaimBook } from "@/components/invoices/ClaimInvoiceScreen";
import { GA_DESCRIPTION, GA_SHEET_NAME, parseGaWorkbook } from "@/lib/invoice/ga-sheet";
import { formatAmount } from "@/lib/utils/format";

/** `間接費請求計算`: the general administration fee, one invoice per company. */
async function parse(file: ArrayBuffer): Promise<ParsedClaimBook> {
  const { claimMonth, lines, warnings, check } = await parseGaWorkbook(file);
  return {
    claimMonth,
    lines: lines.map((line) => ({ ...line, label: "General administration", description: GA_DESCRIPTION })),
    warnings,
    checkNote: !check
      ? "The Excel has no total to cross-check."
      : check.sum === check.sheetTotal
        ? "The total matches the Excel."
        : `The rows add up to ¥${formatAmount(check.sum, 0)} but the Excel total is ¥${formatAmount(check.sheetTotal, 0)}.`,
  };
}

export default function Page() {
  return (
    <ClaimInvoiceScreen
      invoiceType="ga"
      heading="General administration invoices"
      subtitle="Upload the monthly general administration Excel file to create invoices (PDF)."
      uploadHelp={`Choose the .xlsm / .xlsx of 間接費請求計算. The sheet that is read is ${GA_SHEET_NAME} (each invoice carries it as page 2).`}
      inputId="ga-file"
      parse={parse}
    />
  );
}
