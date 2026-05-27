# Known Gaps — Tracked for Future Fix

These gaps were identified during Phase 15B evaluation. None block current development. Fix when a concrete scenario demands it.

---

## Multi-Language Runtime

### Diagnose doesn't detect delivery gaps
**Severity:** Low  
**What:** If a processor returns empty `targets`, `vict diagnose` reports `"no-issue-detected"` with low confidence. The healer has no symptom type for "processor ran but didn't deliver downstream."  
**Fix when:** An agent encounters a broken flow where data stops at a processor with no error. This will be a real problem when custom languages have buggy processors.  
**Likely fix:** Add a `delivery-gap` symptom type to the healer. Detect when a piece has outgoing edges but test returns `targets: []`.

### Type collisions are warnings, not errors
**Severity:** Low  
**What:** `vict language-validate` reports type name collisions as warnings and still returns `valid: true`. Two grammars could define the same type name differently and the collision only surfaces at boot time.  
**Fix when:** Multiple languages created by different agents collide on type names and it causes confusion.  
**Likely fix:** Either promote to error, or add a `--strict` flag that treats warnings as errors.

---

## lang-ai Specific

### Fallback status not surfaced to agents
**Severity:** Medium  
**What:** `vict languages` shows `"status": "fallback"` for pi-chat when the real `@vict/lang-ai` package can't be loaded. But agents using `vict brief` or `vict execute` have no indication that the agent processor is a dumb pass-through, not the real Pi SDK.  
**Fix when:** Building a real app that uses lang-ai types for AI functionality.  
**Likely fix:** Surface fallback status in `vict brief` output. Add `_fallback: true` flag to execution results when a pass-through processor was used.

### Agent processor is pass-through without Pi SDK
**Severity:** Medium (for production apps)  
**What:** The `agent` type passes payload through unchanged. Doesn't call an AI model. Works for graph structure testing, useless for real AI features.  
**Fix when:** Building the messaging app that needs actual AI responses.  
**Likely fix:** Configure Pi SDK environment. The processor already supports it — it just needs a valid session.

---

## Language Surface

### No infrastructure dependency info on types
**Severity:** Low  
**What:** An agent reading the `agent` type definition has no way to know it requires a Pi SDK session. No `requirements` or `runtimeDependencies` field exists in the type definition.  
**Fix when:** Multiple languages have external dependencies (databases, APIs, SDKs) and agents need to check compatibility before building flows.  
**Likely fix:** Add optional `requirements` field to type definitions in grammar.yaml. Surface in `vict language <id>`.

### No compact format for language detail
**Severity:** Low  
**What:** `vict language <id>` always returns full verbose JSON. No `--format compact` option like `vict brief` has.  
**Fix when:** An agent complains about verbosity, or a human finds it annoying.  
**Likely fix:** Add `--format compact` that renders types and connections as readable tables.

### Brief language ownership in merged connections
**Severity:** Low  
**What:** `vict brief --format compact` now shows language tags on types. But the `Connections` count and merged `validConnections` don't indicate which connections cross language boundaries.  
**Fix when:** An agent needs to understand cross-language topology from brief alone.  
**Likely fix:** Add `(cross)` annotation on cross-language connections in compact output.

---

## CLI

### No `vict clear` / `vict reset` for selective clearing
**Severity:** Low  
**What:** `vict reset` clears the entire graph. No way to clear a single flow or remove all pieces of one language.  
**Fix when:** Iterative building requires selective cleanup without losing everything.  
**Likely fix:** `vict reset --flow <name>` or `vict reset --language <id>`.

---

## Decision Log

| Date | Gap | Decision | Reason |
|---|---|---|---|
| 2026-05-27 | All above | Track, don't fix | None block Phase 17. Fix when concrete demand exists. |
