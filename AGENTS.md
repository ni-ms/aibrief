# AGENTS.md — Fieldnotes engineering & safety invariants

Fieldnotes (`ni-ms/aibrief`) is a dual-runtime research reader. Keep these
invariants in every change; when in doubt, read `docs/ARCHITECTURE.md` and
`docs/REPO_CONTEXT.md` and follow the existing pattern in the nearest file.

## Dual-runtime `#platform` boundary

- Import platform differences only via `#platform` (see `package.json`
  `imports`). Never import `src/browser/*` from server code or
  `server/*` Node adapters from browser code, and never reach across the
  boundary with relative paths except the shared code already doing so
  (`shared/`, `server/storage/migrate-schema.ts`).
- `src/browser/platform.ts`: browser variant — `browserMode = true`, empty
  `runtimeEnv`, URL checks without DNS. No Node APIs, no `process.env`.
- `server/platform.ts`: Node variant — `browserMode = false`, real
  `process.env`, and `assertPublicFeedUrl` from `server/sources/safe-url.ts`.
- Shared logic (`shared/`, `server/store.ts`, `server/router.ts`,
  `server/collector.ts`, `server/sources/*`) must run in both runtimes:
  take injected dependencies, avoid Node-only and DOM-only APIs unless they
  come through `#platform`.

## Storage: SQLite WASM + IndexedDB (browser) / Node SQLite (server)

- Browser mode: SQLite WASM (`sql.js`) in the database worker
  (`src/browser/database.worker.ts`), persisted as atomic IndexedDB
  snapshots (`src/browser/persistence.ts`); one Web Lock / one tab.
- Do **not** use `localStorage`/`sessionStorage` for reading data or
  settings. Reading state lives in SQLite so both runtimes share one schema.
- Schema changes are additive only: edit `server/storage/schema.sql` and
  `server/storage/migrate-schema.ts` (via `server/storage/migrate.ts`);
  never drop/rename columns or delete content in a migration. Existing
  databases must upgrade in place without losing items or personal state.
- Server mode (`VITE_STORAGE_MODE=server`): Node SQLite (`server/db.ts`)
  behind Express (`server/app.ts`); same shared schema/migrations.

## SSRF & secrets safety

- Every user-supplied or redirected URL goes through
  `assertPublicFeedUrl` (`#platform`): public HTTPS only, no credentials,
  no non-443 port, no localhost/internal hostnames, and on the server DNS
  resolution must yield only public addresses (`server/sources/safe-url.ts`).
  Apply it to new feeds, redirects, manual trail links, and proxy targets.
- No credentials or secrets in browser builds: nothing from `process.env`
  reaches the browser bundle (`src/browser/platform.ts` exposes an empty
  `runtimeEnv`). Tokens (e.g. Reddit) are server-only env vars.
- Reddit: a rejected OAuth token never silently falls back to the public
  Atom feed (see `docs/ARCHITECTURE.md`). Surface the error; preserve prior
  successful-sync state.
- No anti-bot / challenge bypass: if a source gates access (e.g.
  OpenReview verification), show that error and keep cached items. Never
  scrape around it, spoof browsers, or add a general scraper.

## UI discipline (v3 overhaul)

- Feature parity: restructures keep every existing capability reachable;
  do not drop views, actions, or personal-state flows while restyling.
- Zero superfluous UI copy: no explanatory filler, duplicate labels, or
  stacked duplicate controls. Labels must distinguish scope (e.g.
  library vs live platform search) in the fewest words.
- Contrast: text and controls meet WCAG AA, >= 4.5:1 for normal text.
- Responsive: mobile `390×844` must work — no horizontal overflow, no
  hover-only actions, touch targets usable without a pointer.
- React never fetches research sources directly; the worker/API layer owns
  collection. Keep that separation.

## Mandatory verification gate

Before reporting any ticket done, run in the worktree and require exit 0:

```sh
./scripts/factory-verify.sh
```

Fresh worktrees have no `node_modules`; the script runs `npm ci` itself.
It runs `npm test`, `npm run build`, `npm run build:server`, and
`node test/api-smoke.ts` (`api-smoke.ts` spawns the server with
`COLLECTION_DISABLED=true` internally — do not weaken that). Report exact
pass/fail counts from the log; 0 failures required. Node >= 24
(`package.json` `engines`). Do not commit or push unless the ticket says so.
