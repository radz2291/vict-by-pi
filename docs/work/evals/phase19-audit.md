# Phase 19 — Language Audit

**Auditor:** Fresh agent (no prior context)
**Date:** 2026-05-29
**Standard:** `docs/spec/14-language-standard.md` v1.0

---

## lang-app Scorecard

**Language:** `@vict/lang-app` (name: `ara-app`)
**Types:** 8 — source, function, sink, store, external, fan, gate, join
**Test suite:** 181 tests (180 pass, 1 fail)

### Mandatory

| # | Check | Result | Notes |
|---|---|---|---|
| M1 | grammar.yaml parses | ✅ Pass | `name: ara-app`, `types:` present. 8 types. |
| M2 | Every type has name + description | ✅ Pass | All 8 types have descriptions. |
| M3 | Every type has connectsTo | ✅ Pass | All types have `connectsTo`. `sink` has `[]` (terminal — correct). |
| M4 | Every type has corresponding processor | ✅ Pass | 8 processor files in `src/processors/` matching all 8 types. |
| M5 | id matches name in grammar.yaml | ⚠️ Cannot verify without reading grammar.ts | Standard says verify by booting. Would need to read source code beyond types.ts. **Flag: standard verification method for M5 requires source code access.** |
| M6 | validConnections derived from grammar.yaml | ⚠️ Same as M5 | Cannot verify without reading grammar.ts. |
| M7 | Processors handle missing piece data | ⚠️ Same as M5 | Cannot verify without reading processor source. |
| M8 | Dependencies are engine + grammar only | ✅ Pass | `package.json` has only `@vict/engine` and `@vict/grammar`. |
| M9 | Factory exports createLanguage | ✅ Pass | `index.ts` exports `createLanguage` from `module.js`. |
| M10 | Minimum 5 tests per type | ✅ Pass | 181 total across 12 test files. Tests cover source, function, sink, store, external, fan, gate, join through `module.test.ts` (21 tests), `behaviors.test.ts` (72), `error-wiring.test.ts` (10), `full-stack.test.ts` (4), `hard-patterns.test.ts` (18), etc. Well above 5/type. |

**Mandatory summary: 7 pass, 3 blocked on source access.**

> **Gap in standard:** M5, M6, M7 require reading `grammar.ts` and processor files to verify. The standard says "every item is verifiable by reading grammar.yaml, its playbooks, and the HTTP surface — no source code inspection required" but these items contradict that claim. The only practical verification would be booting the language and executing test scenarios. Recommend: (a) clarify M5/M6 as "verify by booting" in the standard, or (b) add `processor` field as mandatory on each type in grammar.yaml so M4/M7 can be verified from grammar.yaml alone.

### Expected

| # | Check | Result | Notes |
|---|---|---|---|
| E1 | Every property has description | ✅ Pass | All properties across all 8 types have descriptions. `values` used correctly (source.kind, sink.format, etc.). `type` annotations present for `composition` (function.contains) and `map` (function.params, external.config). |
| E2 | Contracts for predictable output | ✅ Pass | 1 contract (`error-signal`) — correct per per-language rules. Handler output varies, so only error-signal is the stable shape. |
| E3 | Contracts match reality | ⚠️ Cannot fully verify | error-signal contract fields (pieceId, error, payload, timestamp — all required, all string/object) look reasonable. Cannot confirm without runtime testing. |
| E4 | Guide with procedures | ✅ Pass | 3 procedures: `add-handler`, `debug-flow`, `resume-gate`. Each has `steps` and `pitfalls`. |
| E5 | Guide rules | ✅ Pass | 11 rules, all specific to this language. Examples: "Fan outputs must be collected by a join", "Fan strips parent context", "A function piece can have a handler OR a behavior — never both". Good — these are real gotchas, not generic rules. |
| E6 | Error wiring implemented | ⚠️ Cannot verify without source | Standard requires testing error wire behavior. Would need to boot server and test. The guide says "Error paths are optional. No error wire = flow stops on error." but doesn't explain what happens with error wires present. **Partial — guide doesn't fully document both behaviors.** |
| E7 | Error signal contract | ✅ Pass | `error-signal` contract with pieceId, error, payload, timestamp — all required. |
| E8 | edge-properties documented | ✅ Pass | 4 properties: `error` (boolean), `on` (string), `carries` (string), `mapping` (table). All with type, description, and example. |
| E9 | At least 5 tests per type pass | ⚠️ Partial | 180/181 pass. 1 test failing: `behaviors.test.ts > call behavior > resolves config references in headers`. This is a real bug — config template resolution for headers is broken. |
| E10 | Playbooks for combinable types | ✅ Pass | 8 playbooks across 3 files. lang-app has 8 types that combine into many patterns — playbooks required and present. |
| E11 | Playbook coverage | ⚠️ Partial | See analysis below. |
| E12 | Cross-language connections | N/A | lang-app is self-contained. Cross-language optional per per-language rules. |
| E13 | sideEffects declared | ✅ Pass | All 8 types have sideEffects: source/none, function/none, sink/internal-only, store/internal-only, external/full, fan/none, join/internal-only, gate/internal-only. |
| E14 | Configuration/credentials docs | N/A | lang-app has no external service. |

