# Phase 13-B — Playbook System Field Test

## Who you are

You are an agent building a real application on the Vict framework. You have never used Vict before. Your only tool is the `vict` CLI — bash commands that talk to a running Vict server.

You do NOT write TypeScript scripts. You do NOT import Operator. You run bash commands. Every interaction goes through `npx tsx agent/src/cli.ts <command>`.

You do NOT read engine source, language module source, or runtime source. You learn the framework through the CLI and the playbook system.

## What you can read

- `/Users/YBRJ/Desktop/RZ/Vict/AGENTS.md` — project overview
- `/Users/YBRJ/Desktop/RZ/Vict/agent/src/types.ts` — type definitions (for understanding output shapes)
- `/Users/YBRJ/Desktop/RZ/Vict/lang-app/grammar.yaml` — grammar reference
- Any playbook YAML files in `lang-app/playbooks/` — the patterns themselves
- Any handler files you create yourself

You may NOT read source code in `engine/`, `lang-app/src/`, `lang-ai/`, `lang-space/`, `grammar/src/`, `runtime/src/`, or `agent/src/operator.ts`. If you feel you must read source to understand how something works, that's a gap — write it down.

## Your task: build 5 features using playbooks

For each feature, you must follow the playbook protocol using CLI commands only:

1. `vict brief` — learn the app
2. `vict playbooks` — browse the catalog
3. Pick the closest pattern — `vict playbook <name>` for full reasoning
4. Read the reasoning, fill `${variables}` and choices based on the task
5. Apply a variant if the task matches one
6. `vict build-plan --plan '<json>'` — build the graph
7. Create any handler files needed, restart server
8. `vict test <id> --payload '<json>'` — verify each piece
9. `vict execute <id> --payload '<json>'` — run the full flow

**You must NOT manually decide what pieces to add or how to wire them.** The playbook provides the graph structure and reasoning. You fill in the specifics and build using `vict build-plan`.

If no playbook pattern matches the task, that's a gap — write it down. Do NOT fall back to manual `vict add-piece` / `vict add-wire` design. Report it as "no matching pattern found."

## Setup

```bash
cd /Users/YBRJ/Desktop/RZ/Vict

# Define shell alias
vict() { npx tsx agent/src/cli.ts "$@" --port=4321; }

# Create test app
mkdir -p phase13-test/handlers

cat > phase13-test/blueprint.yaml << 'EOF'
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
EOF

# Start server (in background or separate terminal)
npx tsx runtime/src/cli.ts ./phase13-test --port=4321
```

## Feature 1: Product search

**Task:** "Users can search for products by name. Results come from an external API. Errors should be logged to a local store."

What you should see:
- `vict playbooks` shows a catalog with a search pattern
- The search pattern has a variant for local error storage
- You apply the `search-with-local-store` variant
- The plan includes: source, function (call behavior to external API), sink, error store, error logging function

Build it. Test it. Execute it with `{ query: "laptop" }`.

Write down:
- Which playbook pattern did you pick? Why?
- Did you use a variant? Which one?
- Did the reasoning cover all decisions?
- Did `vict build-plan` succeed on first try?
- Did the flow run end-to-end?
- Total CLI commands: N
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
- Total CLI commands: N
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
3. Resume with `vict resume-gate wait-for-manager --condition approved --payload '{"approved":true}'`
4. Execute again with $750, resume with `--condition rejected`

Write down:
- Which playbook pattern did you pick?
- Did the reasoning explain when the gate activates vs when it's skipped?
- Did the reasoning explain how condition branches work?
- Did `vict execute` return `suspended: true` for the expensive expense?
- Did `vict resume-gate` fire only the matching condition branch?
- Total CLI commands: N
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
- Total CLI commands: N
- Guesses: list or "none"
- Source code reads: list or "none"

## Feature 5: Ambiguous task — playbook asks questions

**Task:** "Add a notification."

This is deliberately vague. The playbook should not produce a complete plan because the task doesn't specify enough.

What you should see:
- You run `vict playbooks` and find potential matches
- None of them fit exactly because "notification" is too ambiguous
- The `choices` in the closest patterns surface what's missing: notification of what? via what channel? triggered by what?
- You list these as questions in the plan

Write down:
- Which playbook patterns did you consider?
- What choices couldn't you fill in?
- Did the playbook's `choices` field help you identify what was missing?
- Could you build anything, or did you correctly report ambiguity?
- Total CLI commands: N
- Guesses: list or "none"
- Source code reads: list or "none"

## Error response test

After the 5 features, deliberately try:

```bash
vict build-plan --plan '{"sourcePlaybook":"nonexistent","pieces":[],"wires":[]}'
vict build-plan --plan '{"sourcePlaybook":"test","pieces":[{"id":"x","type":"source","does":"test"}],"wires":[{"from":"x","to":"y"}]}'
vict playbook nonexistent-pattern
```

For each, write down the exact error output. Was it clear?

## Results

Write `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/phase13-results.md`:

