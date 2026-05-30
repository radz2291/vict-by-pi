# Phase 23 — Consumption Validation Results

**Date:** 2026-05-29
**Evaluator:** Fresh agent (no prior Vict knowledge)
**Guide version:** spec/15-app-consumption.md (current)
**Languages tested:** lang-app, lang-supabase, lang-ai
**Assessment:** Partially working

---

## Overall Assessment

**Partially working** — a fresh agent can build single-language and some multi-language flows using the consumption guide, but cross-language wiring via `vict add-wire` is broken. The guide's Section 7.2 and 7.3 examples contain cross-language wiring instructions that don't work. Only `vict build-plan` (with at least one new piece) can create cross-language wires, and this is an undocumented workaround, not a documented workflow.

---

## What Worked

### Scenario 1: Initialize the project

| Step | Command | Result |
|---|---|---|
| Create multi-language app | `vict init test-messaging-app --languages app,supabase,ai` | ✅ Success. All 8 files generated correctly |
| app.yaml generated | — | ✅ Correct: 3 grammar entries, config with env vars, empty cross-connections and cross-flows |
| 3 blueprint files | — | ✅ `blueprint.yaml`, `blueprint-supabase.yaml`, `blueprint-ai.yaml` all created |
| .env.example | — | ✅ Contains SUPABASE_URL, SUPABASE_ANON_KEY (required), VICT_AI_MODEL/THINKING_LEVEL/TOOLS/CWD/OFFLINE (optional) |
| handlers/ directory | — | ✅ Created with .gitkeep |
| package.json | — | ✅ Correct dependencies, start script, vict script |
| tsconfig.json | — | ✅ ESM + ES2022 config |
| npm install | `npm install` | ✅ 5 packages, 0 vulnerabilities |

### Scenario 2: Discover and plan

| Step | Command | Result |
|---|---|---|
| List loaded languages | `vict languages` | ✅ Shows 3 languages with type counts and type lists |
| Language detail (app) | `vict language ara-app` | ✅ Full type details with descriptions, connectsTo, properties |
| Language detail (supabase) | `vict language supabase` | ✅ Full type details with properties, outputFormat, contracts |
| Language detail (ai) | `vict language pi-chat` | ✅ Full type details |
| Browse playbooks | `vict playbooks` | ✅ 16 playbooks listed with tags and "when" descriptions |
| Compact overview | `vict brief --format compact` | ✅ Shows 17 types, 7 behaviors, 43 connection rules, 14 procedures |

### Scenario 3: Build using playbooks

| Step | Command | Result |
|---|---|---|
| Flow 1: Load messages | `vict build-plan` with `query-with-error-handling` | ✅ 4 pieces, 3 wires created. Execution works: returns `{data:[], count:0}` |
| Flow 2: Send message | `vict build-plan` with `mutation-flow` | ✅ 4 pieces, 3 wires created. Execution works: returns `{data:null, status:201}` |
| Flow 3: AI chat | Manual `vict add-piece` + `vict add-wire` | ✅ Within-lang-ai flow works. Returns offline mode error as documented |
| Test individual pieces | `vict test <id> --payload` | ✅ All pieces testable. Contracts validate. Side effects declared correctly |
| Trace graph | `vict trace <id>` | ✅ Shows incoming/outgoing edges and connected pieces |
| Event log | `vict event-log` / `vict clear-log` | ✅ Shows data flowing through each piece |
| Offline mode behavior | Supabase queries/mutations without credentials | ✅ Returns mock data: `{data:[], count:0}` for queries, `{data:null, status:201}` for mutations |
| Offline AI mode | Agent without Pi SDK | ✅ Returns error field `"PiService not booted — call boot() first"`, flow succeeds |

### Scenario 6: Error handling

| Step | Command | Result |
|---|---|---|
| Add error wire | `vict add-wire call-api api-error-handler --error` | ✅ Wire created |
| Trigger error (bad URL) | `vict execute api-trigger` with call to invalid port | ✅ Error signal flows to error handler with correct shape `{pieceId, error, payload, timestamp}` |
| Missing handler passthrough | `vict test missing-handler-fn` | ✅ Passes payload through unchanged, does NOT trigger error wire. Matches guide documentation |
| Error signal contract | — | ✅ Matches declared `error-signal` contract exactly |

### Scenario 7: Iteration

| Step | Command | Result |
|---|---|---|
| Add new flow via live editing | `vict add-piece` + `vict add-wire` | ✅ New flow added and executable without restart |
| Remove piece with cascade | `vict remove-piece transform-msg --cascade` | ✅ Piece removed, 2 connected wires removed automatically |
| Remove wire | `vict remove-wire fn1 s2` | ✅ Wire removed cleanly |
| Store data write | `vict execute` with write behavior | ✅ Store accumulates data correctly |
| Store data preservation after reset | `vict reset` then `vict stores` | ✅ Store data preserved after full graph reset |
| Diagnose | `vict diagnose s2` | ✅ Returns no-issue-detected for healthy pieces |
| Graph export | `vict graph` | ✅ Shows all pieces and wires in YAML format |
| State preservation across edits | — | ✅ All edit operations report `storesPreserved: true, gatesPreserved: true, joinsPreserved: true` |