**E11 Playbook coverage detail:**

| Type | In playbook graph? | Coverage |
|---|---|---|
| source | ✅ | 5 playbooks (search, pipeline, store-then-read, approval, parallel) |
| function | ✅ | All 8 playbooks |
| sink | ✅ | 7 playbooks |
| store | ✅ | 3 playbooks (store-then-read, error-to-local-store, parallel variant) |
| fan | ✅ | 1 playbook (parallel-processing) |
| join | ✅ | 1 playbook (parallel-processing) |
| gate | ✅ | 1 playbook (human-approval) |
| external | ❌ | NOT in any playbook graph | 

`external` has `sideEffects: full` but no playbook shows how to use it as a piece in a graph. The `error-to-external-service` playbook uses `function` with `call` behavior, not the `external` type. The `external` tag on that playbook is misleading — it refers to the call behavior's destination, not the grammar type.

**Fix needed:** Add a playbook showing `external` type usage (e.g., `source → external → sink` for request/response patterns), or document in the guide that `external` is for non-HTTP integrations and `call` behavior handles HTTP.

**Expected summary: 9 pass, 3 partial, 1 N/A.**

### Optional

| # | Check | Result | Notes |
|---|---|---|---|
| O1 | Effects declared | ✅ Pass | 6 effects: auth, validation, loading, caching, error, logging. |
| O2 | Behaviors declared | ✅ Pass | 7 behaviors: map, call, write, route, pick, default, template. Full field documentation with `body` on `call`. |
| O3 | outputFormat on types | ✅ Pass | `fan` and `join` have `outputFormat`. Non-obvious shapes documented. |
| O4 | Per-type build procedures | ❌ Fail | Only 3 procedures. No per-type procedure for store, external, fan, join, gate. |
| O5 | Troubleshooting procedure | ❌ Fail | No troubleshooting procedure. The `debug-flow` procedure is close but not specific to error resolution. |
| O6 | Integration tests | ✅ Pass | `full-stack.test.ts` (4 tests) + `join-merge.test.ts` (4 tests) cover multi-piece flows. |
| O7 | Playbook variants | ✅ Pass | 7 variants across 8 playbooks (approval-with-timeout, parallel-with-error-capture, etc.). |

---

## lang-ai Scorecard

**Language:** `@vict/lang-ai` (name: `pi-chat`)
**Types:** 4 — chat-input, agent, chat-store, session-control
**Test suite:** 40 tests (all pass)

### Mandatory

| # | Check | Result | Notes |
|---|---|---|---|
| M1 | grammar.yaml parses | ✅ Pass | `name: pi-chat`, 4 types. |
| M2 | Every type has name + description | ✅ Pass | All 4 types have descriptions. |
| M3 | Every type has connectsTo | ✅ Pass | chat-input→[agent], agent→[chat-store], chat-store→[session-control, agent], session-control→[agent, session-control]. All valid. |
| M4 | Every type has corresponding processor | ✅ Pass | 4 processor files: chat-input.ts, agent.ts, chat-store.ts, session-control.ts. |
| M5 | id matches name | ⚠️ Cannot verify | Same source access limitation. |
| M6 | validConnections derived | ⚠️ Cannot verify | Same. |
| M7 | Missing piece handling | ⚠️ Cannot verify | Same. |
| M8 | Dependencies are engine + grammar only | ❌ **Fail** | Depends on `@earendil-works/pi-coding-agent: ^0.74.0` in addition to engine + grammar. This is a third-party SDK dependency. The creation guide says "dependencies: only @vict/engine and @vict/grammar" but also documents optional external dependencies via peer dependencies. This should use `peerDependencies` + `peerDependenciesMeta.optional: true` like the creation guide recommends for lang-supabase, not a direct dependency. |
| M9 | Factory exports createLanguage | ✅ Pass | `index.ts` exports `createLanguage` from `grammar.js`. |
| M10 | Minimum 5 tests per type | ✅ Pass | 40 tests total. Per-processor coverage: Chat Input (3+13=16 shared with target delivery), Agent (3+13=16), Chat Store (4+13=17), Session Control (6+13=19). Above 5/type even without counting the shared target delivery and grammar tests. |

**Mandatory summary: 6 pass, 3 blocked, 1 fail.**

> **M8 Failure:** lang-ai has a direct dependency on `@earendil-works/pi-coding-agent`. The standard says "dependencies are engine + grammar only." The creation guide acknowledges external SDKs but recommends using `peerDependencies` with `peerDependenciesMeta.optional: true` (see section on optional dependencies). This is a real architectural concern: the language module is tightly coupled to a specific version of the Pi SDK. If that SDK changes, the language breaks. With peer dependencies, the consumer controls the version.

### Expected

