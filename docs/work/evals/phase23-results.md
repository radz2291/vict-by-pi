# Phase 23 — Consumption Validation Results

**Date:** 2026-05-29
**Agent:** Fresh agent (no prior Vict knowledge)
**Guide:** `docs/spec/15-app-consumption.md` v1.0
**Languages:** app, supabase, ai (three-language app)

---

## What Worked

### Scenario 1: Initialize the project

| Step | Command | Result |
|---|---|---|
| Scaffold project | `npx tsx agent/src/cli.ts init test-app --languages app,supabase,ai` | ✅ Success. Generated 8 files. |
| Generated app.yaml | Merged from 3 languages with correct grammar entries, blueprint mappings, config sections | ✅ Matches Section 3.3 exactly |
| Generated .env.example | Contains SUPABASE_URL, SUPABASE_ANON_KEY, and ai config vars | ✅ Correct |
| Generated handlers/ | Created with .gitkeep | ✅ Correct |
| Generated blueprint files | blueprint.yaml, blueprint-supabase.yaml, blueprint-ai.yaml — one per language | ✅ Correct |
| Generated package.json | Correct dependencies via file: links | ✅ Correct |
| npm install | Installed without errors | ✅ Correct |
| Server boot | Booted with 3 languages, 17 types, 16 playbooks | ✅ Correct |

### Scenario 2: Discover and plan

| Step | Command | Result |
|---|---|---|
| List languages | `vict languages` | ✅ Shows ara-app (8 types), supabase (5 types), pi-chat (4 types) |
| Language detail | `vict language supabase` | ✅ Full detail: types, connections, contracts, guide procedures, rules, edge-properties |
| App brief | `vict brief --format compact` | ✅ 17 types, 7 behaviors, 43 connection rules, 22 guide rules, 14 procedures |
| Browse playbooks | `vict playbooks` | ✅ 16 playbooks with names, tags, when descriptions |
| Read playbook detail | `vict playbook query-with-error-handling` | ✅ Full playbook with graph, choices, variants, reasoning |
| Plan using guide | Section 2.2 type mapping table | ✅ Every human step maps to a concrete type |

### Scenario 3: Build using playbooks

| Step | Command | Result |
|---|---|---|
| Build load-messages flow | `vict build-plan` with query-with-error-handling playbook | ✅ All 4 pieces + 3 wires applied |
| Execute load-messages | `vict execute search-msgs --payload '{"conversation_id":"conv-1"}'` | ✅ Data flows through source → query → sink. Offline returns `data: [], count: 0` |
| Build send-message flow | `vict build-plan` with mutation-flow playbook | ✅ All 4 pieces + 3 wires applied |
| Execute send-message | `vict execute send-msg-input --payload '{"text":"Hello World"}'` | ✅ Mutation returns `status: 201` |
| Build AI flow from scratch | `vict add-piece` + `vict add-wire` (no AI playbook exists) | ✅ Works in offline mode with error field |
| Event log | `vict clear-log` → `vict execute` → `vict event-log` | ✅ Shows every node-processed and flow-done event |

### Scenario 4: Build from scratch

| Step | Command | Result |
|---|---|---|
| Add auth-hook piece | `vict add-piece on-sign-in auth-hook --property event=SIGNED_IN` | ✅ |
| Add query piece | `vict add-piece load-profile query --property table=profiles ...` | ✅ |
| Add function with behavior | `vict add-piece format-profile function --behavior '...'` | ✅ |
| Wire pieces | `vict add-wire` with `--on`, `--carries` | ✅ |
| Trace flow | `vict trace on-sign-in` | ✅ Shows all pieces and edges in neighborhood |
| Execute | `vict execute on-sign-in --payload '...'` | ✅ Data flows auth-hook → query → function → sink |

### Scenario 5: Multi-language composition

| Step | Command | Result |
|---|---|---|
| app.source → supabase.query wire | `vict add-wire cross-source cross-query` | ✅ Cross-language wire accepted (declared in cross-connections) |
| supabase.query → app.function wire | `vict add-wire cross-query cross-transform` | ✅ Cross-language wire accepted |
| Execute cross-language flow 1 | `vict execute cross-source --payload '{"user_id":"u1"}'` | ✅ Data crosses app → supabase → app boundaries |
| ai.chat-input → ai.agent → app.sink | Built with correct cross-connections | ✅ Data crosses ai → app boundaries |

