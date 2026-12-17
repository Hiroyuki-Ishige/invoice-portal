# Responsive design

**Applies to:** all pages and components. Mobile first; breakpoints `sm` 640, `md` 768, `lg` 1024, `xl` 1280.

- Header `h-14 md:h-16`; page padding `px-3 md:px-6`; cards `p-4 md:p-6`.
- The side rail shows from `md` up; folded it takes 56px, opened it floats over the page.
- Check **390px** (the floor) and also both sides of each breakpoint: the worst width is often 768, not 390.
  `page overflow = 0` does not prove a column is visible.

## Tables

- **A table inside `overflow-x-auto` needs a `min-w-` on the table**, or it never scrolls: the columns are
  crushed instead.
- Decide which kind it is: a form people fill in **restacks** below `md`; a comparison **scrolls**; a read-only
  list may **hide columns** (`hidden md:table-cell`) or turn labels into icons (icon only, the name in a hover tooltip: `Tip` in `SavedInvoices`).
- To save width, put small marks **under** the value rather than beside it (the Ad-hoc / TEST chips).
- A column set by its content is capped on an inner `div`; `max-width` on a cell is ignored.

## Keeping the reader's place

Filtering a long list shortens the page and the browser moves the view up. Hold a `min-height` that reaches the
bottom of the screen before narrowing (`holdPlace` in `SavedInvoices`).

## Forms

`grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2 md:gap-3`. For a label and field that stack on a phone
and become grid cells on a desktop, wrap them in `flex flex-col gap-1.5 md:contents` (use `gap`, not
`space-y`: a margin survives `display: contents`).