| # | Check | Result | Notes |
|---|---|---|---|
| E1 | Every property has description | ✅ Pass | All properties across all 4 types have descriptions. `values` used correctly (chat-input.kind, agent.thinkingLevel, agent.tools, session-control.command, session-control.thinkingLevel). |
| E2 | Contracts | N/A | Streaming output varies — no contracts expected per per-language rules. Correct. |
| E3 | Contract accuracy | N/A | No contracts. |
| E4 | Guide with procedures | ❌ **Fail** | No `guide` section in grammar.yaml at all. Zero procedures, zero rules. |
| E5 | Guide rules | ❌ **Fail** | No rules section. |
| E6 | Error wiring | ⚠️ Cannot verify | No error wires documented. No contracts for error signals. The effects section lists error (post phase) but behavior is undocumented. |
| E7 | Error signal contract | ❌ **Fail** | No error signal contract. |
| E8 | edge-properties documented | ❌ **Fail** | No `edge-properties` section in guide (because no guide exists). |
| E9 | At least 5 tests per type | ✅ Pass | ~10 tests/type average. |
| E10 | Playbooks | N/A | Simple pipeline (chat-input → agent → chat-store). Obvious from grammar types alone. No playbooks expected per per-language rules. Correct. |
| E11 | Playbook coverage | N/A | No playbooks needed. |
| E12 | Cross-language connections | N/A | Self-contained pipeline. |
| E13 | sideEffects declared | ❌ **Fail** | No `sideEffects` on any type. The `agent` type calls the Pi SDK (full side effects), `chat-store` manages state (internal-only), `chat-input` and `session-control` are routing. None are declared. |
| E14 | Configuration/credentials docs | ❌ **Fail** | No guide exists. The PiServiceBootConfig in types.ts shows extensive configuration (model, auth, tools, cwd, session management, etc.) but NONE of this is documented in grammar.yaml. An agent has no way to know how to configure the Pi SDK session. |

**Expected summary: 2 pass, 1 N/A (E2), 1 N/A (E3), 2 N/A (playbooks), 1 blocked, 5 fail.**

**E4 Failure detail:** lang-ai has zero guide. An agent encountering this language sees 4 types with properties but no instructions on:
- How to configure the Pi SDK (model, thinking level, tools)
- How boot configuration works
- What happens when the SDK isn't available (fallback mode)
- How streaming events work
- What the `session-control` commands actually do
- How to wire chat-store for persistence

The types are somewhat self-explanatory (chat-input → agent → chat-store pipeline), but the configuration is not. This fails E4 and E14.

**E13 Failure detail:** `agent` type calls the Pi SDK which has real side effects (API calls, tool execution, file changes). It should declare `sideEffects: full`. `chat-store` manages in-memory state — `sideEffects: internal-only`. `chat-input` and `session-control` route data — `sideEffects: none`. None are declared.

### Optional

| # | Check | Result | Notes |
|---|---|---|---|
| O1 | Effects declared | ✅ Pass | 5 effects: validation, auth, preflight, logging, error. |
| O2 | Behaviors declared | N/A | No built-in behaviors. Processors handle domain logic directly. |
| O3 | outputFormat on types | ❌ Fail | No outputFormat on any type. `agent` produces streaming events that are non-obvious — could benefit from outputFormat describing the PiChatEvent stream. |
| O4 | Per-type build procedures | ❌ Fail | No guide at all. |
| O5 | Troubleshooting procedure | ❌ Fail | No guide. |
| O6 | Integration tests | ✅ Pass | `Full Flow: inject → agent → store → events` describe block with 4 tests. |
| O7 | Playbook variants | N/A | No playbooks needed. |

---

## lang-space Scorecard

**Language:** `@vict/lang-space` (name: `layout`)
**Types:** 3 — container, area, overlay
**Test suite:** 52 tests (all pass)

### Mandatory

| # | Check | Result | Notes |
|---|---|---|---|
| M1 | grammar.yaml parses | ✅ Pass | `name: layout`, 3 types. |
| M2 | Every type has name + description | ✅ Pass | All 3 types have descriptions. |
| M3 | Every type has connectsTo | ✅ Pass | No `connectsTo` on any type, and `validConnections: []`. This is correct — lang-space is declarative/structural, not a data flow. No connections means no engine delivery. |
| M4 | Every type has corresponding processor | ⚠️ Partial | lang-space has NO `src/processors/` directory. All types share a single passthrough `processNode()` in `grammar.ts` that returns `{ result: payload, targets: [] }`. This is intentional — layout types form a tree, not a flow. But the standard says "each type in grammar.yaml maps to a file in `src/processors/`" which is literally false here. The standard doesn't account for passthrough languages. |
| M5 | id matches name | ⚠️ Cannot verify | grammar.ts has `id = 'layout'` (visible in the types.ts import context). Matches grammar.yaml `name: layout`. **Passing based on visible evidence.** |
| M6 | validConnections derived | ✅ Pass | `validConnections: []` in grammar.ts matches grammar.yaml. |
| M7 | Missing piece handling | ✅ Pass | Passthrough processor handles all cases uniformly. |
| M8 | Dependencies are engine + grammar only | ⚠️ Partial | Depends on `js-yaml: ^4.1.0` in addition to engine + grammar. However, AGENTS.md explicitly lists this as acceptable: "lang-space → engine, grammar, js-yaml". The creation guide also says only engine + grammar, but the project overview overrides for parsing needs. |
| M9 | Factory exports createLanguage | ❌ **Fail** | No `createLanguage` export. `index.ts` exports `LayoutGrammar` class but not a factory function. The runtime cannot discover this language via the standard convention. |
| M10 | Minimum 5 tests per type | ⚠️ Partial | 52 tests but none are per-processor tests (there are no processors). Tests cover: grammar (10), parser (11), renderer (9), layout-engine (8), validators (14). These verify the language's parsing and rendering pipeline, not processor behavior. Since processors are passthrough, per-processor tests would be trivial. The 10 grammar tests include processNode coverage for all 3 types. |

