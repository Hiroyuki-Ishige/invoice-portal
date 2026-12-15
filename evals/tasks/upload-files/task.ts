import { handMade, toBlock } from "../../lib/upload-pdfs";
import type { EvalTask } from "../../lib/types";

/** Which breakdown goes with which invoice, and what is refused. Figures made up. */
const invoice = (number: string, date = "30-Nov-2026") => ({
  name: `${number}.pdf`,
  bytes: handMade(["INVOICE", `NO: ${number}`, `DATE: ${date}`, ...toBlock("HLAM"), "Description\tMonth\tAmount", "Tooling charge\tNov-26\t¥5,000", "Total\t\t¥5,000"]),
});
const detail = (name: string) => ({ name, bytes: handMade(["Breakdown", "Item A 5,000"]) });

/** Per drop: the breakdown each invoice must end up with (`null`: none). */
const want: Record<string, Record<string, string | null>> = {
  "by-name": {
    "HYM1AC2026-002.pdf": "detail_002.pdf",
    "HYM1AC2026-199.pdf": "199_detail_20261130.pdf",
  },
  "full-number": { "HYM1AC2026-199.pdf": "HYM1AC2026-199_detail.pdf" },
  // Neither name carries this invoice's number: a count, and another year's number.
  "count-in-name": { "HYM1AC2026-002.pdf": null, "HYM1AC2026-199.pdf": null },
  "month-in-name": { "HYM1AC2026-011.pdf": null },
  "another-year": { "HYM1AC2026-199.pdf": null },
  "refused": {},
};

const task: EvalTask = {
  name: "upload-files",
  kind: "upload",
  firstSequence: 1,
  inputs: async () => [],
  drops: async () => [
    { label: "by-name", files: [invoice("HYM1AC2026-002"), invoice("HYM1AC2026-199"), detail("199_detail_20261130.pdf"), detail("detail_002.pdf")] },
    { label: "full-number", files: [invoice("HYM1AC2026-199"), detail("HYM1AC2026-199_detail.pdf")] },
    { label: "count-in-name", files: [invoice("HYM1AC2026-002"), invoice("HYM1AC2026-199"), detail("Detail of 2 engineers.pdf")] },
    { label: "month-in-name", files: [invoice("HYM1AC2026-011"), detail("明細_11月分.pdf")] },
    { label: "another-year", files: [invoice("HYM1AC2026-199"), detail("HYM1AC2025-199_detail.pdf")] },
    {
      label: "refused",
      files: [
        { name: "notes.txt", bytes: new TextEncoder().encode("plain text") },
        { name: "renamed.pdf", bytes: new TextEncoder().encode("this is not a PDF") },
        { name: "huge.pdf", bytes: new Uint8Array(4 * 1024 * 1024 + 1) },
        invoice("HYM1AC2026-012", "31-Nov-2026"),
      ],
    },
  ],
  checks: (result) => {
    const failures: string[] = [];
    for (const input of result.inputs) {
      for (const [file, expected] of Object.entries(want[input.label] ?? {})) {
        const got = input.upload?.invoices.find((i) => i.file === file)?.detail ?? null;
        if (got !== expected) failures.push(`${input.label}: ${file} took ${got ?? "no breakdown"}, expected ${expected ?? "none"}`);
      }
    }
    const refused = result.inputs.find((i) => i.label === "refused")!.upload!;
    const notes = refused.notes.join(" / ");
    for (const name of ["notes.txt", "huge.pdf"]) if (!notes.includes(name)) failures.push(`refused: nothing said about ${name}`);
    if (refused.invoices.find((i) => i.file === "renamed.pdf")?.serverFile === "ok") failures.push("refused: a text file named .pdf passes the route's check");
    if (refused.invoices.find((i) => i.file === "HYM1AC2026-012.pdf")?.register === "ok") failures.push("refused: 31 November is accepted as an invoice date");
    return failures;
  },
};
export default task;