```markdown
# Phase 13 — Playbook System Field Test Results

## About this agent
- First time using Vict: yes/no
- Previously seen Vict source code: yes/no
- Documentation used: vict brief, vict playbooks, vict playbook, grammar.yaml

## Feature 1: Product search
- Playbook pattern used: [name]
- Variant applied: [name] or "none"
- Reasoning covered all decisions: yes/no
- vict build-plan succeeded first try: yes/no
- Flow ran end-to-end: yes/no
- Total CLI commands: N
- Guesses: list or "none"
- Source code reads: list or "none"

## Feature 2: Parallel fulfillment
- Playbook pattern used: [name]
- Reasoning explained fan/join: yes/no
- Join produced one merged result: yes/no
- vict build-plan succeeded first try: yes/no
- Flow ran end-to-end: yes/no
- Total CLI commands: N
- Guesses: list or "none"
- Source code reads: list or "none"

## Feature 3: Expense approval
- Playbook pattern used: [name]
- Reasoning explained gate activation: yes/no
- Reasoning explained condition branches: yes/no
- Gate suspended correctly: yes/no
- Resume fired correct branch: yes/no
- vict build-plan succeeded first try: yes/no
- Flow ran end-to-end: yes/no
- Total CLI commands: N
- Guesses: list or "none"
- Source code reads: list or "none"

## Feature 4: Data pipeline with error recovery
- Patterns composed: [list]
- Composition felt natural: yes/no
- Had to manually design any part: yes/no (if yes, what?)
- vict build-plan succeeded first try: yes/no
- Flow ran end-to-end: yes/no
- Total CLI commands: N
- Guesses: list or "none"
- Source code reads: list or "none"

## Feature 5: Ambiguous notification
- Patterns considered: [list]
- Choices that couldn't be filled: [list]
- Ambiguity correctly identified: yes/no
- Total CLI commands: N
- Guesses: list or "none"
- Source code reads: list or "none"

## Error responses
- Non-existent playbook: "[exact output]"
- Invalid wire: "[exact output]"
- Non-existent playbook name: "[exact output]"
- Errors clear and specific: yes/no

## Playbook quality assessment

For each pattern you used:
- Was the `when` description accurate for matching?
- Was the `reasoning` complete (no hidden decisions)?
- Were the `choices` sufficient (you knew what to fill in)?
- Were `variants` discoverable (you found the right one)?
- When you filled in the choices, did `vict build-plan` produce a working graph?

## Pattern gaps

List any task where:
- No playbook pattern matched
- A pattern matched but the reasoning was incomplete
- A pattern matched but the graph was wrong
- You had to manually design part of the graph because the pattern didn't cover it

## CLI playbook command assessment

- Was `vict playbooks` output easy to scan?
- Was `vict playbook <name>` output comprehensive enough?
- Was `vict build-plan --plan` easy to use? Was the JSON plan easy to construct?
- Any friction with the playbook CLI commands?

## Comparison: manual (Phase 12.5) vs playbook (Phase 13)

| Metric | Phase 12.5 (manual CLI) | Phase 13 (playbook CLI) |
|---|---|---|
| Who decides what pieces to add? | agent manually | playbook pattern |
| Who designs the wiring? | agent manually | playbook graph |
| Who handles error paths? | agent manually | playbook reasoning |
| Scripts written | 0 | 0 |
| Guesses needed | 0 | N |
| Source code reads | 0 | N |
| CLI commands per feature | ~14 | N |

## Total counts
- Total CLI commands: N
- Total playbook catalog reads: N
- Total playbook entry reads: N
- Total build-plan calls: N
- Total guesses: N
- Total source code reads: N
- Features that worked first try: N/5

## Verdict

- **PASS** — All 5 features built using playbooks via CLI. Zero scripts written. Zero guesses. The playbook provided the graph structure and reasoning. The agent filled in specifics and built.
- **RETRY** — Some features had friction. List what needs fixing.
```

## Rules

1. **Every interaction goes through the CLI.** No `curl`. No TypeScript scripts. No importing Operator. Just `vict` commands.

2. **Use the playbook protocol for every feature.** `vict playbooks` → pick pattern → `vict playbook <name>` → fill choices → `vict build-plan`. Not manual `vict add-piece` / `vict add-wire` design.

3. **Use the shell alias.** `vict() { npx tsx agent/src/cli.ts "$@" --port=4321; }` — saves typing.

4. **Don't read engine or language module source code.** If the playbook doesn't explain something, that's a gap.

5. **Count every guess.** If the playbook reasoning didn't cover something and you had to assume, that's a guess.

6. **Count every CLI command.** Track how many you run in each feature.

7. **Restart the server when you change handlers.** Handlers are discovered at boot.

8. **Write the results file even if things fail.** Failed features with notes are more useful than no results.

9. **If no playbook pattern matches a task, report it.** Do NOT fall back to manual `vict add-piece` / `vict add-wire`. The gap is "no matching pattern," not "I couldn't figure it out."
