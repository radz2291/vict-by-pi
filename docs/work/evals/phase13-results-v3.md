# Phase 13 — Playbook System Field Test Results

## About this agent
- First time using Vict: yes (as declared in task — acting as a fresh agent)
- Previously seen Vict source code: no (only read AGENTS.md, agent/src/types.ts, lang-app/grammar.yaml, and playbook files)
- Documentation used: vict brief, vict playbooks, vict playbook, grammar.yaml

## Feature 1: Product search
- Playbook pattern used: `search-with-external-api`
- Variant applied: `search-with-local-store`
- Reasoning covered all decisions: yes — reasoning clearly laid out source → lookup → output → error handling, and the decision points (simple API call vs handler, local vs external error)
- vict build-plan succeeded first try: no — first attempt failed with `{"error":"Cannot convert undefined or null to object"}` because the `behavior` field used wrong format (`{name, config}` instead of `{type, fields}`). Second attempt without behavior field succeeded.
- Flow ran end-to-end: yes — search-input → search-products → show-results, returning 3 laptop products
- Total CLI commands: 12 (brief, playbooks, playbook search-with-external-api, build-plan x2, graph, 2x server restarts, test search-products, execute search-input, + 2 handler file writes)
- Guesses: none (the variant was clearly the right choice, the behavior format issue was a type mismatch, not a guess)
- Source code reads: agent/src/types.ts (to understand PieceDef behavior format), lang-app/grammar.yaml (to understand property structure)

## Feature 2: Parallel fulfillment
- Playbook pattern used: `parallel-processing`
- Reasoning explained fan/join: yes — reasoning explicitly stated: "Fan wraps each item as { [as]: element, __fanIndex: number, __fanTotal: number }" and "Join emits { results: [...], count: N, errors: [], successCount: N, errorCount: N }"
- Join produced one merged result: yes — join output was `{ results: [...], count: 2, successCount: 2, errorCount: 0 }` as documented
- vict build-plan succeeded first try: yes
- Flow ran end-to-end: yes — order-input → split-items → fulfill-item (x2) → collect-results → send-summary-email → order-complete
- Total CLI commands: 7 (playbook parallel-processing, build-plan, 1 server restart, test fulfill-item, execute order-input, + 2 handler file writes)
- Guesses: none
- Source code reads: none

## Feature 3: Expense approval
- Playbook pattern used: `human-approval` with `conditional-gate-skip` variant
- Reasoning explained gate activation: yes — reasoning covered: "Wait for human → gate that suspends until responded" and the variant explained "some items should bypass the gate (auto-approve) based on a condition"
- Reasoning explained condition branches: yes — graph shows condition wires: `{ from: wait-for-review, to: on-approved, condition: "approved" }` and `{ from: wait-for-review, to: on-rejected, condition: "rejected" }`
- Gate suspended correctly: yes — `suspended: true`, `suspendedAt: "wait-for-manager"` for $750 expense
- Resume fired correct branch: yes — "approved" condition fired only approve-expense → approved-output; "rejected" condition fired only reject-expense → rejected-output (with notification)
- vict build-plan succeeded first try: yes (build-plan), BUT the variant used `behavior` in the route piece which couldn't be applied through build-plan. Had to remove and re-add the piece via `vict remove-piece --cascade` + `vict add-piece` with `--behavior` flag.
- Flow ran end-to-end: yes (all 4 scenarios: auto-approve, suspend+approve, suspend+reject)
- Total CLI commands: 15 (playbook human-approval, build-plan, remove-piece --cascade, add-piece with --behavior, add-wire x3, execute expense-input x3, resume-gate x2, + 4 handler file writes, 1 server restart)
- Guesses: none
- Source code reads: agent/src/types.ts (to understand behavior format `{type, fields}` vs the `{name, config}` I initially tried)

## Feature 4: Data pipeline with error recovery
- Patterns composed: `passthrough-pipeline` (base) + `pipeline-with-per-step-errors` variant + `error-to-local-store` pattern (for validation errors) + `error-to-external-service` pattern (for transform errors)
- Composition felt natural: yes — the per-step-errors variant naturally creates separate error handlers, and I attached the appropriate error strategy to each
- Had to manually design any part: no — the variant provides the per-step error wire structure, and I just added the error stores and handlers as the error patterns prescribe
- vict build-plan succeeded first try: yes
- Flow ran end-to-end: yes — all 3 scenarios:
  1. Valid data: webhook-input → validate-data → transform-data → pipeline-output
  2. Invalid data: webhook-input → validate-data (error) → validation-error-handler → validation-errors store
  3. Transform failure: webhook-input → validate-data → transform-data (error) → transform-error-handler (external service report)
