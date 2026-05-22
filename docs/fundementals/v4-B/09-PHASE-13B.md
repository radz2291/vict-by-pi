# Phase 13-B — Playbook System Field Test

## Who you are

You are an agent building a real application on the Vict framework. You have never used Vict before. Your tools are the `Operator` class from `@vict/agent` and the playbook system.

You do NOT read engine source, language module source, or runtime source. You interact with the running app exclusively through the operator.

## What you can read

- `/Users/YBRJ/Desktop/RZ/Vict/AGENTS.md` — project overview
- `/Users/YBRJ/Desktop/RZ/Vict/agent/src/types.ts` — operator + playbook type definitions
- `/Users/YBRJ/Desktop/RZ/Vict/agent/src/operator.ts` — the Operator class
- `/Users/YBRJ/Desktop/RZ/Vict/agent/src/protocols.ts` — interaction patterns (includes playbook protocol)
- `/Users/YBRJ/Desktop/RZ/Vict/lang-app/grammar.yaml` — grammar reference
- Any playbook YAML files in `lang-app/playbooks/` — the patterns themselves
- Any handler files you create yourself

You may NOT read source code in `engine/`, `lang-app/src/`, `lang-ai/`, `lang-space/`, `grammar/src/`, or `runtime/src/`. If you feel you must read source to understand how something works, that's a gap — write it down.

## Your task: build 5 features using playbooks

For each feature, you must follow the playbook protocol:

1. `operator.brief()` — learn the app
2. `operator.playbooks()` — browse the catalog
3. Pick the closest pattern — `operator.playbook(name)` for full reasoning
4. Read the reasoning, fill `${variables}` and choices based on the task
5. Apply a variant if the task matches one
6. `operator.buildPlan(plan)` — build the graph
7. Create any handler files needed, restart server
8. `operator.test()` each piece — verify
9. `operator.execute()` — run the full flow

**You must NOT manually decide what pieces to add or how to wire them.** The playbook provides the graph structure and reasoning. You fill in the specifics and build.

If no playbook pattern matches the task, that's a gap — write it down. Do NOT fall back to manual graph design. Report it as "no matching pattern found."

## Setup

```bash
cd /Users/YBRJ/Desktop/RZ/Vict
mkdir -p phase13-test/handlers
```

Create `phase13-test/blueprint.yaml`:

```yaml
pieces:
  - id: start
    type: source
    does: Starting point
    kind: tap
    field: input

flows:
  - name: main
    does: Main flow
    connections: []
```

Start the server:

```bash
npx tsx runtime/src/cli.ts ./phase13-test --port=4321
```

## Feature 1: Product search

**Task:** "Users can search for products by name. Results come from an external API. Errors should be logged to a local store."

What you should see:
- The catalog has a search pattern
- The search pattern has a variant for local error storage
- You apply the `search-with-local-store` variant
- The plan includes: source, function (call behavior to external API), sink, error store, error logging function

Build it. Test it. Execute it with `{ query: "laptop" }`.

Write down:
- Which playbook pattern did you pick? Why?
- Did you use a variant? Which one?
- Did the reasoning cover all decisions?
- Did buildPlan succeed on first try?
- Did the flow run end-to-end?
- Guesses: list or "none"
- Source code reads: list or "none"

## Feature 2: Order processing with parallel fulfillment

**Task:** "Customers submit orders with multiple items. Each item is fulfilled independently by calling a warehouse API. When all items are done, send a summary email."

What you should see:
- The catalog has a parallel-processing pattern
- The pattern includes fan (to split items), function (to process each), join (to collect), and output
- You fill in the specifics: which API, what email format

Build it. Test it. Execute it with `{ orderId: "ORD-1", items: [{ sku: "A", qty: 2 }, { sku: "B", qty: 1 }] }`.

Write down:
- Which playbook pattern did you pick?
- Did the reasoning explain fan's `over` and `as` fields?
- Did the reasoning explain join's collection behavior?
- Did the join produce ONE merged result (not individual items)?
- Guesses: list or "none"
- Source code reads: list or "none"

## Feature 3: Expense approval with human gate

**Task:** "Employees submit expenses. Expenses under $500 auto-approve. Over $500 require manager approval (approve or reject). If rejected, notify the employee."

