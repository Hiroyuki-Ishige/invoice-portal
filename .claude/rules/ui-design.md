# Invoice Portal - UI Design

The design language is **macOS Tahoe**: translucent header and dialogs, soft depth, clean type, generous space.
Every string on screen, in mail and in a PDF is **English**.

## Colour: a closed set

Every colour that carries meaning is an MD brand colour or a lighter/darker/transparent variant of one:

| Name | Value | Use |
|------|-------|-----|
| HOYA Blue | `#0057BC` (hover `#004494`) | primary actions, selected state |
| Cyan Blue | `#00A3DE` | accent, the dark-mode partner of HOYA Blue |
| Cool Grey | `#B0B5B5` | secondary text, borders |
| Warm Black | `#2D2A28` | primary text |

`slate-*` is for structure (backgrounds, hairlines, secondary text) and carries no meaning.

- **A status is filled or outlined, never a second hue.** Use `chipTone()` (`components/ui/chip-tone.ts`).
- **No green anywhere.** A success is HOYA Blue, filled.
- **Red** only for a destructive action or a refusal the reader must not miss. **Amber** only for a
  reopen/withdraw warning (`AMBER_OUTLINE_BUTTON`).
- Measure contrast, do not judge it: `#00A3DE` as text on its own light tint is not legible.
- This matters most in mail, which leaves the company. A green band once shipped in a notification.

(Code comments call this "rule 33"; the number comes from the project this app was built from.)

## Type and space

Space Grotesk (`next/font`, `app/layout.tsx`). Page title `text-2xl md:text-3xl font-bold`, card heading
`text-base font-semibold`, body `text-sm`. Figures use `tabular-nums`. Amounts go through `formatAmount()`
(`lib/utils/format`), never a bare `toLocaleString()`.

## Use what exists

| Need | Use |
|------|-----|
| Card | `GlassCard` |
| Main button | `Button`, or `PRIMARY_ACTION_FILL` on your own element |
| Loading a screen or panel | `LoadingBlock` / `LoadingVeil` / `BusyRing` (`components/ui/Loading`) |
| Failed to load | `LoadFailed` |
| Destructive confirm | `ConfirmDeleteModal` |
| Person picker | `UserSearchSelect` |
| Form field classes | `FIELD` (`components/invoices/shared.ts`) |

A button that is busy shows its spinner **on the button pressed**, not on a neighbour. When a new tab is
opened for a PDF, the tab is in front, so the loading block goes there too (`SavedInvoices`).

## Controls

- Choosing between a few views: a segmented control (grey track, the chosen one white with blue text), as in
  `InvoiceTabs` and the Saved invoices filter.
- The two ways of getting an invoice in (create / upload) are large filled tabs above the segmented control.
- A file drop target: dashed border, icon, one sentence; show the chosen file's name large and bold.
- An icon-only button has its own icon, an `aria-label`, and a hover/focus tooltip (`Tip` in `SavedInvoices`). Two actions never share an icon: the detail preview is `FileText`, the invoice preview is `FileSearch`.

## Dialogs

Fixed overlay `bg-black/50 backdrop-blur-sm`, a white rounded card, real keyframes
(`animate-[fadeIn_...]`, `animate-[popIn_...]`). The confirm button names the act ("Delete number",
"Cancel invoice"), and the other button names what is kept.

## Dark mode

Class based (`.dark`, `globals.css`). Every new colour class needs its `dark:` partner.

## Keyboard and screen readers

Visible focus; `aria-label` on icon-only buttons; `aria-current` / `aria-pressed` on tabs and toggles;
`role="alert"` for errors, `role="status"` for progress and results. A hidden file input stays `sr-only`
inside its label so it can still be reached. Do not act on Enter while an IME is composing
(`isImeComposing`, `lib/utils/ime.ts`).

See `responsive.md` and `animation.md`.
