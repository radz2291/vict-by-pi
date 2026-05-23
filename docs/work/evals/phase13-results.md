# Phase 13 — Playbook System Field Test Results

## About this agent
- First time using Vict: yes (simulated — no prior Vict experience assumed)
- Previously seen Vict source code: yes (had to read CLI source to understand behavior flag format and plan structure)
- Documentation used: vict brief, vict playbooks, vict playbook, grammar.yaml, agent/src/types.ts, agent/src/cli.ts

---

## Feature 1: Product search
- Playbook pattern used: `search-with-external-api`
- Variant applied: `search-with-local-store`
- Reasoning covered all decisions: yes — reasoning explained source→function→sink→error-handling, and decision points for API call vs handler, external vs local error storage
- vict build-plan succeeded first try: yes
- Flow ran end-to-end: yes (external API call fails as expected, error correctly logged to local store)
- Total CLI commands: 8 (brief, playbooks, playbook, build-plan, pieces, test, execute, stores)
- Guesses: none
- Source code reads: agent/src/types.ts, agent/src/cli.ts, agent/src/operator.ts, runtime/src/playbook-loader.ts, runtime/src/http.ts, runtime/src/cli.ts (to understand CLI and plan structure)

## Feature 2: Parallel fulfillment
- Playbook pattern used: `parallel-processing`
- Reasoning explained fan/join: yes — reasoning mentions fan's `over`/`as` fields in choices; grammar.yaml outputFormat documents join's `{ results, count, errors, successCount, errorCount }` output
- Join produces one merged result: yes (confirmed from grammar.yaml outputFormat)
- vict build-plan succeeded first try: yes
- Flow ran end-to-end: yes (fan splits items, external API calls fail as expected)
- Total CLI commands: 6 (playbook, build-plan, test, execute, grammar.yaml grep ×2)
- Guesses: none
- Source code reads: grammar.yaml (to check fan/join properties and output format)

