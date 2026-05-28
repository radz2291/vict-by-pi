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

## Gap 2: Compact playbook format truncates descriptions

**Severity:** Negligible
**Discovered:** Round 2 evaluation

### What

`vict playbooks --format compact` truncates the `when` column, cutting off playbook descriptions. Full output via `vict playbooks` (without `--format compact`) works fine.

### Where

`agent/src/cli.ts` — the compact format rendering.

### Why it matters

Agents that use compact mode for quick filtering may miss relevant playbooks.

### What's needed

Either wider columns or a smarter truncation that preserves key terms from `when`.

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
