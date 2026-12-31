# Fieldnotes (`ni-ms/aibrief`) — Repository Context & Planning Snapshot

> **Captured from:** `origin/main` / `HEAD` at `1c6f71764d43cb67665a956d29484e18953dccc6` (`1c6f717`, Oct 28, 2026 — *"fixed minor bugs"*).
> **Why this file exists:** Preserves full architectural, UI/UX, and verification context in the repository alongside the Traycer planning artifacts (`fieldnotes-context-and-plans`) so zero context is lost across sessions or autonomous factory agents.

## 1. Latest Repo State (Verified)

- **Main Branch / Commit:** `1c6f717` (`fixed minor bugs`), preceded by `7c1224c` (*Upgraded ui*), `9d990be` (*Upgraded ui*), `597912b` (*fix(preferences): allow theme and sidebar-collapsed*), `e277556` (*feat(scripts): add robust server management scripts*), `3ffcee9` (*feat(briefing): enhance structured briefing sections*), `4e5032f` (*Upgraded ui*).
- **Node Engine:** `>=24.0.0` (`v24.24.0` installed on host). Remember to run `npm ci` in any fresh Git worktree before running `npm test` or `npm run build` (`node_modules` is not pre-populated in fresh worktrees).
- **Dual Runtime Architecture:**
  - **Default Browser Mode:** `src/browser/database.worker.ts` runs SQLite WASM (`sql.js`) persisted atomically to IndexedDB (`src/browser/persistence.ts`), single-tab Web Lock, Vite dev/preview `/api/proxy` middleware (`vite.config.ts`), WebLLM worker (`src/model.worker.ts`).
  - **Optional Local Server Mode (`VITE_STORAGE_MODE=server`):** Express 5 (`server/app.ts`) + Node SQLite (`server/db.ts`) on port `3001`, managed by `server.sh`.
  - **Platform Boundary:** `#platform` (`package.json` `imports`) switches between `src/browser/platform.ts` and `server/platform.ts`.

## 2. Implemented Platforms & Modules

- **Research (`server/sources/`):** `arxiv.ts` (subject RSS + all-subject API with 3.1s serial queue; blocked by CORS in static GitHub Pages browser mode, works via Vite `/api/proxy` or `npm run dev:server`), `hf-papers.ts` (Hugging Face Daily Papers), `openreview.ts` (NeurIPS / OpenReview v2; returns verification challenge error when gated—cached items only).
- **Code:** `github.ts` (releases), plus `OpenSource.tsx` / `server/open-source.ts` (public GitHub star collections explorer).
- **Discussion & Writing & Social:** `hackernews.ts`, `reddit.ts` (Atom + optional server-only `REDDIT_ACCESS_TOKEN`; **public RSS retired Nov 13, 2026**, requiring server API token now), `lobsters.ts`, `medium.ts`, `substack.ts`, `rss.ts` (auto-discovery + 11 discovery directories in `shared/discovery-sources.ts`, 4 with feeds & 7 unavailable), `bluesky.ts`.
- **Search, Ranking, Summarization & Trails:**
  - `shared/ranking.ts` (BM25F + proximity + focus + Rocchio + freshness), `shared/briefing.ts` (MMR 10-item selection), `shared/semantic.ts` (local hybrid/semantic/keyword search).
  - `server/topics.ts` & `src/components/SearchAndFollow.tsx` (4 upstream providers `arxiv`, `hn-algolia`, `hf-papers`, `github-search` + collected-library matching for other sources).
  - `src/components/StoryReader.tsx`, `ResearchTrail.tsx`, `src/local-ai.ts`, `shared/summary.ts` (Brief/Standard/Detailed depth, WebGPU Qwen 2.5 + Ollama endpoint, readable article extraction via `src/lib/article.ts`, BibTeX copy, `My Fieldnotes`, `.html`/`.md` exports via `shared/export-briefing.ts`).
  - `Onboarding.tsx`, `CommandPalette.tsx` (`⌘K`), `ShortcutsHelp.tsx` (`?`), `FeedbackModal.tsx` (`config/app.json`), `Settings.tsx`, `DataSettings.tsx`.

## 3. Identified UI/UX Overhaul Priorities

1. **Unify Cross-Platform Paper Search:** Eliminate the stacked duplicate search inputs (`#feed-search-input` + `<SearchAndFollow />`) and add clear platform scope chips (`In My Library` vs `Search Platforms Live`) plus sidebar source filtering.
2. **Eliminate Duplicate Navigation & Dead Ends:** Consolidate `mode` / `filter` / `topicId` / `searchMode` in `src/App.tsx` so choosing `Papers` + `Tools` cannot produce a dead-end `0 items` screen.
3. **Always-Accessible Triage & Batch Progress:** Make story quick-actions accessible without hover-only replacement of timestamps; add batch summary progress to `Today's Briefing`.
4. **Ergonomic Reader & Trail:** Move `Brief | Standard | Detailed` depth controls into the `Local summary` tab and structure `ResearchTrail.tsx` into clear evidence cards.
5. **Streamlined Sources Hub & CORS Clarity:** Organize `ResourceLibrary.tsx` into clean sub-tabs (`Active Feeds`, `Add Sources`, `Discovery Directories`, `GitHub Stars`, `OPML`) with a `Needs Attention` diagnostic banner.

## 4. Software Factory Blueprint (Traycer + OpenCode / OpenRouter Free Agents)

1. **Planning & Specs:** Traycer artifacts under `artifacts/fieldnotes-context-and-plans/` (`epic-brief`, `core-flows`, `ui-overhaul-plan`, `software-factory-plan`, `ui-mockups`, `draft-tickets`).
2. **Parallel Execution:** Isolated Git worktrees (`traycer_create_worktree`) per ticket wave.
3. **Free-Agent Routing (Empirically Verified):**
   - UI / Frontend / TS implementation: `opencode:muse-ember-1.1-free` (fallback `openrouter:nvidia/nemotron-3-ultra-550b-a55b:free` or `opencode:crux-alpha-free`).
   - Tests & Cold Review: `openrouter:nvidia/nemotron-3-ultra-550b-a55b:free` (fallback `opencode:muse-ember-1.1-free`), plus deterministic `npm test` / `npm run build` / `api-smoke.ts` gates and human escalation to frontier models after 2 consecutive free-tier failures.
4. **Repo Guardrails (Planned in Ticket 01 — not yet in repo):** Add `AGENTS.md`, `scripts/factory-verify.sh` (auto-running `npm ci` in fresh worktrees), and `.github/workflows/ci.yml` on PRs.
