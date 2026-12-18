/** The extra lines under an invoice's Description: how many are kept, and how they are cleaned. */

/** What the page has room for under the first line. */
export const MAX_NOTE_LINES = 8;

/** One line per line typed, trimmed, without blank lines. */
export function noteLines(note: string): string[] {
  return note
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
}