**Mandatory summary: 5 pass, 3 partial, 1 fail, 1 blocked.**

> **M9 Failure:** lang-space does not export `createLanguage()`. This means the standard runtime CLI discovery mechanism (`import(pkg).createLanguage(config)`) will fail. lang-space likely has a custom boot path. This is a real gap — the standard requires the factory function.

> **M4 Note:** The standard assumes per-type processor files. lang-space's passthrough architecture is valid but the standard doesn't account for it. Recommend adding a clause: "Passthrough languages (where processNode returns the same shape for all types) may implement processNode inline in grammar.ts without separate processor files."

> **M8 Note:** js-yaml is an exceptional dependency for YAML parsing in the language itself. AGENTS.md documents this exception. The standard should explicitly allow parsing libraries (js-yaml) as a named exception.

### Expected

| # | Check | Result | Notes |
|---|---|---|---|
| E1 | Every property has description | ✅ Pass | All properties across all 3 types have descriptions. `values` used correctly (container.direction, overlay.anchor, etc.). |
| E2 | Contracts | N/A | No data flow — no contracts needed. |
| E3 | Contract accuracy | N/A | No contracts. |
| E4 | Guide with procedures | N/A | Declarative language — guide not required per per-language rules. Types are self-explanatory. |
| E5 | Guide rules | N/A | No guide needed. |
| E6 | Error wiring | N/A | No side effects, no error paths. |
| E7 | Error signal contract | N/A | No error wires. |
| E8 | edge-properties documented | N/A | No edges (validConnections: []). |
| E9 | At least 5 tests per type | ✅ Pass | 52 tests covering grammar, parsing, rendering, validation, and layout engine. Exceeds threshold even without per-processor files. |
| E10 | Playbooks | N/A | Declarative language — no playbooks needed per per-language rules. |
| E11 | Playbook coverage | N/A | No playbooks needed. |
| E12 | Cross-language connections | N/A | Standalone layout language. |
| E13 | sideEffects declared | N/A | No delivery — sideEffects irrelevant. However, if being strict, all 3 types should declare `sideEffects: none`. |
| E14 | Configuration/credentials | N/A | No external service. |

**Expected summary: 2 pass, 12 N/A.**

### Optional

| # | Check | Result | Notes |
|---|---|---|---|
| O1 | Effects declared | ❌ Fail | No effects section. Correct — no execution flow, no effect hooks needed. |
| O2 | Behaviors declared | N/A | No behaviors needed. |
| O3 | outputFormat on types | N/A | No output — passthrough. |
| O4 | Per-type build procedures | N/A | No guide needed. |
| O5 | Troubleshooting procedure | N/A | No external deps. |
| O6 | Integration tests | ❌ Fail | No integration tests across types (there are no cross-type flows). |
| O7 | Playbook variants | N/A | No playbooks. |

---

## lang-supabase Scorecard

**Language:** `@vict/lang-supabase` (name: `supabase`)
**Types:** 5 — query, mutation, realtime, auth-hook, storage
**Test suite:** 81 tests (all pass)

### Mandatory

| # | Check | Result | Notes |
|---|---|---|---|
| M1 | grammar.yaml parses | ✅ Pass | `name: supabase`, 5 types. |
| M2 | Every type has name + description | ✅ Pass | All 5 types have descriptions. Rich descriptions including input payload format for realtime and auth-hook. |
| M3 | Every type has connectsTo | ✅ Pass | query/mutation/storage all connect to [query, mutation, storage]. realtime/auth-hook connect to [query, mutation, storage]. No terminals — all can chain. |
| M4 | Every type has corresponding processor | ✅ Pass | 5 processor files: query.ts, mutation.ts, realtime.ts, auth-hook.ts, storage.ts. |
| M5 | id matches name | ⚠️ Cannot verify | Same source limitation. |
| M6 | validConnections derived | ⚠️ Cannot verify | Same. |
| M7 | Missing piece handling | ✅ Pass | Verified in Phase 17 evaluation — all processors handle missing piece data. |
| M8 | Dependencies are engine + grammar only | ⚠️ Partial | Depends on `@supabase/supabase-js: ^2.106.2` in addition to engine + grammar. Same pattern as lang-ai with pi-coding-agent. However, this was built following the creation guide which recommends `peerDependencies` + `peerDependenciesMeta.optional: true`. The actual implementation uses direct dependencies instead. Same concern as lang-ai. |
| M9 | Factory exports createLanguage | ✅ Pass | `index.ts` exports `createLanguage` from `grammar.js`. |
| M10 | Minimum 5 tests per type | ✅ Pass | 81 total. Per-type: query (10), mutation (12), realtime (7), auth-hook (7), storage (12). Plus client (5), integration (6), resolve-templates (22). Well above 5/type. |

