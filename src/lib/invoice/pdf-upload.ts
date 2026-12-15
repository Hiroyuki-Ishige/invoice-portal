/** Read the PDF (and the `meta` JSON beside it) out of a multipart request, refusing anything else. */
export async function readPdfUpload(
  request: Request,
  maxBytes: number
): Promise<{ bytes: ArrayBuffer; meta: unknown } | { error: string }> {
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof Blob)) return { error: "No file was received." };
  if (file.size === 0 || file.size > maxBytes) return { error: `The file must be a PDF of at most ${maxBytes / 1024 / 1024} MB.` };
  const bytes = await file.arrayBuffer();
  if (new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-") return { error: "The file is not a PDF." };

  const text = form!.get("meta");
  let meta: unknown = null;
  if (typeof text === "string") {
    try {
      meta = JSON.parse(text);
    } catch {
      meta = null;
    }
  }
  return { bytes, meta };
}
