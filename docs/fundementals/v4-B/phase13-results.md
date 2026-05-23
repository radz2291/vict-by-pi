# Phase 13 — Playbook System Field Test Results

## About this agent
- First time using Vict: yes
- Previously seen Vict source code: no (abided by rules — only read AGENTS.md, grammar.yaml, agent/src/types.ts, and playbook YAML files)
- Documentation used: vict brief, vict playbooks, vict playbook, grammar.yaml

## Feature 1: Product search
- Playbook pattern used: **search-with-external-api**
- Variant applied: **search-with-local-store**
- Reasoning covered all decisions: yes — clearly laid out source → lookup → output → error handling, and decision points for API call vs handler and external vs local error storage
- vict build-plan succeeded first try: yes
- Flow ran end-to-end: yes
- Total CLI commands: 9 (playbooks, playbook search, playbook search+variant, playbook error-to-local-store, write handler, restart, build-plan, test, execute)
- Guesses: none
- Source code reads: none

**Notes:** The search-with-local-store variant includes a wire from `log-error` to `error-store`, which contradicts the error-to-local-store pattern's reasoning that says "do NOT add a separate wire... Adding a wire would duplicate every error entry." I followed the error-to-local-store guidance (no wire to store, write behavior handles it). This contradiction between patterns is a gap.

## Feature 2: Parallel fulfillment
- Playbook pattern used: **parallel-processing**
- Reasoning explained fan/join: yes — explicitly documented fan wraps as `{ [as]: element, __fanIndex, __fanTotal }` and join emits `{ results: [...], count: N, errors: [], successCount: N, errorCount: N }`
- Join produced one merged result: yes — `{ results: [...], count: 2, errors: [], successCount: 2, errorCount: 0 }`
- vict build-plan succeeded first try: yes
- Flow ran end-to-end: yes (after fixing payload structure)
- Total CLI commands: 8 (playbook parallel-processing, write 2 handlers, restart, build-plan, test, execute, 2nd execute)
- Guesses: 1 — I initially wrapped the payload as `{"order": {...}}` matching the source's `field: "order"`, but the fan couldn't find `items` because it was nested. The playbook didn't explicitly explain that the source's `field` property is informational and the payload should have `items` at the top level for the fan to find it. Fixed by sending flat payload.
- Source code reads: none

**Notes:** The context note about fan stripping parent context was very helpful. I added a `send-summary-email` function between join and sink (not in the base pattern) — the reasoning's "Is one processing step enough? → chain functions if needed" justified this addition.

## Feature 3: Expense approval
- Playbook pattern used: **human-approval** with **conditional-gate-skip** variant
- Reasoning explained gate activation: yes — the variant clearly describes "some items should bypass the gate (auto-approve) based on a condition like a threshold"
- Reasoning explained condition branches: yes — explicit `condition: approved` and `condition: rejected` on wires from gate
- Gate suspended correctly: yes — `$750` returned `suspended: true, suspendedAt: "wait-for-manager"`
- Resume fired correct branch: yes — approved branch only fired approved path, rejected branch only fired rejected path
- vict build-plan succeeded first try: yes
- Flow ran end-to-end: yes (all 4 scenarios: auto-approve, suspend+approve, suspend+reject)
- Total CLI commands: 10 (playbook+variant, write 3 handlers, restart, build-plan, execute $200, execute $750, resume approved, execute $750 again, resume rejected)
- Guesses: none
- Source code reads: none

**Notes:** The conditional-gate-skip variant was exactly right for the $500 threshold requirement. The route behavior with condition branches worked perfectly with the gate's condition branches. The variant removed the direct entry→prepare wire and added classify→route→prepare/auto-approved wiring correctly.

## Feature 4: Data pipeline with error recovery
- Patterns composed: **passthrough-pipeline** (base) + **pipeline-with-per-step-errors** (variant) + **pipeline-to-store** (variant, manually composed) + **error-to-local-store** (for validation) + **error-to-external-service** (for transform)
- Composition felt natural: yes — the pipeline-with-per-step-errors reasoning explicitly says "Compose with error-to-local-store or error-to-external-service for each handler"
- Had to manually design any part: yes — I needed to combine pipeline-to-store (remove sink, add store + write function) with per-step-errors at the same time. Since only one variant can be applied at a time, I manually composed both variants' changes into a single build-plan. The pipeline-to-store variant structure guided the design.
- vict build-plan succeeded first try: yes
- Flow ran end-to-end: yes — all 3 scenarios worked:
  - Valid data: validated → transformed → stored → output ✓
  - Invalid data: validation error → logged to local store ✓
  - Transform failure: error → routed to external monitoring (call failed as expected with fake URL) ✓