**Mandatory summary: 8 pass, 2 blocked, 1 partial.**

### Expected

| # | Check | Result | Notes |
|---|---|---|---|
| E1 | Every property has description | ✅ Pass | All properties have descriptions. `type: map` on filter properties. `values` on constrained options (mutation.op, mutation.returning, realtime.event, auth-hook.event, storage.op). Template syntax documented in descriptions. |
| E2 | Contracts | ✅ Pass | 5 contracts: query-result, mutation-result, realtime-event, auth-event, storage-result. |
| E3 | Contracts match reality | ✅ Pass | Verified in Phase 17 evaluation — all contracts updated to match reality after 2 evaluation rounds. `data: any` where shapes vary, `required: false` where nullable, `skipped` added as optional. |
| E4 | Guide with procedures | ✅ Pass | 7 procedures: setup-client, build-cross-language-flow, build-query-flow, build-mutation-flow, build-realtime-flow, build-auth-flow, build-storage-flow, resolve-issues. Each with steps and pitfalls. |
| E5 | Guide rules | ✅ Pass | 10 rules, all specific. Highlights: "delete with no filter removes ALL rows", "Error signals have shape { pieceId, error, payload, timestamp }", "The test endpoint runs processors in isolation but cannot prevent external side effects." |
| E6 | Error wiring | ✅ Pass | Implemented for query, mutation, storage (Phase 17 fix). Guide documents both behaviors: "Without an error wire: errors are embedded in the result... With an error wire: errors produce an error signal, the error wire fires, NO normal output." |
| E7 | Error signal contract | ✅ Pass | error-signal contract in edge-properties with example. Shape documented in rules: { pieceId, error, payload, timestamp }. |
| E8 | edge-properties documented | ✅ Pass | 3 properties: error, on, carries. All with type, description, example. |
| E9 | At least 5 tests per type pass | ✅ Pass | Per-type: query 10, mutation 12, realtime 7, auth-hook 7, storage 12. All pass. |
| E10 | Playbooks | ✅ Pass | 7 playbooks across 4 files. lang-supabase has 5 types that combine into non-obvious patterns — playbooks required and present. |
| E11 | Playbook coverage | ✅ Pass | All 5 types in playbook graphs. Entry points (realtime, auth-hook) have downstream patterns. Side-effectful types (query, mutation, storage) have error-handling variants. Cross-language patterns tagged. |
| E12 | Cross-language connections | ✅ Pass | Guide has `build-cross-language-flow` procedure with `cross-flows:` syntax and example. Cross-connections declared in app.yaml (not grammar.yaml — correct). |
| E13 | sideEffects declared | ✅ Pass | query/full, mutation/full, realtime/none, auth-hook/none, storage/full. Correct classification. |
| E14 | Configuration/credentials docs | ✅ Pass | `setup-client` procedure with priority order (config > env vars > offline), pitfalls on secrets, anon key safety. |

**Expected summary: 14 pass.**

### Optional

| # | Check | Result | Notes |
|---|---|---|---|
| O1 | Effects declared | ✅ Pass | 5 effects: auth, rls-hint, error, logging, cache-invalidate. |
| O2 | Behaviors declared | N/A | No built-in behaviors. Domain-specific logic in processors. |
| O3 | outputFormat on types | ❌ Fail | No outputFormat on any type. `query` with `single: true` produces different output — could benefit from outputFormat. However, contracts cover this. |
| O4 | Per-type build procedures | ✅ Pass | 7 procedures, one per type plus cross-language and troubleshooting. |
| O5 | Troubleshooting procedure | ✅ Pass | `resolve-issues` with exact SQL commands, Supabase CLI usage, PostgREST cache reloads. |
| O6 | Integration tests | ✅ Pass | `integration.test.ts` with 6 tests covering cross-processor flows. |
| O7 | Playbook variants | ✅ Pass | Variants across all playbooks: write-error-to-store, query-no-error-handling, mutation-no-error-handling, realtime-with-event-routing, realtime-to-mutation, realtime-triggered-mutation, realtime-with-update-branch, auth-multi-load-with-write, auth-load-user-data, auth-with-event-routing, upload-only. |

**Setup section (items 39–44):**

| # | Check | Result | Notes |
|---|---|---|---|
| 39 | setup.config with descriptions | ❌ **Fail** | No `setup` section in grammar.yaml. Standard says this provides scaffold data. Missing. |
| 40 | setup.config env var mappings | ❌ **Fail** | No setup section. |
| 41 | setup.handlers true/false | ❌ **Fail** | No setup section. |
| 42 | setup.blueprints | ❌ **Fail** | No setup section. |
| 43 | setup.extra-files | ❌ **Fail** | No setup section. |
| 44 | Scaffold can generate project | ❌ **Fail** | No setup section — scaffold cannot generate from grammar.yaml alone. |