### Scenario 7: Iterate on a running app

| Step | Command | Result |
|---|---|---|
| Live add pieces | `vict add-piece` on running server | ✅ Pieces added immediately |
| Live add wires | `vict add-wire` on running server | ✅ Wires added immediately |
| Execute to populate store | `vict execute iter-src --payload '{"text":"Hello"}'` | ✅ Store populated: `[{"text":"Hello"}]` |
| Remove with cascade | `vict remove-piece new-fn --cascade` | ✅ Piece + 2 connected wires removed |
| Store preserved after edits | `vict stores` after removal | ✅ Store still has `[{"text":"Hello"}]` |
| Reset graph | `vict reset` | ✅ All 6 nodes, 1 edge removed. Stores cleared. |

---

## What Didn't Work

### 1. `vict` CLI path resolution

- **Section:** All (general CLI usage)
- **Command:** `vict languages` (from test-app directory)
- **Expected:** CLI connects to running server on port 4321
- **Actual:** `ERR_MODULE_NOT_FOUND` — the CLI resolves paths relative to CWD
- **Workaround:** Must run from Vict root as `npx tsx agent/src/cli.ts`
- **Classification:** Documentation gap — the guide shows `vict languages` as a bare command but doesn't explain how to invoke the CLI. A fresh agent doesn't know `vict` maps to `npx tsx agent/src/cli.ts`.

### 2. `--on` edge property not persisted in graph/trace output

- **Section:** 4.4, 5.4
- **Command:** `vict add-wire on-sign-in load-profile --on SIGNED_IN`
- **Expected:** The `on` property appears in trace and graph output
- **Actual:** Trace shows `"on": null`, graph YAML shows no `on` property
- **Workaround:** The processor-level filtering still works (auth-hook skips non-matching events), but the engine-level `on` edge property is lost
- **Classification:** Bug — the `--on` flag is accepted by `add-wire` but not persisted in edge properties. However, the processor-level event matching compensates for auth-hook/realtime types.

### 3. Map behavior template variables not resolved

- **Section:** 4.2, 4.3
- **Command:** `vict add-piece cross-transform function --behavior '{"type":"map","fields":{"mapping":{"messageCount":"{{count}}"}}}'`
- **Expected:** `{{count}}` resolves to the actual value (0)
- **Actual:** Output contains literal string `"{{count}}"` — templates are not resolved
- **Classification:** Documentation gap or bug — the guide shows `{{field}}` syntax in map behavior examples (e.g., `"{{error}}"` in error handlers) but the templates are not resolved at runtime. Either the syntax is wrong, or template resolution is not implemented for map behaviors. The consumption guide should clarify what template syntax works and where.

### 4. Error handling not triggerable in offline mode

- **Section:** 4.5
- **Command:** Query for `non_existent_table` in offline mode
- **Expected:** Error signal reaches error handler
- **Actual:** Offline mode returns `data: [], count: 0` — no error
- **Classification:** Expected behavior but undocumented limitation — the guide says "without credentials, offline mode returns mock data" but doesn't mention that errors cannot be triggered in offline mode. The error handling section should note this.

### 5. AI cross-connection requires chat-input, not direct source→agent

- **Section:** 4.4
- **Command:** `vict add-wire ai-source ai-agent` (source → agent)
- **Actual:** `"Cross-language connection not allowed: source (app) → agent (ai)"`
- **Classification:** Minor documentation gap — the guide's example in Section 7.2 shows wiring `source → mutation` (cross-language), which works. But for AI flows, you must use `chat-input` as the entry point, not `source`. The guide doesn't explicitly state this constraint. The `vict language pi-chat` output does show that `chat-input` connects to `agent`, which is discoverable, but the consumption guide's multi-language example doesn't highlight this.

---

## Gaps Discovered

### GAP A: CLI invocation method not documented

