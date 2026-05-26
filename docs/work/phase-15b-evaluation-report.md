# Phase 15B — Multi-Language Composition Evaluation Report

**Date:** 2026-05-27
**Evaluator:** External agent (no prior Vict source access)
**Server:** `test-multi-app` at `localhost:4321` (ara-app + pi-chat)

---

## What Worked

### Part 1: Language Discovery
- **`vict brief --format compact`** clearly showed 12 types, 7 behaviors, 30 connection rules, 12 guide rules. Output is concise and immediately useful.
- **`vict languages`** returned structured JSON with two languages, each showing type count, type names, contract/behavior/effect counts. Easy to scan.
- **`vict language ara-app`** and **`vict language pi-chat`** returned full detail including types, properties, valid connections, contracts, behaviors, guide, AND cross-connections.
- Cross-connections are clearly annotated: ara-app's `source` shows `connectsTo: ["function", "fan", "gate", "agent (pi-chat)"]` and pi-chat's `agent` shows `connectsTo: ["chat-store", "source (ara-app) [incoming]", "sink (ara-app)"]`. The `[incoming]` and `(pi-chat)` annotations make cross-language connections immediately visible.
- The `language` field on each piece in `vict pieces` correctly identifies language ownership (e.g., `"language": "ara-app"` vs `"language": "pi-chat"`).

### Part 2: Same-Language Flow
- **`vict test process-test`** correctly processed the map behavior: `{"processed": true, "original": "hello"}`. Contract validation passed.
- **`vict execute test-input`** ran the full pipeline: source → function (map) → sink. All three nodes processed, `flow-done` at the sink. Event log showed every step. Duration: 1ms.

### Part 3: Cross-Language Flow Construction
- **`vict add-piece cross-source source`** (ara-app type) — succeeded.
- **`vict add-piece cross-agent agent`** (pi-chat type) — succeeded. **No special flags needed.** Both types are in the same merged namespace.
- **`vict add-wire cross-source cross-agent`** — succeeded immediately. Cross-language wiring is transparent.
- **`vict trace cross-source`** correctly followed the path across language boundaries, showing both pieces and the edge between them.
- **`vict remove-piece --cascade`** cleaned up correctly, auto-removing the cross-language wire.

### Part 5: Debugging Across Languages
- **`vict test ai-respond`** tested a pi-chat piece in isolation — returned output (passthrough) without error.
- **`vict trace ai-respond`** showed both upstream (ara-app source) and downstream (ara-app sink) connections across language boundaries. Trace correctly traversed the full cross-language path.
- **`vict state`** showed all 6 pieces from both languages in a single coherent view.

### Part 6: Language Surface
- **`vict languages`** — clean summary with type counts.
- **`vict language <id>`** — comprehensive detail with cross-connection annotations.
- **`vict language-validate`** with valid grammar — returned `{valid: true, types: ["widget", "gadget"], errors: [], warnings: []}`.
- **Collision detection works correctly:**
  - `source` → warning: `"Type 'source' collides with existing type in ara-app"`
  - `agent` → warning: `"Type 'agent' collides with existing type in pi-chat"`
  - Collision is a **warning**, not an error — this is the right design choice (allows intentional overrides).
- **Invalid YAML detection works:**
  - Missing `grammar` key → `"Invalid grammar YAML: missing top-level \"grammar\" key"`
  - Empty types array → `"Grammar must define at least one type"`
  - Missing `name` field → `"Type definition missing required \"name\" field"`
  - Duplicate type names → `"Duplicate type name \"foo\" in grammar"`
- All error messages are clear and actionable.

---

## What Didn't Work

### 1. Agent Processor in Offline Mode — Silent Degradation
**Command:** `vict execute user-message --payload '{"message":"Hello, can you help me?"}'`
**Result:** `success: true` but:
- The agent piece passed through the payload unchanged (no AI response generated)
- `grammarEvents` was empty
- Delivery **stopped at ai-respond** — the `show-response` sink was never reached
- `flow-done` fired at `ai-respond` instead of `show-response`

**What I expected:** Either:
- An error indicating the Pi SDK is not available, or
- A clear indication in the execution result that the agent was in offline/degraded mode, or
- Delivery to continue to `show-response` even if the agent was in passthrough mode

**Server log:** `PiService boot failed (offline mode): The "path" argument must be of type string. Received undefined`

This error was printed to the server console but was **not visible through any CLI command**. The `vict state`, `vict event-log`, and `vict diagnose ai-respond` commands all reported everything was fine.

### 2. Diagnose Missed the Offline Issue
**Command:** `vict diagnose ai-respond`
**Result:** `"rootCause": "no-issue-detected"`, `"confidence": "low"`

The agent is in a degraded state (offline mode, passthrough only, delivery stops), but the diagnostic tool reported no issue. The offline PiService boot failure is invisible to the agent tools.