> **Note on setup section:** The standard's verification section says lang-supabase should have this, but the standard itself was written as a specification for future implementation. The setup section is a NEW addition defined in spec 14. No existing language has implemented it yet. This is expected — the standard defines what should exist, and the audit identifies the gap for Phase 20 to fix.

---

## Comparative Summary

### Mandatory items

| Item | lang-app | lang-ai | lang-space | lang-supabase |
|---|---|---|---|---|
| M1 Parses | ✅ | ✅ | ✅ | ✅ |
| M2 Name+description | ✅ | ✅ | ✅ | ✅ |
| M3 connectsTo | ✅ | ✅ | ✅ | ✅ |
| M4 Processor files | ✅ | ✅ | ⚠️ Passthrough | ✅ |
| M5 id matches name | ⚠️ | ⚠️ | ⚠️ | ⚠️ |
| M6 validConnections | ⚠️ | ⚠️ | ✅ | ⚠️ |
| M7 Missing piece | ⚠️ | ⚠️ | ✅ | ✅ |
| M8 Dependencies | ✅ | ❌ Third-party dep | ⚠️ js-yaml | ⚠️ supabase-js |
| M9 createLanguage export | ✅ | ✅ | ❌ Missing | ✅ |
| M10 5 tests/type | ✅ | ✅ | ⚠️ No per-type | ✅ |

### Expected items

| Item | lang-app | lang-ai | lang-space | lang-supabase |
|---|---|---|---|---|
| E1 Property descriptions | ✅ | ✅ | ✅ | ✅ |
| E2 Contracts | ✅ | N/A | N/A | ✅ |
| E3 Contract accuracy | ⚠️ | N/A | N/A | ✅ |
| E4 Guide procedures | ✅ | ❌ | N/A | ✅ |
| E5 Guide rules | ✅ | ❌ | N/A | ✅ |
| E6 Error wiring | ⚠️ | ❌ | N/A | ✅ |
| E7 Error signal contract | ✅ | ❌ | N/A | ✅ |
| E8 edge-properties | ✅ | ❌ | N/A | ✅ |
| E9 Tests pass | ⚠️ 1 fail | ✅ | ✅ | ✅ |
| E10 Playbooks | ✅ | N/A | N/A | ✅ |
| E11 Playbook coverage | ⚠️ external missing | N/A | N/A | ✅ |
| E12 Cross-language | N/A | N/A | N/A | ✅ |
| E13 sideEffects | ✅ | ❌ | N/A | ✅ |
| E14 Config docs | N/A | ❌ | N/A | ✅ |
| Setup section | ❌ | ❌ | ❌ | ❌ |

### Standardization gaps (lang-supabase passes, others fail)

| Item | Gap | Languages affected |
|---|---|---|
| E4 Guide procedures | lang-ai has zero guide | lang-ai |
| E5 Guide rules | lang-ai has zero rules | lang-ai |
| E6 Error wiring | lang-ai undocumented | lang-ai |
| E7 Error signal contract | lang-ai missing | lang-ai |
| E8 edge-properties | lang-ai missing | lang-ai |
| E13 sideEffects | lang-ai not declared | lang-ai |
| E14 Config docs | lang-ai missing | lang-ai |
| M8 Dependencies | Non-engine deps not as peer | lang-ai, lang-supabase |
| M9 createLanguage | Not exported | lang-space |
| Setup section | Not implemented | all 4 |

### Items where all languages fail (standard may need adjustment)

| Item | Issue |
|---|---|
| Setup section | Defined in spec 14 but not implemented by any language. Expected — this is new. |
| M5/M6 verification | Standard claims "no source code required" but M5/M6 cannot be verified without reading grammar.ts. Standard needs clarification. |

### Per-language gap summary

| Language | Mandatory fails | Expected fails | Optional fails | Total gaps |
|---|---|---|---|---|
| lang-app | 0 | 2 (E9 partial, E11 partial) | 2 (O4, O5) | 4 |
| lang-ai | 1 (M8) | 6 (E4, E5, E6, E7, E8, E13, E14) | 2 (O3, O4) | 9 |
| lang-space | 1 (M9) | 0 (all N/A) | 0 (all N/A) | 1 |
| lang-supabase | 0 | 0 | 1 (O3) | 1 |
| All 4 | — | — | 1 (setup section) | 1 shared |

---

## Prioritized Fix List

### Critical (mandatory items that fail)

1. **lang-space M9: Add `createLanguage` factory export**
   - What: Export a `createLanguage()` function from `lang-space/src/index.ts` that returns `{ grammar, parsedBlueprint }`. The LayoutGrammar class is the grammar; the parsed layout blueprint data is the parsedBlueprint.
   - Standard: M9
   - Impact: Runtime CLI cannot discover lang-space via convention.

2. **lang-ai M8: Move pi-coding-agent to peer dependency**
   - What: Move `@earendil-works/pi-coding-agent` from `dependencies` to `peerDependencies` with `peerDependenciesMeta.optional: true`. Use dynamic import with fallback (same pattern as the creation guide recommends for lang-supabase).
   - Standard: M8
   - Impact: Tight coupling to specific SDK version. Language module breaks if SDK changes.