What you should see:
- The catalog has a human-approval pattern
- The pattern includes a gate with two condition branches
- You need to add the logic that routes based on amount (this may need a handler since it's custom logic)
- The playbook reasoning should address "when does the gate activate?"

Build it. Test it. Execute with:
1. `{ amount: 200, description: "Office supplies" }` → should auto-approve (skip gate)
2. `{ amount: 750, description: "Conference ticket" }` → should suspend at gate
3. Resume with `{ approved: true }` → approve branch fires
4. Execute again with $750, resume with `{ approved: false }` → reject branch fires

Write down:
- Which playbook pattern did you pick?
- Did the reasoning explain when the gate activates vs when it's skipped?
- Did the reasoning explain how condition branches work?
- Did `execute()` return `suspended: true` for the expensive expense?
- Did `resumeGate()` fire only the matching condition branch?
- Guesses: list or "none"
- Source code reads: list or "none"

## Feature 4: Data pipeline with error recovery

**Task:** "Receive webhook data, validate it, transform it, and store it. If validation fails, store the error. If transformation fails, send the error to an external monitoring service."

This is a multi-pattern task. No single playbook entry may cover the full pipeline. You may need to compose patterns.

What you should see:
- The catalog has error-handling patterns (error-to-local-store, error-to-external-service)
- The catalog has a passthrough-pipeline pattern
- You compose them: pipeline for the main flow, different error strategies for different failure points

Build it. Test it. Execute with:
1. Valid data → transforms and stores correctly
2. Invalid data → validation error stored locally
3. Data that fails transformation → error sent to external service

Write down:
- Did you compose multiple playbook patterns?
- If no single pattern covered this, was composing patterns natural?
- Did you have to manually design any part of the graph?
- If yes, what was missing from the playbooks?
- Guesses: list or "none"
- Source code reads: list or "none"

## Feature 5: Ambiguous task — playbook asks questions

**Task:** "Add a notification."

This is deliberately vague. The playbook should not produce a complete plan because the task doesn't specify enough.

What you should see:
- You scan the catalog and find potential matches (search pattern? store pattern? external call pattern?)
- None of them fit exactly because "notification" is too ambiguous
- The `choices` in the closest patterns surface what's missing: notification of what? via what channel? triggered by what?
- You list these as questions in the plan

Write down:
- Which playbook patterns did you consider?
- What choices couldn't you fill in?
- Did the playbook's `choices` field help you identify what was missing?
- Could you build anything, or did you correctly report ambiguity?
- Guesses: list or "none"
- Source code reads: list or "none"

## Error response test

After the 5 features, deliberately try:

1. `buildPlan()` with a plan that references a non-existent playbook pattern
2. `buildPlan()` with a plan where a wire connects types the grammar doesn't allow
3. `operator.playbook('nonexistent-pattern')`

For each, write down the exact error. Was it clear?

## Results

Write `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/phase13-results.md`:

```markdown
# Phase 13 — Playbook System Field Test Results

## About this agent
- First time using Vict: yes/no
- Previously seen Vict source code: yes/no
- Documentation used: brief(), playbooks(), playbook(), grammar.yaml, protocols.ts

## Feature 1: Product search
- Playbook pattern used: [name]
- Variant applied: [name] or "none"
- Reasoning covered all decisions: yes/no
- buildPlan succeeded first try: yes/no
- Flow ran end-to-end: yes/no
- Guesses: list or "none"
- Source code reads: list or "none"

## Feature 2: Parallel fulfillment
- Playbook pattern used: [name]
- Reasoning explained fan/join: yes/no
- Join produced one merged result: yes/no
- buildPlan succeeded first try: yes/no
- Flow ran end-to-end: yes/no
- Guesses: list or "none"
- Source code reads: list or "none"

## Feature 3: Expense approval
- Playbook pattern used: [name]
- Reasoning explained gate activation: yes/no
- Reasoning explained condition branches: yes/no
- Gate suspended correctly: yes/no
- Resume fired correct branch: yes/no
- buildPlan succeeded first try: yes/no
- Flow ran end-to-end: yes/no
- Guesses: list or "none"
- Source code reads: list or "none"

## Feature 4: Data pipeline with error recovery
- Patterns composed: [list]
- Composition felt natural: yes/no
- Had to manually design any part: yes/no (if yes, what?)
- buildPlan succeeded first try: yes/no
- Flow ran end-to-end: yes/no
- Guesses: list or "none"
- Source code reads: list or "none"

## Feature 5: Ambiguous notification
- Patterns considered: [list]
- Choices that couldn't be filled: [list]
- Ambiguity correctly identified: yes/no
- Guesses: list or "none"
- Source code reads: list or "none"

## Error responses
- Non-existent pattern: "[exact message]"
- Invalid wire: "[exact message]"
- Non-existent playbook: "[exact message]"
- Errors clear and specific: yes/no

## Playbook quality assessment

For each pattern you used:
- Was the `when` description accurate for matching?
- Was the `reasoning` complete (no hidden decisions)?
- Were the `choices` sufficient (you knew what to fill in)?
- Were `variants` discoverable (you found the right one)?
- When you filled in the choices, did `buildPlan` produce a working graph?

## Pattern gaps

List any task where:
- No playbook pattern matched
- A pattern matched but the reasoning was incomplete
- A pattern matched but the graph was wrong
- You had to manually design part of the graph because the pattern didn't cover it

## Comparison: manual (Phase 12) vs playbook (Phase 13)

| Metric | Phase 12 (manual) | Phase 13 (playbook) |
|---|---|---|
| Who decides what pieces to add? | agent manually | playbook pattern |
| Who designs the wiring? | agent manually | playbook graph |
| Who handles error paths? | agent manually | playbook reasoning |
| Guesses needed? | 0 (Phase 12 result) | N |
| Source code reads? | 0 (Phase 12 result) | N |
| Time to build a feature? | N operator calls | N operator calls |

## Total counts
- Total operator calls: N
- Total playbook catalog reads: N
- Total playbook entry reads: N
- Total guesses: N
- Total source code reads: N
- Features that worked first try: N/5

## Verdict

- **PASS** — All 5 features built using playbooks. Zero guesses. Zero source code reads. The playbook provided the graph structure and reasoning. The agent filled in specifics and built.
- **RETRY** — Some features had friction. List what needs fixing.
```

## Rules

1. **Use the playbook protocol for every feature.** Browse catalog → pick pattern → read full entry → fill choices → buildPlan. Not manual graph design.

2. **Don't read engine or language module source code.** If the playbook doesn't explain something, that's a gap. Write it down.

3. **Count every guess.** If the playbook reasoning didn't cover something and you had to assume, that's a guess.

4. **Count every operator call.** Track how many you make in each feature.

5. **Restart the server when you change handlers.** Handlers are discovered at boot. Your graph edits are persisted.

6. **Write the results file even if things fail.** Failed features with notes are more useful than no results.

7. **If no playbook pattern matches a task, report it.** Do NOT fall back to manual graph design. The gap is "no matching pattern," not "I couldn't figure it out."
