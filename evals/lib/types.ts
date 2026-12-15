import type { InvoiceTitle } from "../../src/lib/invoice/invoice-record";
import type { ParsedClaim } from "../../src/lib/invoice/claim-sheet";
import type { ParsedPatentRd } from "../../src/lib/invoice/patent-sheet";
import type { ParsedGa } from "../../src/lib/invoice/ga-sheet";
import type { TaskExpect } from "./expect";
import type { ParsedRdReimbursement } from "../../src/lib/invoice/rd-reimbursement-sheet";

export interface EvalTask {
  name: string;
  /** Which screen's workbook this is - also which of the customer's default titles applies. */
  kind: "expense" | "patent-rd" | "ga" | "upload";
  /** The made-up workbooks, run in this order. Running numbers carry on from one to the next within a fiscal year. */
  inputs: () => Promise<Array<{ label: string; file: ArrayBuffer }>>;
  /** `upload` only (in place of `inputs`): the PDFs dropped on `/invoices/upload`, one group per drop. */
  drops?: () => Promise<Array<{ label: string; files: Array<{ name: string; bytes: Uint8Array }> }>>;
  /** The running number the first invoice of each fiscal year takes. */
  firstSequence: number;
  /**
   * Mechanical checks, one per failure that was fixed (the regression net). Each returns the ones
   * that failed, in words. The grader judges `task.md`; these only stop a fixed failure coming back.
   */
  checks?: (result: TaskResult) => string[];
  /** The task's acceptance criteria a machine can decide (`lib/expect.ts`), by input label. */
  expect?: TaskExpect;
}

export interface IssuedInvoice {
  number: string;
  title: InvoiceTitle;
  customerCode: string;
  customerName: string;
  invoiceDate: string;
  monthLabel: string;
  amount: number;
  description: string;
  pdfFile: string;
  textFile: string;
  /** Pages in the PDF: 2 when the invoice carries its statement. */
  pages: number;
  /** Which page 2 it carries (`statement-record.ts`), or `null` for a one-page invoice. */
  statementLayout: string | null;
}

/** What `/invoices/upload` would hold after one drop. */
export interface UploadResult {
  invoices: Array<{
    file: string;
    lines: string[];
    /** The boxes of step 3, as filled from the PDF (empty: left for the person). */
    fields: { number: string; invoiceDate: string; title: string; customerCode: string; description: string; monthLabel: string; amount: number };
    /** The breakdown file attached by its name. */
    detail: string | null;
    /** What pressing Register without touching anything would say: `"ok"`, or the refusal. */
    register: string;
    /** The route's check of the file itself. */
    serverFile: string;
  }>;
  /** Breakdown files no invoice took, and files refused before reading. */
  notes: string[];
}

export interface InputResult {
  upload?: UploadResult;
  label: string;
  /** The reader's refusal, when it refused the workbook. */
  error: string | null;
  parsed: ParsedClaim | ParsedPatentRd | ParsedGa | null;
  /** The expenses workbook's `請求_立替研究` sheet, when it has one with something to claim. */
  rd: ParsedRdReimbursement | null;
  invoices: IssuedInvoice[];
  /** Codes read from the sheet with no customer in the master: no invoice, no number taken. */
  unregistered: string[];
  notices: Array<{ customerCode: string; subject: string; htmlFile: string }>;
  /** What the issue route's own check (`validateIssueRequest`) said of the request: `"ok"`, or its error. `null` when nothing was issued. */
  issueCheck: string | null;
}

export interface TaskResult {
  task: string;
  inputs: InputResult[];
  ms: number;
  checkFailures: string[];
}