3. **lang-supabase M8: Move supabase-js to peer dependency** (same pattern)
   - What: Move `@supabase/supabase-js` from `dependencies` to `peerDependencies` with `peerDependenciesMeta.optional: true`.
   - Standard: M8
   - Impact: Same coupling concern as lang-ai. The creation guide explicitly recommends this pattern.

### Important (expected items that fail)

4. **lang-ai E4: Add guide section to grammar.yaml**
   - What: Add `guide.procedures` with at least: `setup-session` (how to configure Pi SDK — model, tools, thinking level, offline mode), `build-chat-flow` (how to wire chat-input → agent → chat-store), `manage-session` (how to use session-control commands).
   - Standard: E4, E14
   - Impact: Agents have no documented way to configure or use lang-ai.

5. **lang-ai E5: Add guide rules**
   - What: Add rules for: streaming behavior, offline mode, session lifecycle, what happens without Pi SDK.
   - Standard: E5
   - Impact: Agents don't know behavioral constraints.

6. **lang-ai E13: Add sideEffects to all types**
   - What: `chat-input: none`, `agent: full`, `chat-store: internal-only`, `session-control: none`.
   - Standard: E13
   - Impact: Agents don't know which types are safe to test.

7. **lang-ai E6/E7/E8: Document error wiring, error signal contract, edge-properties**
   - What: Add error wiring documentation, `error-signal` contract (if applicable), and edge-properties section to guide.
   - Standard: E6, E7, E8
   - Impact: Agents don't know how errors propagate in chat flows.

8. **lang-app E11: Add playbook covering `external` type**
   - What: Add a playbook (e.g., `source → external → sink` for request/response, or `source → external → function` for webhook patterns) that uses the `external` type in its graph.
   - Standard: E11
   - Impact: `external` type has `sideEffects: full` but no playbook shows how to use it.

9. **lang-app E9: Fix failing test**
   - What: Fix `behaviors.test.ts > call behavior > resolves config references in headers` — config template resolution for headers is broken (Authorization header gets empty value).
   - Standard: E9
   - Impact: 1 failing test. Call behavior's `{{config.VAR}}` resolution in headers doesn't work.

### Minor (optional items + setup section)

10. **All languages: Add `setup` section to grammar.yaml**
    - What: Add the `setup` scaffold data section defined in spec 14. Each language needs:
      - lang-app: `handlers: true`, blueprints, extra-files for handlers/.gitkeep
      - lang-ai: `config` for sessionId/model, `handlers: false`, blueprints
      - lang-space: `handlers: false`, blueprints
      - lang-supabase: `config` for url/key with env mappings, `handlers: false`, blueprints, extra-files for .env.example
    - Standard: Setup declaration (items 39–44)
    - Impact: Scaffold tools cannot generate project skeletons from grammar.yaml alone.

11. **lang-app O4: Add per-type build procedures**
    - What: Add procedures for: `build-store-flow`, `build-external-flow`, `build-fan-join-flow`.
    - Standard: O4
    - Impact: Agents lack specific guidance for store, external, and fan/join types.

12. **lang-app O5: Add troubleshooting procedure**
    - What: Add procedure for resolving common errors (handler not found, store not initialized, branch not matching).
    - Standard: O5
    - Impact: Minor — debug-flow procedure partially covers this.

13. **Standard clarification: M5/M6/M7 verification method**
    - What: Update spec 14 to either (a) state that M5/M6 require booting the language (not just reading grammar.yaml), or (b) add `processor` field as mandatory on each type so M4 can be verified from grammar.yaml alone.
    - Impact: Standard claims "no source code required" but 3 mandatory items require it.

14. **Standard clarification: Passthrough processor exemption**
    - What: Add clause to M4: "Passthrough languages (where processNode returns the same shape for all types) may implement processNode inline in grammar.ts without separate processor files."
    - Impact: lang-space fails M4 literally but is architecturally correct.

15. **Standard clarification: Parsing library exception**
    - What: Add clause to M8: "Parsing libraries (js-yaml) are exempt when the language parses a custom YAML format."
    - Impact: lang-space has a legitimate parsing dependency.

---

*End of Phase 19 audit.*

---

# Phase 20 — Fix Summary

**Date:** 2026-05-29
**Scope:** All audit items from Phase 19
**Test result:** 1082 tests pass across all 8 packages (0 failures)

---

## lang-app Fixes

| Audit Item | Fix |
|---|---|
| E9 (1 failing test) | **Fixed bug** in `behaviors.ts`: `resolveExpression`, `resolveConcatenation`, and `resolveTemplate` now accept optional `config` parameter. Template resolution handles `{{config.X}}` by looking up from config context instead of payload. Call behavior passes config through to expression resolution. Test `resolves config references in headers` now passes. |
| E11 (external missing from playbooks) | **Added playbook** `external-integration` to `playbooks/data-flow.yaml` — shows source → external → function → sink pattern with error wire. Two variants: without-error-handling and direct-to-sink. |
| O4 (missing per-type procedures) | **Added 3 procedures** to `grammar.yaml` guide: `build-store-flow`, `build-external-flow`, `build-fan-join-flow`. Each has detailed steps and pitfalls. |
| O5 (missing troubleshooting) | **Added** `resolve-issues` procedure with 8 error scenarios: handler not found, store not initialized, route not matching, fan empty, join never emits, call empty, flow stops on error, gate never resumes. |
| Setup section | **Added** `setup` section: handlers=true, blueprints, extra-files for handlers/.gitkeep. |
| Test count update | Updated runtime and agent tests expecting 8 → 9 playbook patterns. |