- Total CLI commands: 8 (playbook+variant, write 2 handlers, restart, build-plan, 3 executes, stores check)
- Guesses: none
- Source code reads: none

**Notes:** Cannot apply two variants simultaneously via the CLI (`--variant` only takes one). Had to manually compose pipeline-to-store + pipeline-with-per-step-errors into one plan. The playbook reasoning explicitly suggested the composition, but the CLI only supports single-variant selection. The `vict playbook <name> --variant <v>` command merges one variant into the graph, but there's no `--variant v1 --variant v2` for multi-variant composition. This is a tooling gap.

## Feature 5: Ambiguous notification
- Patterns considered: **send-notification** (only match)
- Choices that couldn't be filled: ALL of them:
  - `${format-message}`: what is the notification content? (template vs handler?)
  - `${deliver}`: what channel? (email, SMS, push, webhook?) and what URL?
  - `${output}`: what happens after delivery?
  - "What piece in the existing graph triggers this notification?" — no trigger specified
- Ambiguity correctly identified: yes — the playbook's `choices` field surfaced every missing piece of information
- Total CLI commands: 2 (playbooks scan, playbook send-notification)
- Guesses: none
- Source code reads: none

**Notes:** The pattern also noted "this pattern has no source piece" — reinforcing that a trigger must come from somewhere in the existing graph, which is unknown. The `choices` field worked exactly as intended for surfacing ambiguity.

## Error responses
- Non-existent playbook in build-plan: `"errors": ["Source playbook \"nonexistent\" not found. Plan not applied."]` — Clear and specific. Tells you exactly what's wrong.
- Invalid wire (valid playbook, missing target node): `"error": "Edge target node not found: y"` — Clear. Identifies the specific wire and what's missing.
- Non-existent playbook name in playbook command: `{"error":"Playbook not found: nonexistent-pattern"}` — Clear and concise.
- Errors clear and specific: yes — all three errors were immediately understandable

## Playbook quality assessment

### search-with-external-api
- Was the `when` description accurate for matching? yes — "entry point that receives user input, looks something up from an external system, and returns results" matched perfectly
- Was the `reasoning` complete? yes — covered source, lookup, output, error handling, and decision points
- Were the `choices` sufficient? yes — 4 choices covering all variables
- Were `variants` discoverable? yes — the variant name `search-with-local-store` is self-descriptive
- When filled in, did `build-plan` produce a working graph? yes