- **What I was trying to do:** Run `vict init`, `vict languages`, etc.
- **What the guide said:** Just shows `vict init`, `vict languages` as bare commands
- **What I had to do:** Figure out that `vict` maps to `npx tsx agent/src/cli.ts` from the Vict root directory
- **Section to update:** Section 3 should include a "Prerequisites" step explaining how to invoke the CLI. Either:
  - Document `npx tsx agent/src/cli.ts` as the invocation method
  - Or provide a shell alias/script
  - The `package.json` scripts could include a `vict` script

### GAP B: Template resolution in behaviors unclear

- **What I was trying to do:** Use `{{field}}` templates in map behavior mappings
- **What the guide said:** Section 7.2 example uses `"{{text}}"` in map behavior
- **What actually happened:** Templates are not resolved — output contains literal `{{field}}` strings
- **Section to update:** The consumption guide should clarify:
  - Which behaviors support template resolution
  - The exact syntax (double braces? single braces? dollar-brace?)
  - Whether templates work in mapping values or only in specific contexts

### GAP C: Offline mode error handling behavior undocumented

- **What I was trying to do:** Test error wires by triggering a query error
- **What the guide said:** "Without url and key, offline mode returns mock data" (supabase procedure)
- **What I had to do:** Accept that error handling cannot be tested in offline mode
- **Section to update:** Section 4.5 should note: "In offline mode, Supabase operations always succeed with mock data. Error wires can only be tested with real Supabase credentials."

### GAP D: No guidance on testing AI flows without Pi SDK

- **What I was trying to do:** Build an AI chat flow and verify it works
- **What the guide said:** "When offline: true or when the Pi SDK is not installed, the agent processor runs in offline mode"
- **What actually happened:** The agent returns `{ text: "", error: "PiService not booted — call boot() first" }` — the offline mode works but returns an error field in the output
- **Section to update:** The guide's AI section should clarify that offline mode returns a non-null `error` field (not empty output). This confused me initially — I thought the flow failed, but it actually succeeded (success: true) with the error in the payload.

### GAP E: `--on` flag accepted but not stored