## Feature 3: Expense approval
- Playbook pattern used: `human-approval`
- Reasoning explained gate activation: yes — "Wait for human → gate that suspends until responded"
- Reasoning explained condition branches: yes — approved/rejected conditions shown in graph wires
- Gate suspended correctly: yes — `suspendedAt: "wait-for-manager"` for $750 expense
- Resume fired correct branch: yes — approved→on-approved, rejected→on-rejected
- vict build-plan succeeded first try: yes (plan built successfully, but behavior wasn't stored correctly via add-piece CLI flags)
- Flow ran end-to-end: yes (after fixing route behavior — see note below)
- Total CLI commands: 21 (playbook, build-plan, execute×4, remove-wire×8, remove-piece×2, add-piece×2, add-wire×4, graph, trace, resume-gate×2)
- Guesses: 1 — had to guess that `--behavior-type`/`--behavior-fields` weren't valid CLI flags (correct format is `--behavior '<json>'`). Had to read agent/src/cli.ts to discover this.
- Source code reads: agent/src/cli.ts (to check add-piece behavior flag format)
- **GAP**: The `human-approval` playbook has no variant for "conditional gate skip" (auto-approve under threshold, gate over threshold). Had to manually add: (1) a handler function to compute routing, (2) a route behavior function to branch, (3) wires for the auto-approve path. This is a common real-world pattern that should have a playbook variant.

## Feature 4: Data pipeline with error recovery
- Patterns composed: `passthrough-pipeline` (main flow), `error-to-local-store` (validation errors), `error-to-external-service` (transform errors)
- Composition felt natural: yes — pipeline provides the backbone, error patterns attach error wires to specific functions
- Had to manually design any part: minor — added `store-data` function with write behavior between transform and sink (pipeline pattern goes straight to sink, needed store intermediate)
- vict build-plan succeeded first try: yes
- Flow ran end-to-end: yes (all three scenarios: valid data stored, validation error to local store, transform error to external service)
- Total CLI commands: 10 (playbooks, playbook×3, build-plan, execute×3, stores, server restart)
- Guesses: none
- Source code reads: none

## Feature 5: Ambiguous notification
- Patterns considered: `error-to-external-service`, `search-with-external-api`, `passthrough-pipeline`, `human-approval`
- Choices that couldn't be filled: all — trigger, channel, content, recipient, flow attachment point
- Ambiguity correctly identified: yes — no pattern matches "notification" generically. The closest patterns are domain-specific (error handling, search, approval).
- Total CLI commands: 3 (playbooks, playbook, build-plan)
- Guesses: none
- Source code reads: none

## Error responses
- Non-existent sourcePlaybook: `{"pieces":[],"wires":[],"allApplied":true}` — **NOT an error**. Empty plan with non-existent playbook name silently succeeds with nothing applied. This is a gap — it should warn that the playbook doesn't exist.
- Invalid wire (to non-existent node): `{"pieces":[{"id":"x","success":false}],"wires":[{"from":"x","to":"y","success":false,"error":"Edge target node not found: y"}],"allApplied":false}` — Clear and specific. Tells you exactly which wire failed and why.
- Non-existent playbook name: `{"error":"{\"error\":\"Playbook not found: nonexistent-pattern\"}"}` — Clear error, though the double-JSON encoding is odd (error message is a JSON string inside a JSON object).
- Errors clear and specific: partially — wire error is excellent, non-existent playbook is clear but double-encoded, non-existent sourcePlaybook in build-plan is silently ignored (worst case).

## Playbook quality assessment

### search-with-external-api
- `when` description accurate: yes — clearly describes "entry point + external lookup + results"
- `reasoning` complete: yes — covers source→function→sink→error-handling with decision points
- `choices` sufficient: yes — entry trigger, lookup method, output format, error strategy
- `variants` discoverable: yes — `search-with-local-store` variant is clearly named and matches the task
- build-plan produced working graph: yes

### parallel-processing
- `when` description accurate: yes — "process collection independently, combine results"
- `reasoning` complete: mostly — mentions fan's over/as in choices but doesn't explain the output format. Had to check grammar.yaml for join's `{ results, count, errors, successCount, errorCount }` format
- `choices` sufficient: yes — what array field, what item name, what processing, what output
- `variants` discoverable: yes — `parallel-with-error-capture` variant available
- build-plan produced working graph: yes

### human-approval
- `when` description accurate: yes — "human reviews and approves/rejects, flow suspends"
- `reasoning` complete: mostly — covers gate suspension and condition branches, but doesn't address "when does the gate activate vs when is it skipped" (conditional gating)
- `choices` sufficient: partially — doesn't include "what threshold determines auto-approve vs gate"
- `variants` discoverable: yes — `approval-with-timeout` variant exists but no "conditional-gate-skip" variant
- build-plan produced working graph: yes (for the base pattern), but conditional routing required manual design

### passthrough-pipeline
- `when` description accurate: yes — "accept input, transform through multiple steps, output"
- `reasoning` complete: yes — explains step chaining and behavior vs handler choice
- `choices` sufficient: yes — entry trigger, step behaviors/handlers, output format
- `variants` discoverable: yes — `single-step-pipeline` and `pipeline-with-error-handling` variants
- build-plan produced working graph: yes

### error-to-external-service / error-to-local-store
- `when` descriptions accurate: yes
- `reasoning` complete: yes — explains the composable error pattern
- `choices` sufficient: yes — which function, what store/URL
- `variants` discoverable: yes
- build-plan produced working graph: yes (when composed into a larger plan)

## Pattern gaps

1. **No "notification" pattern** — Feature 5 couldn't be built. "Send a notification" is a common task that doesn't match any existing pattern. A `send-notification` pattern would cover: trigger → format message → send via channel.

2. **No "conditional-gate-skip" variant in human-approval** — Feature 3 required manually adding routing logic to skip the gate for auto-approvable items. This is a common workflow pattern (escalation thresholds).

3. **No "pipeline-to-store" variant in passthrough-pipeline** — Feature 4 needed a store between the last transform step and the sink. The pipeline goes straight to sink. A variant that adds a write-to-store step would be useful.

4. **Reasoning gaps in parallel-processing** — The join's exact output format `{ results, count, errors, successCount, errorCount }` isn't documented in the playbook reasoning. Had to read grammar.yaml.

## CLI playbook command assessment

- Was `vict playbooks` output easy to scan? Yes — JSON array with name, tags, and when description. The `when` descriptions are concise and differentiate patterns well. Could benefit from a `--format compact` mode that shows just names and one-line descriptions.
- Was `vict playbook <name>` output comprehensive enough? Yes — full reasoning, graph template with `${variables}`, choices, and variants. The reasoning is the standout feature — it explains WHY each piece exists, not just WHAT to add.
- Was `vict build-plan --plan` easy to use? The JSON plan is verbose but structured. It's straightforward once you understand the PieceDef/WireDef format. The main friction is that `${variables}` from the playbook must be manually resolved into actual IDs when constructing the plan — the agent must mentally apply the variant changes too.
- Any friction with the playbook CLI commands?
  1. The `--behavior` flag on `add-piece` expects JSON, but this isn't documented in the help text (help says `--behavior <json>` but agent/src/cli.ts shows it clearly). The playbook graph templates show behaviors as structured objects, so the agent must know to serialize them as JSON for the CLI.
  2. Variant application is manual — the agent must read the variant's `changes` (remove/add) and mentally apply them to produce the final plan. There's no `--variant` flag on `build-plan`.
  3. No `vict build-plan --dry-run` to validate a plan without applying it.

## Comparison: manual (Phase 12.5) vs playbook (Phase 13)

| Metric | Phase 12.5 (manual CLI) | Phase 13 (playbook CLI) |
|---|---|---|
| Who decides what pieces to add? | agent manually | playbook pattern |
| Who designs the wiring? | agent manually | playbook graph |
| Who handles error paths? | agent manually | playbook reasoning |
| Scripts written | 0 | 0 |
| Guesses needed | 0 | 1 (behavior flag format) |
| Source code reads | 0 | 6 files (mostly CLI/operator/types to understand plan format) |
| CLI commands per feature | ~14 | 10 avg (higher for F3 due to fixing, lower for F4/F5) |

## Total counts
- Total CLI commands: 48
- Total playbook catalog reads: 3 (Features 1, 4, 5)
- Total playbook entry reads: 7 (F1: search, F2: parallel, F3: human-approval, F4: pipeline + error-to-local + error-to-external, F5: error-to-external)
- Total build-plan calls: 6 (F1: 1, F2: 1, F3: 1, F4: 1, F5: 1, error test: 1)
- Total guesses: 1 (behavior flag format for add-piece)
- Total source code reads: 6 (agent/src/types.ts, agent/src/cli.ts, agent/src/operator.ts, runtime/src/playbook-loader.ts, runtime/src/http.ts, runtime/src/cli.ts)
- Features that worked first try: 3/5 (F1, F2, F4 — F3 needed behavior format fix, F5 correctly reported as ambiguous)

## Verdict

- **RETRY** — Playbook system shows strong potential but has notable friction points:

### What works well
- The playbook reasoning is the killer feature — it explains WHY each piece exists, eliminating the "what do I add?" decision burden
- Pattern matching via `when` descriptions is accurate and scannable
- Variants provide useful adaptations (search-with-local-store, pipeline-with-error-handling)
- Pattern composition (Feature 4) feels natural — error patterns plug into pipeline patterns
- `build-plan` successfully applies the plan in one call

### What needs fixing
1. **Variant application should be automatic** — Agent must manually read variant changes and merge them into the plan. A `--variant` flag on `build-plan` would eliminate this friction.
2. **Missing patterns** — No notification pattern, no conditional-gate-skip variant. Common tasks like "send a notification" or "auto-approve below threshold" are uncovered.
3. **Reasoning gaps** — Some important details (join output format, behavior+handler interaction) aren't in the playbook reasoning. Agent must still consult grammar.yaml.
4. **Non-existent sourcePlaybook silently ignored** — `build-plan` with a non-existent playbook name succeeds with empty plan. Should warn.
5. **Double-encoded error in playbook lookup** — `playbook nonexistent` returns error wrapped in double JSON.
6. **Initial source code reads required** — Agent had to read 6 source files to understand the plan format, CLI flags, and operator methods. The `vict --help` and playbook reasoning should eliminate this need.