### 3. Delivery Stops at Agent Node
The event log shows `flow-done` at `ai-respond`, meaning the engine stopped delivering after the agent processor returned. Even though a wire exists from `ai-respond` to `show-response`, the sink never fired. This could be:
- The agent processor returning a signal that stops delivery
- An issue with how offline-mode agent handles output delivery
- A missing `deliver` call in the offline code path

---

## Gaps Discovered

### 1. No Way to Detect Offline/Degraded Language State via CLI
An agent using the CLI cannot discover that pi-chat is running in degraded mode. The only indication was a server console message during boot. There should be:
- A status field in `vict languages` showing each language's boot status
- An error or warning in `vict state` when a language booted in degraded mode
- The boot error message available via a CLI command

### 2. No Language Attribution in `brief` Compact Output
The `vict brief --format compact` output shows 12 types but doesn't say which language owns which type. You have to run `vict languages` separately to see the breakdown. For a single-language app this is fine; for multi-language, the brief should indicate language boundaries.

### 3. Cross-Flow Definition in app.yaml vs. Runtime Visibility
The `cross-flows` section in `app.yaml` defines connections that span language boundaries, but at runtime the graph shows these as regular flows named `user-to-ai`. There's no indication in `vict graph` or `vict state` that this flow crosses language boundaries. This is fine architecturally (the engine shouldn't care about languages), but an agent might want to know which flows involve cross-language wiring.

### 4. `vict language-validate` Doesn't Check for Missing `connectsTo` Targets
A grammar with `connectsTo: [nonexistent]` validates as `valid: true`. The validation only checks structure (required fields, duplicate names) but doesn't verify that connection targets reference types that exist within the grammar or could be cross-connected. This is probably acceptable (cross-connections come from app.yaml, not grammar.yaml), but worth noting.

### 5. `language` Detail Output Includes Cross-Connections but `brief` Doesn't
`vict language ara-app` helpfully shows `"agent (pi-chat)"` in connectsTo, but the merged `/grammar` endpoint (used by `brief`) only shows the original `connectsTo` values without cross-connection annotations. An agent relying on `brief` alone won't see cross-language connection possibilities.

---

## Cross-Language Assessment

**Verdict: Partially Working**

Cross-language flows work for graph construction and inspection:
- ✅ Adding pieces from different languages works transparently — no flags needed
- ✅ Wiring across language boundaries works — the engine treats cross-language edges like any other edge
- ✅ `vict trace` follows paths across language boundaries correctly
- ✅ `vict graph` shows the merged graph correctly
- ✅ `vict state` shows all pieces with language attribution
- ✅ Cross-connections are documented in `vict language <id>` output

But execution has a significant caveat:
- ⚠️ The pi-chat agent processor runs in offline mode when Pi SDK isn't configured, and **delivery stops at the agent node** instead of continuing to the downstream sink. This means the cross-language flow doesn't fully execute even though graph construction works perfectly.
- ⚠️ The offline/degraded state is invisible to all CLI diagnostic tools.
- ⚠️ An agent relying on CLI tools alone would believe the flow executed successfully (it reports `success: true`), when in reality the agent node silently degraded and the sink was never reached.

**The core graph composition mechanism is solid.** The issue is specific to the agent processor's offline behavior, not the multi-language architecture itself.

---

## Language Surface Assessment

**Verdict: Useful, Missing One Thing**

The `/language` surface provides valuable information that agents need:

- ✅ `vict languages` gives a clean summary of loaded languages
- ✅ `vict language <id>` gives comprehensive detail with cross-connection annotations
- ✅ `vict language-validate` correctly parses, validates, and detects collisions
- ✅ Error messages for invalid YAML are clear and specific
- ✅ Collision warnings correctly identify the existing language
- ✅ The surface is well-suited for agent-driven grammar creation workflows

**Missing:**
- ❌ **Language boot status** — there's no way to see whether each language booted successfully or is in degraded mode. A `status` field in `vict languages` (e.g., `"status": "degraded"`) or a `bootErrors` array would address this.
- ❌ **Language-specific error surfacing** — the PiService boot error is invisible via CLI. Should be available through the language surface or a dedicated health endpoint.

---

## Summary Table

| Aspect | Status | Notes |
|--------|--------|-------|
| Multi-language boot | ✅ Works | Both languages load, cross-connections registered |
| Language discovery | ✅ Works | `languages` and `language <id>` are comprehensive |
| Cross-language piece creation | ✅ Works | No special flags, seamless |
| Cross-language wiring | ✅ Works | Transparent, engine doesn't care about boundaries |
| Cross-language tracing | ✅ Works | Follows full path across languages |
| Language validation | ✅ Works | Structural validation + collision detection |
| Cross-language execution | ⚠️ Partial | Graph correct, but agent offline mode stops delivery |
| Offline detection | ❌ Gap | No CLI-visible indication of degraded language state |
| Diagnose across languages | ⚠️ Partial | Trace works, but diagnose misses offline issues |