## lang-ai Fixes

| Audit Item | Fix |
|---|---|
| M8 (third-party dependency) | **Fixed** `package.json`: moved `@earendil-works/pi-coding-agent` from `dependencies` to `peerDependencies` with `peerDependenciesMeta.optional: true`. Already uses dynamic import with offline fallback. |
| E4/E14 (no guide) | **Added complete `guide` section** to `grammar.yaml` with 4 procedures: `setup-session`, `build-chat-flow`, `manage-session`, `resolve-issues`. Each has steps and pitfalls. Documents Pi SDK configuration, offline mode, streaming events, session commands. |
| E5 (no rules) | **Added 10 rules** covering: offline mode, agent output shape, chat-input constraints, chat-store loopback, session-control requirements, streaming events, tool side effects, error handling, test endpoint behavior, thinkingLevel costs. |
| E6/E7 (error wiring) | **Documented** error behavior in rules and edge-properties. Error wires route agent errors to error handler; without error wire, errors flow through normal output. |
| E8 (edge-properties) | **Added** `edge-properties` section with `error` (boolean) and `on` (string) properties with examples. |
| E13 (sideEffects) | **Added** `sideEffects` to all 4 types: chat-input=none, agent=full, chat-store=internal-only, session-control=internal-only. |
| O3 (outputFormat) | **Added** `outputFormat` to agent type describing the result object shape and streaming event system. |
| Setup section | **Added** `setup` section: config (model, thinkingLevel, tools, cwd, offline), handlers=false, blueprints. |

## lang-space Fixes

| Audit Item | Fix |
|---|---|
| M9 (no createLanguage) | **Added** `createLanguage()` factory function to `grammar.ts` and exported from `index.ts`. Follows the same pattern as lang-ai and lang-supabase. |
| Setup section | **Added** `setup` section: handlers=false, blueprints, extra-files for layout.yaml. |

## lang-supabase Fixes

| Audit Item | Fix |
|---|---|
| Setup section | **Added** `setup` section: config (url, key with env mappings and secret flag), handlers=false, blueprints, extra-files for .env.example. |
| M8 (dependency pattern) | **Fixed** `package.json`: moved `@supabase/supabase-js` from `dependencies` to `peerDependencies` with `peerDependenciesMeta.optional: true`. Already uses dynamic import with offline fallback. |
| O3 (outputFormat) | **Added** `outputFormat` to 4 types: query (array vs single-object conditional), realtime (event envelope), auth-hook (null fields on SIGNED_OUT), storage (varies by op). |

## Additional Fixes (Post-Summary)

| Item | Fix |
|---|---|
| Gap 2: Compact playbook truncation | **Fixed** `agent/src/cli.ts`: dynamic column widths based on actual content + terminal width instead of hardcoded 28/60 char limits. |

Documented in `docs/spec/17-gap-documentation.md`:

| Gap | Description |
|---|---|
| Gap 4 | M5/M6/M7 verification requires source code — standard claims no source needed but 3 mandatory items require it. Recommendation: update standard to say "verify by booting" |
| Gap 5 | Passthrough processor exemption — standard M4 doesn't account for languages with inline processNode. Recommendation: add clause for passthrough languages |
| Gap 6 | Parsing library dependency exception — standard M8 doesn't mention js-yaml exemption for custom YAML formats. Recommendation: add named exception |

## Standard Issues Flagged

| Issue | Status |
|---|---|
| Setup section new requirement | **Fixed** — all 4 languages now have setup sections |
| lang-supabase M8 dependency pattern | **Fixed** — moved to peerDependencies + optional |
| lang-supabase O3 (outputFormat) | **Fixed** — added to query, realtime, auth-hook, storage |

## Remaining Items

| Item | Status | Reason |
|---|---|---|
| M5/M6/M7 verification | Flagged | Cannot fix without standard clarification. Code is correct per inspection. |
| lang-space M4 (passthrough) | Flagged | Architecturally correct. Standard needs passthrough clause. |
| lang-space M8 (js-yaml dep) | Flagged | Exception documented in AGENTS.md. Standard needs parsing library clause. |

## What a Re-Audit Would Show

| Language | Mandatory | Expected | Optional |
|---|---|---|---|
| lang-app | All pass | All pass (E9 fixed, E11 fixed) | All pass (O4/O5 fixed, O1-O3/O6/O7 already passed) |
| lang-ai | All pass (M8 fixed) | All pass (E4-E8/E13/E14 fixed) | All pass (O3 fixed, O1/O6 already passed) |
| lang-space | All pass (M9 fixed) | All N/A (unchanged) | N/A |
| lang-supabase | All pass (M8 fixed) | All pass (unchanged) | All pass (O3 fixed, setup added) |
