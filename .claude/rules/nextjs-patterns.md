# Next.js patterns

**Applies to:** `src/app/**`, `src/components/**`. Next.js 16 (App Router), React 19. Check the docs in
`node_modules/next/dist/docs/` before relying on a remembered API.

- The request hook is **`src/proxy.ts`** (not `middleware.ts`). Its matcher lists `/api/:path*` on its own so
  that no file-extension exclusion can skip an API route.
- Screens that sign in, read files or call Graph are client components. Data is fetched with SWR from this
  app's API routes; shared keys and fetchers live in one module (`components/invoices/shared.ts`).
- Heavy libraries (`jspdf`, `exceljs`, `jszip`, `pdfjs-dist`) are loaded with `await import()`.
- Excel and PDF files are read **in the browser**; only what is saved is sent.
- `cookies()` and route `params` are awaited.
- `window.open` for a PDF is called inside the click, before any `await`, or the pop-up blocker refuses it.
- `NEXT_PUBLIC_*` is visible to the browser: no secrets. `.env*` is not committed.
- Gates before a merge: `npm run build`, `npx tsc --noEmit`, `npm run eval`. `npm run lint` has old errors and
  is not a gate.