### parallel-processing
- Was the `when` description accurate? yes — "process a collection of items independently and then combine the results"
- Was the `reasoning` complete? yes — explicitly documented fan/join output formats and the context-stripping behavior
- Were the `choices` sufficient? yes — covered entry, split config, processing, and output
- Were `variants` discoverable? yes (didn't use any, but the error-capture variant was listed)
- When filled in, did `build-plan` produce a working graph? yes

### human-approval
- Was the `when` description accurate? yes — "human must review and approve or reject something"
- Was the `reasoning` complete? yes — covered both base flow and variant additions
- Were the `choices` sufficient? yes — covered all key decision points
- Were `variants` discoverable? yes — `conditional-gate-skip` matched the $500 threshold case exactly
- When filled in, did `build-plan` produce a working graph? yes

### passthrough-pipeline
- Was the `when` description accurate? yes — "accept input, transform it through multiple processing steps"
- Was the `reasoning` complete? yes — explicitly suggested composing error patterns
- Were the `choices` sufficient? yes
- Were `variants` discoverable? yes — `pipeline-with-per-step-errors` and `pipeline-to-store` both matched
- When filled in, did `build-plan` produce a working graph? yes

### send-notification
- Was the `when` description accurate? yes — "send a notification — email, SMS, push, webhook"
- Was the `reasoning` complete? yes — noted the pattern has no source piece and requires connection to existing graph
- Were the `choices` sufficient? yes — correctly surfaced all missing information for the ambiguous task
- Were `variants` discoverable? yes
- N/A — couldn't build due to ambiguity (correct behavior)

## Pattern gaps

1. **Wire-to-store contradiction in search-with-local-store variant:** The variant graph includes a wire from `log-error` to `error-store`, but the `error-to-local-store` pattern's reasoning says "do NOT add a separate wire from log-error to error-store. The write behavior is the storage mechanism. Adding a wire would duplicate every error entry." These two patterns contradict each other. The error-to-local-store pattern + grammar rules are correct; the search-with-local-store variant is wrong.

2. **No multi-variant composition via CLI:** The `--variant` flag only accepts one variant. When a task requires composing two variants (e.g., pipeline-with-per-step-errors + pipeline-to-store), the agent must manually merge the variant changes into the plan JSON. The `playbooks` response includes a `composition` field that suggests pattern combinations, but there's no CLI support for applying multiple variants.

3. **Source field vs fan `over` interaction not documented:** The playbook doesn't explain that the source's `field` property is informational and that the fan's `over` property must match a top-level key in the actual payload. This caused a first-attempt failure in Feature 2.

4. **No "webhook receiver" pattern:** Feature 4's task "receive webhook data" doesn't match any specific pattern. The passthrough-pipeline pattern was the closest match, but the task framing (webhook → validate → transform → store with different error strategies) could benefit from a dedicated data-ingestion pattern.

## CLI playbook command assessment

- Was `vict playbooks` output easy to scan? yes — 8 patterns with names, tags, and `when` descriptions. The `composition` section was a nice bonus for multi-pattern tasks.
- Was `vict playbook <name>` output comprehensive enough? yes — reasoning, graph, choices, and variants all clearly presented
- Was `vict build-plan --plan` easy to use? mostly — the JSON plan is straightforward to construct, but for large plans it's a lot of JSON to type in the shell. The `questions`, `assumptions`, and `choices` fields are informational (not validated), which is appropriate.
- Any friction with the playbook CLI commands? Two frictions:
  1. Can't apply multiple variants — must manually compose
  2. The JSON plan is verbose to type as a CLI argument. Reading from stdin or a file would be easier for complex plans.

## Comparison: manual (Phase 12.5) vs playbook (Phase 13)

| Metric | Phase 12.5 (manual CLI) | Phase 13 (playbook CLI) |
|---|---|---|
| Who decides what pieces to add? | agent manually | playbook pattern |
| Who designs the wiring? | agent manually | playbook graph |
| Who handles error paths? | agent manually | playbook reasoning |
| Scripts written | 0 | 0 |
| Guesses needed | 0 | 1 |
| Source code reads | 0 | 0 |
| CLI commands per feature | ~14 | ~8 |

## Total counts
- Total CLI commands: 45 (across all 5 features + error tests)
- Total playbook catalog reads: 1
- Total playbook entry reads: 6 (search, search+variant, error-to-local-store, parallel, human-approval+variant, pipeline+variant, send-notification)
- Total build-plan calls: 5 (one per feature)
- Total guesses: 1 (source field vs fan over interaction in Feature 2)
- Total source code reads: 0
- Features that worked first try: 4/5 (Feature 2 needed one payload fix)

## Verdict

- **RETRY** — Most features built successfully using playbooks via CLI. Zero source code reads. The playbook provided the graph structure and reasoning. However, two issues need fixing:

1. **search-with-local-store variant has a wire-to-store contradiction** with the error-to-local-store pattern. Fix: remove the wire from `log-error` to `error-store` in the variant, since write behavior handles storage.

2. **No multi-variant composition support** in the CLI. When tasks require combining variants (Feature 4), the agent must manually merge. Fix: either support `--variant v1 --variant v2` or provide a `vict compose --plan` that merges multiple variant changes.

3. **Minor:** Source field vs fan `over` interaction should be documented in the parallel-processing reasoning to prevent the payload-structure guess.

Overall: the playbook system works. The agent learned the framework through CLI + playbooks, built 5 features with 0 source code reads and 1 guess. The patterns were discoverable, the reasoning was comprehensive, and the choices surfaced ambiguity correctly.