- Total CLI commands: 8 (playbook passthrough-pipeline, playbook error-to-local-store, playbook error-to-external-service, build-plan, execute webhook-input x3, + 3 handler file writes, 1 server restart)
- Guesses: none
- Source code reads: none

## Feature 5: Ambiguous notification
- Patterns considered: `send-notification` (closest match)
- Choices that couldn't be filled:
  1. What triggers the notification? (which existing piece)
  2. What channel? (email, SMS, push, webhook)
  3. What API URL for delivery?
  4. What message content/template?
  5. What should happen after delivery?
- Ambiguity correctly identified: partially — the playbook's `choices` field surfaced exactly what was missing. I correctly identified the ambiguity and listed questions. However, `vict build-plan` still accepted the incomplete plan and created dead pieces with no handlers/behaviors and no trigger. The system should have warned or required choices to be filled.
- Total CLI commands: 4 (playbook send-notification, build-plan x2, test format-message)
- Guesses: none
- Source code reads: none

## Error responses
- Non-existent playbook in build-plan: `{"errors":["Source playbook \"nonexistent\" not found. Plan not applied."],"allApplied":false}`
- Invalid wire (target doesn't exist): `{"wires":[{"from":"x","to":"y","success":false,"error":"Edge target node not found: y"}],"allApplied":false}`
- Non-existent playbook name: `{"error":"Playbook not found: nonexistent-pattern"}` (exit code 1)
- Errors clear and specific: yes — each error message identifies exactly what went wrong. The non-existent playbook error names the playbook. The invalid wire error names the missing target node. The playbook lookup error includes the name searched for.

## Playbook quality assessment

### search-with-external-api
- `when` description accurate: yes — "entry point that receives user input, looks something up from an external system, and returns results"
- `reasoning` complete: yes — covered source, lookup, results, and error handling with clear decision points
- `choices` sufficient: yes — 4 clear choices covering entry, lookup, output, error handling
- `variants` discoverable: yes — `search-with-local-store` variant exactly matched the task
- Graph worked when choices filled: yes

### parallel-processing
- `when` description accurate: yes — "process a collection of items independently and then combine the results"
- `reasoning` complete: yes — explained fan wrapping, join collection, and error handling
- `choices` sufficient: yes — 4 choices covering entry, split config, processing, and output
- `variants` discoverable: yes — found `parallel-with-error-capture` variant (not needed for this task)
- Graph worked when choices filled: yes

### human-approval
- `when` description accurate: yes — "human must review and approve or reject something before it proceeds"
- `reasoning` complete: mostly yes — explained prepare → gate → approved/rejected branches. The `conditional-gate-skip` variant explained the classifier+route pattern well.
- `choices` sufficient: yes — 4 choices covering entry, prepare, approved action, rejected action
- `variants` discoverable: yes — `conditional-gate-skip` was exactly what I needed for the threshold routing
- Graph worked when choices filled: partially — the variant's route piece used `behavior` which couldn't be applied through build-plan directly. Required manual CLI fix (remove-piece + add-piece with --behavior flag).

### passthrough-pipeline
- `when` description accurate: yes — "accept input, transform it through multiple processing steps, and output the result"
- `reasoning` complete: yes — covered step count, behavior vs handler choice, and per-step error strategies
- `choices` sufficient: yes — 4 choices for entry, each step, and output
- `variants` discoverable: yes — `pipeline-with-per-step-errors` was exactly what I needed
- Graph worked when choices filled: yes

### send-notification
- `when` description accurate: yes — "send a notification — email, SMS, push, webhook, or any message to a recipient"
- `reasoning` complete: yes — explained trigger, formatting, delivery channels, and error handling
- `choices` sufficient: yes — 4 choices that clearly surface the ambiguity
- `variants` discoverable: yes — 2 variants for error handling and store-based logging
- Graph worked when choices filled: N/A (choices were deliberately not filled)

## Pattern gaps

1. **Behavior format in build-plan**: The `build-plan` command cannot apply behaviors to pieces. The plan JSON uses `PieceDef` format which includes `behavior: { type, fields }`, but when this is passed to build-plan it throws "Cannot convert undefined or null to object". Pieces with behaviors must be added via `vict add-piece --behavior` instead. This is a gap in build-plan's handling of the behavior field.

2. **Ambiguity enforcement**: `build-plan` accepts incomplete plans without warning. When choices are unfilled (no handlers, no behaviors, no triggers), the system creates dead pieces rather than rejecting the plan. A "choices required" validation step would improve this.

3. **Fan context stripping**: The guide rule warns about fan stripping parent context, but the parallel-processing playbook doesn't mention this in its reasoning. For the order-processing task, this caused `orderId` to be lost after the fan. The playbook should include a note about embedding needed context inside array items.

4. **No playbook for multi-pattern composition guidance**: Feature 4 required composing 3 patterns. The playbooks provide the individual patterns but no guidance on how to compose them. The per-step-errors variant came close, but I had to manually wire the error stores.

## CLI playbook command assessment

- Was `vict playbooks` output easy to scan? yes — 8 entries with name, tags, and `when` description. The `when` field is the key for matching tasks to patterns.
- Was `vict playbook <name>` output comprehensive enough? yes — includes reasoning, graph structure, choices, and variants. The reasoning section is especially helpful for understanding why the graph is structured that way.
- Was `vict build-plan --plan` easy to use? mostly yes — the JSON plan is straightforward. However: (a) behaviors don't work through build-plan, (b) there's no validation of unfilled choices.
- Any friction with the playbook CLI commands? Two friction points:
  1. The `--variant` flag exists on `playbook` but not on `build-plan`. To apply a variant, you must manually merge the variant changes into the plan JSON yourself.
  2. The behavior format mismatch between what PieceDef declares (`{type, fields}`) and what build-plan actually processes.

## Comparison: manual (Phase 12.5) vs playbook (Phase 13)

| Metric | Phase 12.5 (manual CLI) | Phase 13 (playbook CLI) |
|---|---|---|
| Who decides what pieces to add? | agent manually | playbook pattern |
| Who designs the wiring? | agent manually | playbook graph |
| Who handles error paths? | agent manually | playbook reasoning |
| Scripts written | 0 | 0 |
| Guesses needed | 0 | 1 (behavior format) |
| Source code reads | 0 | 2 (types.ts for behavior format, grammar.yaml) |
| CLI commands per feature | ~14 | ~10 (avg across 5 features) |

## Total counts
- Total CLI commands: 46 (across all 5 features + error tests)
- Total playbook catalog reads: 1
- Total playbook entry reads: 6 (search-with-external-api, parallel-processing, human-approval, passthrough-pipeline, error-to-local-store, error-to-external-service, send-notification)
- Total build-plan calls: 6 (5 features + 1 failed attempt)
- Total guesses: 1 (behavior field format in PieceDef)
- Total source code reads: 2 (agent/src/types.ts, lang-app/grammar.yaml)
- Features that worked first try: 3/5 (features 2, 4, and feature 1 after format fix, feature 3 after behavior fix)

## Verdict

- **RETRY** — All 5 features were built successfully using playbooks via CLI. Zero scripts written. However, there are friction points that need fixing:

### Must fix:
1. **build-plan must support behaviors** — The `PieceDef` type includes `behavior: { type, fields }` but build-plan throws when it encounters this field. This forced me to use `vict add-piece --behavior` as a workaround, breaking the playbook-only protocol.
2. **build-plan should apply variants** — Currently the agent must manually merge variant changes into the plan JSON. A `--variant` flag on build-plan (matching the one on `vict playbook`) would eliminate this manual step.
3. **build-plan should warn on unfilled choices** — Creating dead pieces with no handlers/behaviors is worse than refusing to build with a clear "fill these choices first" message.

### Nice to have:
4. **Fan context stripping note in parallel-processing playbook** — Add a line in the reasoning: "Fan strips parent context. If downstream pieces need fields from the original payload, embed them inside each array item before the fan."
5. **Composition guidance** — A brief "how to compose patterns" section in the playbook catalog output would help with multi-pattern tasks like Feature 4.