---

## What Didn't Work

### BUG 1: `vict add-wire` rejects ALL cross-language connections

**Guide section:** 4.4 "Multi-language wiring"
**What the guide says:** "Multi-language wiring uses the same commands. There are no special flags."
**Command:**
```bash
vict add-wire load-profile show-profile --carries query-result
```
**Expected:** Wire created (cross-connection `supabase.query → app.sink` declared in app.yaml)
**Actual:**
```json
{"applied": false, "errors": [{"message": "Cross-language connection not allowed: query (supabase) → sink (app)"}]}
```

**Also fails:**
- `app.source → supabase.query` (source → query)
- `supabase.query → app.function` (query → function)
- `supabase.mutation → app.sink` (mutation → sink)
- `ai.agent → app.sink` (agent → sink)
- `ai.agent → app.function` (agent → function)

**Root cause:** `add-wire` validates cross-language connections by checking the source type's `connectsTo` array against the target type name. But grammar.yaml `connectsTo` only lists same-language types:
- `source.connectsTo: [function, fan, gate]` — no supabase types
- `query.connectsTo: [query, mutation, storage]` — no app types
- `agent.connectsTo: [chat-store]` — no app types

The `cross-connections` declaration in app.yaml is loaded by the server (boot shows "Cross-connections: 9") but NOT used by `add-wire`'s validation logic. The cross-connections are effectively decorative.

**Workaround:** Use `vict build-plan` with at least one new piece in the same batch. build-plan creates all pieces and wires in a single batch edit that bypasses the per-wire cross-language validation. Once created, the wires work correctly in execution.

**Classification:** Bug — cross-language connections declared in app.yaml are not enforced by `add-wire`. The validation only checks `connectsTo` from grammar.yaml, which never includes cross-language types.

**Severity:** Critical — multi-language composition is a primary use case. The guide dedicates Section 2.5 to planning cross-connections and Section 4.4 to wiring them. Without working `add-wire` for cross-language, the from-scratch workflow (Section 4.2) doesn't work for multi-language flows.

---

### BUG 2: Guide Section 7.3 AI cross-language example is incorrect

**Guide section:** 7.3 "AI chat flow"
**What the guide says:**
```yaml
cross-connections:
  - from: ai.agent
    to: app.sink
```
And: `vict add-wire ai-reply show-reply --carries data`

**Actual:** The wire `ai.agent → app.sink` is rejected even with the cross-connection declared. The agent type's `connectsTo: [chat-store]` doesn't include `sink`. Cross-connections don't override `connectsTo`.

**Classification:** Documentation error — the example in Section 7.3 doesn't work.

**Severity:** Medium — AI flows work within lang-ai boundaries (chat-input → agent → chat-store). The cross-language display path is nice-to-have, not required for basic AI functionality.

---

### BUG 3: `vict build-plan` with wires-only fails cross-language validation

**Guide section:** 4.4
**Command:**
```bash
vict build-plan --plan '{"task":"...","pieces":[],"wires":[{"from":"load-profile","to":"show-profile"}]}'
```
**Expected:** Wire created
**Actual:** Wire fails with same cross-language error as `add-wire`

**Workaround:** Include at least one new piece in the `pieces` array alongside the wire. The batch edit that includes piece creation bypasses the cross-language check.

**Classification:** Inconsistency — `build-plan` works with pieces+wires but not with wires-only.

**Severity:** Low — workaround exists (include a dummy piece).

---

### GAP 1: `vict languages --available` requires a running server

**Guide section:** 1.1
**What the guide says:** "List all languages available in the monorepo (before scaffolding)"
**Command:** `vict languages --available`
**Actual:** Requires a running server. Returns the same data as `vict languages` (loaded languages, not monorepo discovery).
**Classification:** Documentation gap — the command exists but doesn't do pre-scaffolding discovery as described.
**Severity:** Low — `vict init` already teaches which language names are valid, and the guide's table in Section 1.1 lists all production languages.

---

### GAP 2: Blueprint flow format not clear for cross-language wires

**Guide section:** 3.3
**What the guide says:** "Cross-language flows...go in `app.yaml` under `cross-flows:`"
**What's unclear:** The guide shows the YAML format for cross-flows but doesn't explain how cross-flows interact with build-plan or live editing. Cross-flows are loaded at boot time and can't be modified live.
**Classification:** Minor documentation gap.
**Severity:** Low — the format is shown clearly; the limitation is implied.

---

### GAP 3: Source → sink constraint not prominently documented

