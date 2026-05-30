# Known Gaps — Phase 26D

## Resolved

### 1–7. Resolved in Phase 26C
See previous version for details. The original 7 bugs (SSR import, layout parsing, scaffold template, behavior format, mutation fields, svelte dependency, dev/build scripts) are all fixed.

### 8. Panel placeholder rendering — RESOLVED (Phase 26D)
**Was:** Kit-svelte panels rendered `{kind}: {JSON.stringify(props)}` — text descriptors instead of real UI.
**Fix:** Ported ara-studio panels to kit-svelte with two-server architecture adaptations:
- **ItemPanel** — headers, live data from stores, separators, input bars, variant switchers, overlay triggers, collapse/expand
- **BarPanel** — horizontal card strip with color-coded titles, store data preview, per-card collapse
- **TabbedPanel** — tab bar from tab-bar items, data rendering, input bars
- **Overlay** — slide-in animation (left/right/center), backdrop, close button, data rendering

### 9. SSR disabled workaround — RESOLVED (Phase 26D)
**Was:** Scaffold used `ssr = false` in `+page.ts` because SvelteKit's SSR couldn't resolve TypeScript `file:` imports.
**Fix:** Added `/layout` endpoint to runtime HTTP server. The browser now fetches pre-parsed screens from the server via `GET /layout` instead of importing `parseLayoutBlueprint` from `@vict/lang-space`. The scaffold no longer uses `ssr = false`, `+page.server.ts`, or `+page.ts`. All Vict imports are dynamic (`await import()`) inside `onMount`, so SSR renders the loading shell and the browser connects after mount.

### 10. Static layout YAML sync — RESOLVED (Phase 26D)
**Was:** The scaffold app needed `static/layout.yaml` synchronized with the source `layout.yaml`.
**Fix:** No static file needed anymore. The `/layout` endpoint serves layout data from the running Vict server. One source of truth — no sync issue.

### 11. Field renaming in mutations — CONFIRMED AS CORRECT DESIGN
**Not a bug.** The `fields` property controls which columns to include in the payload. Field renaming (e.g., `taskId → id`) is a transformation concern that belongs in handler code. No change needed — documented clearly.

## Active Gaps (Design Decisions)

### 12. Grammar name vs package ID mismatch (layout vs space)
**Status:** Design decision — documented
**Description:** `lang-space/grammar.yaml` has `name: layout` but the package is `@vict/lang-space` with id `space`. The scaffold maps this correctly.
**Mitigation:** The scaffold handles the mapping automatically.

### 13. Cross-connection for error wires is not auto-derived
**Status:** Design decision — documented
**Description:** Error wires from supabase pieces to app functions require explicit cross-connection declarations.
**Mitigation:** Documented in consumption guide Section 2.5.