- **What I was trying to do:** Wire auth-hook → query with `--on SIGNED_IN`
- **What the guide said:** "Use on edge property to route events by type"
- **What I had to do:** The `--on` flag is accepted without error but the property doesn't appear in trace/graph output. The processor-level filtering still works because auth-hook checks its own `event` property.
- **Section to update:** Section 4.5 should clarify: for auth-hook and realtime, event filtering happens at the processor level (based on the piece's `event` property), not via the `on` edge property. The `on` property is for engine-level conditional routing (e.g., gates).

### GAP F: AI flow entry point constraint not explained

- **What I was trying to do:** Wire `app.source → ai.agent` directly
- **What the guide said:** Shows cross-language wiring examples with `source → query`
- **What I had to do:** Discover that AI flows must use `chat-input` as the entry point (not `source`) by reading `vict language pi-chat` output
- **Section to update:** The guide should add a note in the AI section: "AI flows start with `chat-input`, not `source`. Use `chat-input` as the entry point and wire it to `agent`."

---

## Overall Assessment

**Partially working** — the consumption guide enables a fresh agent to build a working multi-language app with Vict, but several areas require undocumented knowledge or trial-and-error.

### Strengths

1. **`vict init` is excellent** — generates a complete, correct project skeleton from `--languages` flags
2. **Discovery commands are comprehensive** — `vict languages`, `vict language <id>`, `vict playbooks`, `vict brief` provide all the information needed to plan
3. **Playbook system works well** — `vict build-plan` successfully creates graph pieces and wires from playbook templates
4. **Cross-language composition works** — once cross-connections are declared, cross-language wires are seamless
5. **Live editing works** — add/remove pieces and wires on a running server with state preservation
6. **The guide's structure is solid** — Sections 1-7 follow a logical flow from discovery to iteration
7. **grammar.yaml data is rich** — types, properties, descriptions, contracts, guides, procedures, rules, edge-properties are all machine-readable

### Weaknesses

1. **CLI invocation** — the biggest practical gap. The guide shows `vict` commands but doesn't explain how to run them
2. **Template resolution** — `{{field}}` syntax in map behaviors doesn't resolve, undermining the guide's examples
3. **Error handling testing** — impossible to verify error wires in offline mode
4. **AI flow specifics** — the chat-input entry point requirement isn't called out clearly

### Recommendations

1. **Add CLI setup step** to Section 3 (or a new Section 0) explaining how to invoke the agent CLI
2. **Fix or document** the `{{field}}` template resolution behavior
3. **Add offline mode testing note** to the error handling section
4. **Clarify AI entry point** — add a "For AI flows, always use chat-input as the entry point" note
5. **Clarify `--on` vs processor filtering** — explain the difference between edge-level `on` routing and processor-level event matching
6. **Consider a `vict` shell alias** in the generated package.json scripts

---

## Test Data Summary

| Scenario | Tests Run | Passed | Failed | Notes |
|---|---|---|---|---|
| 1: Init | 7 | 7 | 0 | All files generated correctly |
| 2: Discover | 6 | 6 | 0 | All discovery commands work |
| 3: Playbooks | 8 | 7 | 1 | Map behavior templates not resolved |
| 4: From scratch | 8 | 8 | 0 | All steps work |
| 5: Multi-language | 6 | 5 | 1 | source→agent rejected (correct, but guide doesn't warn) |
| 6: Error handling | 4 | 3 | 1 | Cannot trigger errors in offline mode |
| 7: Iterate | 7 | 7 | 0 | Live editing, cascade, reset all work |
| **Total** | **46** | **43** | **3** | |

---

## Document History

- **v1.0** (2026-05-29) — Initial evaluation results from fresh agent consumption validation

---

## Fix Summary (Round 1)

**Date:** 2026-05-29
**Guide updated to:** v1.1
**Tests:** 1210 passing across all packages (engine 184, grammar 77, lang-app 181, lang-ai 40, lang-space 52, lang-supabase 81, runtime 257, agent 338)

### Fixes Applied

| Item | Classification | Fix | Where |
|---|---|---|---|
| GAP A / Item 1: CLI invocation | Doc gap | Added Section 0: "Invoking the CLI" explaining `npx tsx agent/src/cli.ts` | `15-app-consumption.md` |
| GAP B / Item 3: Map behavior templates | Doc inaccurate | Added "Behavior syntax for --behavior" subsection with correct flat syntax. Fixed all examples. Documented expression resolution rules. | `15-app-consumption.md` |
| GAP C / Item 4: Offline error handling | Doc gap | Added "Offline mode limitation" paragraph in Section 4.5 | `15-app-consumption.md` |
| GAP D: AI offline mode | Doc gap | Added Section 7.3 AI chat example with offline mode behavior documentation | `15-app-consumption.md` |
| GAP E / Item 2: `--on` flag | Code bug + doc gap | Added `--on` as alias for `--condition` in CLI. Updated help text. Updated guide examples to use `--condition` | `agent/src/cli.ts`, `15-app-consumption.md` |
| GAP F / Item 5: AI entry point | Doc gap | Added per-language entry point table in Section 4.4. Added note about `chat-input` vs `source`. Added takeaway #9. | `15-app-consumption.md` |

### What Changed in the Guide

1. **New Section 0** — CLI invocation instructions
2. **Section 4.2** — New "Behavior syntax for --behavior" subsection with correct flat syntax for all 7 behaviors
3. **Section 4.4** — New "Per-language entry points" table and AI constraint explanation
4. **Section 4.5** — New "Offline mode limitation" paragraph
5. **Section 7.1** — Fixed `--behavior` example from `{fields:{mapping:{...}}}` to flat format
6. **Section 7.2** — Changed `--on` to `--condition` in wire examples
7. **New Section 7.3** — AI chat flow example with offline mode documentation
8. **Quick Reference** — Updated cheat sheet with `--on` alias
9. **Takeaways** — Added #9 (AI entry point), #10 (condition flag), #11 (flat behavior syntax)

### What Changed in Code

- `agent/src/cli.ts`: Added `--on` as alias for `--condition` in `cmdAddWire`. Updated usage string and help text.
- `agent/src/scaffold.ts`: Added `vict` npm script to generated `package.json` so `npm run vict -- <command>` works from app directory.

### Remaining Items

None. All 5 "What Didn't Work" items, all 6 "Gaps Discovered" items, and all 6 Recommendations are resolved.
