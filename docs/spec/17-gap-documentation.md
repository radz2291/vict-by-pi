# Phase 17 — Gap Documentation

**Language:** @vict/lang-supabase
**Updated:** 2026-05-28

Framework gaps identified during playbook evaluation that require changes outside lang-supabase.

---

## Gap 1: Choices not updated after variant merge — FIXED

**Severity:** Low
**Discovered:** Round 2 evaluation
**Status:** Fixed

### What

When a variant removes or replaces a piece (e.g., `write-error-to-store` removes `${on-error}`), the `choices` array still referenced variables from the removed piece. An agent using the merged playbook saw a choice like `"${on-error}: how to handle errors?"` but `${on-error}` no longer existed in the graph.

### Fix

Post-merge choice pruning in `agent/src/operator.ts` — `playbookWithVariant()`. After merging pieces and wires, the method now:
1. Collects all `${variable}` tokens from merged piece IDs
2. Filters `choices` to only keep entries whose `${variable}` still exists in the merged graph
3. Always keeps free-text choices (those not starting with `${`)

No YAML format changes, no type changes. Retroactively fixes all variants in all playbooks.

---

## Gap 2: Compact playbook format truncates descriptions — FIXED

**Severity:** Low
**Discovered:** Round 2 evaluation
**Status:** Fixed in Phase 20

### What

`vict playbooks --format compact` truncated the `when` column to 60 chars and the `tags` column to 28 chars (hardcoded). Tags for cross-language playbooks regularly exceed 28 chars (up to 64), causing column misalignment. When descriptions got cut off, agents missed relevant playbooks.

### Fix

Updated `agent/src/cli.ts` compact format rendering to use dynamic column widths based on actual content. Tags column auto-sizes to the widest tag set. When column uses remaining terminal width (via `process.stdout.columns`) with a 40-char minimum and 100-char default fallback.

---

## Gap 3: `on` edge property not passed through buildPlan — FIXED

**Severity:** Moderate
**Discovered:** Round 4 evaluation
**Status:** Fixed

### What

The playbook YAML uses `on: SIGNED_OUT` on wires for event-type routing. But the operator's `WireDef` type only had `condition`, and `toEngineBatch` mapped `wire.condition` → `edge.properties.on`. When an agent sent `on: "SIGNED_OUT"` in a wire via `buildPlan`, the `on` field was silently ignored — edges were created without the `on` property, so auth-hook and realtime processors couldn't filter events.

### Fix

Added `on` as an explicit field on `WireDef` and `PlaybookWire` types. Updated `toEngineBatch` to check both `wire.on` and `wire.condition` (backward compat).

**Files:** `agent/src/types.ts`, `agent/src/operator.ts`

---

## Document History

- **v1.3** (2026-05-28) — Gap 3 fixed: on edge property passed through buildPlan. Storage prerequisites added.
- **v1.2** (2026-05-28) — Gap 1 reclassified from framework gap to lang-app bug (fixed: dot-notation in resolveExpression). Added Gap 3 (app.yaml docs, out of scope).
- **v1.1** (2026-05-28) — Gap 1 fixed with post-merge choice pruning
- **v1.0** (2026-05-28) — Initial documentation from Round 2 evaluation: choices-after-variant, compact truncation

---

# Phase 20 — Gap Documentation

**Updated:** 2026-05-29
Framework gaps and standard issues identified during the Phase 19 audit fix pass.

---

## Gap 4: M5/M6/M7 verification requires source code

**Severity:** Standard clarification
**Discovered:** Phase 19 audit

### What

The standard (spec 14) claims "every item is verifiable by reading grammar.yaml, its playbooks, and the HTTP surface — no source code inspection required." But M5 (id matches name), M6 (validConnections derived from grammar.yaml), and M7 (processors handle missing piece data) cannot be verified without reading grammar.ts and processor source files.

### Where

`docs/spec/14-language-standard.md` — verification claims in the introduction.

### What's needed

Either:
- (a) Update the standard to state that M5/M6 require booting the language or reading grammar.ts (not just grammar.yaml)
- (b) Add `processor` field as mandatory on each type in grammar.yaml so M4/M7 can be verified from grammar.yaml alone

Recommendation: option (a) — booting is the most reliable verification.

---

## Gap 5: Passthrough processor exemption

**Severity:** Standard clarification
**Discovered:** Phase 19 audit

### What

M4 says "each type in grammar.yaml maps to a file in `src/processors/`." lang-space uses a single passthrough `processNode()` in grammar.ts with no per-type processor files. This is architecturally correct (layout types form a tree, not a flow) but the standard doesn't account for passthrough languages.

### Where

`docs/spec/14-language-standard.md` — M4 definition.

### What's needed

Add clause to M4: "Passthrough languages (where processNode returns the same shape for all types) may implement processNode inline in grammar.ts without separate processor files."

---

## Gap 6: Parsing library dependency exception

**Severity:** Standard clarification
**Discovered:** Phase 19 audit

### What

M8 says "dependencies are engine + grammar only." lang-space depends on `js-yaml` for parsing its custom YAML format. AGENTS.md documents this as acceptable, but the standard doesn't mention the exception.

### Where

`docs/spec/14-language-standard.md` — M8 definition.

### What's needed

Add clause to M8: "Parsing libraries (js-yaml) are exempt when the language parses a custom YAML format. The dependency must be documented in AGENTS.md."

---

## Standard Issue: lang-supabase setup section

**Severity:** Standard gap (new requirement)
**Discovered:** Phase 19 audit
**Status:** Fixed in Phase 20

### What

The audit found lang-supabase missing the setup section. This is expected — the setup section is a new requirement defined in spec 14 v1.0. No existing language had implemented it before Phase 20. The Phase 20 fix added setup sections to all four languages.

---

## Standard Issue: lang-supabase M8 dependency pattern — FIXED

**Severity:** Standard inconsistency
**Discovered:** Phase 19 audit
**Status:** Fixed in Phase 20

### What

lang-supabase depended on `@supabase/supabase-js` as a direct dependency. The creation guide recommends `peerDependencies` + `peerDependenciesMeta.optional: true` for external SDKs. The code already used dynamic `import()` with graceful offline fallback.

### Fix

Moved `@supabase/supabase-js` from `dependencies` to `peerDependencies` with `peerDependenciesMeta.optional: true` in `lang-supabase/package.json`. No code changes needed — the dynamic import pattern was already in place.

---

## Standard Issue: lang-supabase O3 (outputFormat) — FIXED

**Severity:** Optional item
**Discovered:** Phase 19 audit
**Status:** Fixed in Phase 20

### What

No `outputFormat` on any lang-supabase type. The query type has a conditional shape change (`single: true` changes data from array to object), storage output varies heavily by operation, and realtime/auth-hook produce non-obvious event envelopes.

### Fix

Added `outputFormat` to 4 types in `lang-supabase/grammar.yaml`:
- **query:** documents array vs single-object conditional shape
- **realtime:** documents the event envelope with skipped behavior
- **auth-hook:** documents null user/session on SIGNED_OUT and skipped behavior
- **storage:** documents output variation by operation (upload, download, list, signed-url, etc.)