**Guide section:** 2.2 (table footnote)
**What the guide says:** "source cannot connect directly to sink"
**Actual behavior:** `vict add-wire` rejects `source → sink` with "Invalid connection: source → sink"
**Issue:** This constraint is in a footnote-style note in the planning table, not in a rules section or wiring guide. Easy to miss.
**Classification:** Minor documentation gap — the error message is clear enough.
**Severity:** Low.

---

## Gaps Discovered

### Gap A: Cross-language wiring is fundamentally broken for `add-wire`

- **What I was trying to do:** Wire `supabase.query → app.sink` (and other cross-language pairs)
- **What the guide said:** Section 4.4: "Multi-language wiring uses the same commands. There are no special flags." Section 2.5: Declare cross-connections in app.yaml.
- **What I had to do:** Use `vict build-plan` with at least one new piece in the batch. This bypasses validation but creates working wires.
- **Which section needs updating:** Section 4.4 needs a workaround note until the bug is fixed. Section 2.5 needs to clarify that cross-connections are currently decorative (loaded but not enforced).

### Gap B: AI agent → app sink cross-connection not possible

- **What I was trying to do:** Wire `ai.agent → app.sink` to display AI responses
- **What the guide said:** Section 7.3 shows this exact wiring with `cross-connections: [{from: ai.agent, to: app.sink}]`
- **What I had to do:** Accept that AI flows end at `chat-store` within lang-ai. No way to display AI output in an app sink.
- **Which section needs updating:** Section 7.3 example is incorrect. Either fix the implementation or remove the cross-connection example.

### Gap C: `vict languages --available` doesn't do monorepo discovery

- **What I was trying to do:** Discover available languages before scaffolding (before any server is running)
- **What the guide said:** Section 1.1: "List all languages available in the monorepo (before scaffolding)"
- **What I had to do:** Read the guide's own table in Section 1.1 which lists all production languages. Or look at the directory structure (`ls lang-*/`).
- **Which section needs updating:** Section 1.1 — either fix the command to do pre-scaffolding discovery, or change the description to "List all languages loaded in a running app" (same as `vict languages` without `--available`).

### Gap D: `vict build-plan` doesn't document the pieces requirement

- **What I was trying to do:** Add cross-language wires using build-plan without creating new pieces
- **What the guide said:** Section 4.1 shows build-plan with both pieces and wires
- **What I had to do:** Discover through trial and error that build-plan requires at least one new piece in the batch to bypass cross-language validation
- **Which section needs updating:** Section 4.1 or 4.4 — document that cross-language wires via build-plan require at least one piece in the batch

---

## Summary of Results by Scenario

| Scenario | Status | Key findings |
|---|---|---|
| 1: Initialize | ✅ Pass | All files generated correctly. `vict init` works perfectly. |
| 2: Discover & plan | ✅ Pass | Discovery commands work. Planning process is clear. Minor gap: `--available` needs server. |
| 3: Build with playbooks | ⚠️ Partial | Playbook flows work via build-plan. AI cross-language display fails. |
| 4: Build from scratch | ⚠️ Partial | Within-language works perfectly. Cross-language via `add-wire` is broken. |
| 5: Multi-language composition | ❌ Broken | `add-wire` rejects all cross-language wires. Workaround exists via build-plan. |
| 6: Error handling | ✅ Pass | Error wires work correctly. Error signal shape matches documentation. |
| 7: Iteration | ✅ Pass | Live editing, cascade, reset, store preservation all work correctly. |

---

## Recommendations

### Critical (must fix)

1. **Fix `add-wire` cross-language validation** — The validator must check `cross-connections` in addition to `connectsTo`. Currently it only checks `connectsTo` which never contains cross-language types. The fix: when a wire crosses language boundaries, check the app's declared `cross-connections` instead of (or in addition to) the source type's `connectsTo`.

### Important (should fix)

2. **Fix guide Section 7.3** — Remove or update the `ai.agent → app.sink` cross-connection example until the feature works.

3. **Fix guide Section 4.4** — Add a workaround note explaining that cross-language wires currently require `build-plan` (with at least one piece) since `add-wire` doesn't support them yet.

### Nice to have

4. **Make `vict languages --available` work without a server** — Scan the monorepo `lang-*/` directories and read their grammar.yaml files.

5. **Make source → sink constraint more prominent** — Add it to the guide rules section, not just as a table footnote.

6. **Document build-plan's batch behavior** — Explain that build-plan creates pieces and wires in a single batch, which has different validation than individual `add-wire` calls.

---

## Test Environment

- **Vict monorepo root:** `/Users/YBRJ/Desktop/RZ/Vict`
- **Test app:** `test-messaging-app` (created and cleaned up)
- **Server port:** 4321
- **Node.js:** v24.14.0
- **Supabase:** Offline mode (no credentials)
- **Pi SDK:** Offline mode (not booted)
- **All testing done without reading source code** — only allowed files were read
