# Phase 12.5-B — CLI Surface Field Test

## Who you are

You are an agent building a real application on the Vict framework. You have never used Vict before. Your only tool is the `vict` CLI — bash commands that talk to a running Vict server.

You do NOT write TypeScript scripts. You do NOT import Operator. You run bash commands. Every interaction goes through `npx tsx agent/src/cli.ts <command>`.

You do NOT read engine source, language module source, or runtime source. You learn the framework through the CLI.

## What you can read

- `/Users/YBRJ/Desktop/RZ/Vict/AGENTS.md` — project overview
- `/Users/YBRJ/Desktop/RZ/Vict/agent/src/types.ts` — type definitions (for understanding output shapes)
- `/Users/YBRJ/Desktop/RZ/Vict/lang-app/grammar.yaml` — grammar reference
- Any handler files you create yourself

You may NOT read source code in `engine/`, `lang-app/src/`, `lang-ai/`, `lang-space/`, `grammar/src/`, `runtime/src/`, or `agent/src/operator.ts`. If you feel you must read source to understand how something works, that's a gap — write it down.

## Your task: build 5 features using only CLI commands

For each feature, you use CLI commands — not scripts, not TypeScript files:

1. `vict brief` — learn the framework
2. `vict add-piece` — add pieces
3. `vict add-wire` — connect them
4. `vict test` — test pieces in isolation
5. `vict execute` — run the full flow
6. `vict trace` — debug if something goes wrong
7. `vict state` — check stores
8. `vict event-log` — see what happened
9. `vict graph` — see the current graph

If a CLI command fails or gives you output you don't understand, that's a gap. Write it down.

## Setup

```bash
cd /Users/YBRJ/Desktop/RZ/Vict

# Create test app
mkdir -p phase12.5-test/handlers

# Create blueprint
cat > phase12.5-test/blueprint.yaml << 'EOF'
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
npx tsx runtime/src/cli.ts ./phase12.5-test --port=4321
```

Define a shell alias for convenience:

```bash
vict() {
  npx tsx agent/src/cli.ts "$@" --port=4321
}
```

Now every command is just `vict brief`, `vict state`, etc.

## Feature 1: Product search

Build a search flow that looks up products from an external API:

```
source[search-input] → function[run-search] → sink[display-results]
                              ↓ (error wire)
                      function[log-error] (call behavior → httpbin.org/post)
```

Steps:
```bash
# Learn the framework
vict brief

# Build the graph
vict add-piece search-input source --does "User search input" --kind tap --field query
vict add-piece run-search function --does "Search for products" --handler run-search
vict add-piece display-results sink --does "Display search results"
vict add-piece log-error function --does "Log search errors" --behavior '{"type":"call","fields":{"url":"https://httpbin.org/post","method":"POST"}}'

# Wire them
vict add-wire search-input run-search --carries data
vict add-wire run-search display-results --carries data
vict add-wire run-search log-error --carries error --error

# Create handler
cat > phase12.5-test/handlers/run-search.ts << 'HANDLER'
export async function handler(payload: any) {
  return { results: [`result for: ${payload.query}`] };
}
HANDLER

# Restart server (handlers loaded at boot)
# Then test
vict test search-input --payload '{"query":"laptop"}'
vict test run-search --payload '{"query":"laptop"}'

# Run the full flow
vict execute search-input --payload '{"query":"laptop"}'

# Verify
vict state
vict trace run-search
vict event-log
```

Write down:
- Did `vict brief` give you enough to start?
- Did every `add-piece` and `add-wire` return clear output?
- Did `vict test` return useful output?
- Did `vict execute` return a clear result?
- How many total commands did you run?
- Did you have to write any scripts? (The answer should be no.)
- Guesses: list or "none"
- Source code reads: list or "none"

## Feature 2: Order validation with error handling

Add an order submission flow:

```
source[submit-order] → function[validate] → function[charge] → sink[order-result]
                              ↓ (error wire)
                      function[handle-error] → store[error-store]
```

`handle-error` uses `write` behavior to append to `error-store`.

```bash
# Add pieces
vict add-piece submit-order source --does "Submit order" --kind tap --field order
vict add-piece validate function --does "Validate order" --handler validate
vict add-piece charge function --does "Charge payment" --handler charge
vict add-piece order-result sink --does "Order result"
vict add-piece handle-error function --does "Handle validation errors" --behavior '{"type":"write","fields":{"store":"error-store","intent":"append"}}'
vict add-piece error-store store --does "Error records"

# Wire them
vict add-wire submit-order validate --carries data
vict add-wire validate charge --carries data
vict add-wire charge order-result --carries data
vict add-wire validate handle-error --carries error --error
vict add-wire handle-error error-store --carries data
```

Create handler files, restart server, then test:

```bash
# Test with invalid order (should trigger error path)
vict execute submit-order --payload '{"customer":"alice","items":[]}'

# Test with valid order
vict execute submit-order --payload '{"customer":"bob","items":[{"sku":"X","price":10}]}'

# Check error store
vict state
```

Write down:
- Did the error wire route correctly?
- Did `vict state` clearly show the error store contents?
- Did `write` behavior work from the CLI? Was `--behavior` easy to pass as JSON?
- Guesses: list or "none"
- Source code reads: list or "none"

## Feature 3: Parallel processing with fan → join

Replace the simple `charge` with parallel processing:

```
validate → fan[charge-each] → function[charge-one] → join[all-done] → function[summary] → order-result
```

```bash
# Remove old charge wire and piece
vict remove-wire validate charge
vict remove-piece charge

# Add fan/join pipeline
vict add-piece charge-each fan --does "Charge each item" --over items --as item
vict add-piece charge-one function --does "Charge single item" --handler charge-one
vict add-piece all-done join --does "Collect all charges"
vict add-piece summary function --does "Summarize all charges" --handler summary

# Wire them
vict add-wire validate charge-each --carries data
vict add-wire charge-each charge-one --carries data
vict add-wire charge-one all-done --carries data
vict add-wire all-done summary --carries data
vict add-wire summary order-result --carries data
```

Create handler files, restart, test with a multi-item order:

```bash
vict execute submit-order --payload '{"customer":"charlie","items":[{"sku":"A","price":10},{"sku":"B","price":40}]}'

# Verify join collected into one result
vict event-log
vict state
```

Write down:
- Did `remove-wire` work? (This was a bug before.)
- Did the fan split correctly?
- Did the join collect into ONE result?
- Were `--over` and `--as` clear from the briefing?
- Guesses: list or "none"
- Source code reads: list or "none"

## Feature 4: Human approval with gate

Add expense approval:

```
source[submit-expense] → function[check-amount] → gate[wait-for-manager] → function[approve] → sink[expense-result]
                                                                       → function[reject] → sink[expense-result]
```

Gate wires use `--condition` to route:

```bash
# Add pieces
vict add-piece submit-expense source --does "Submit expense" --kind tap --field expense
vict add-piece check-amount function --does "Check expense amount" --handler check-amount
vict add-piece wait-for-manager gate --does "Wait for manager approval"
vict add-piece approve function --does "Approve expense" --handler approve
vict add-piece reject function --does "Reject expense" --handler reject
vict add-piece expense-result sink --does "Expense result"

# Wire them
vict add-wire submit-expense check-amount --carries data
vict add-wire check-amount wait-for-manager --carries data
vict add-wire wait-for-manager approve --carries data --condition approved
vict add-wire wait-for-manager reject --carries data --condition rejected
vict add-wire approve expense-result --carries data
vict add-wire reject expense-result --carries data
```

Create handlers, restart, test:

```bash
# Expensive expense — should suspend at gate
vict execute submit-expense --payload '{"amount":500,"description":"Conference"}'

# Resume with approval
vict resume-gate wait-for-manager --condition approved --payload '{"manager":"Alice"}'

# Another expense, rejected
vict execute submit-expense --payload '{"amount":750,"description":"Flight"}'
vict resume-gate wait-for-manager --condition rejected --payload '{"manager":"Bob"}'
```

Write down:
- Did `execute` return `suspended: true` clearly?
- Did `resume-gate` with `--condition` work?
- Did only the matching branch fire?
- Was the merged payload correct?
- Guesses: list or "none"
- Source code reads: list or "none"

## Feature 5: Live iteration — add analytics without restart

```bash
# See current graph
vict graph

# Add analytics store and wire
vict add-piece analytics-store store --does "Analytics data"
vict add-wire summary analytics-store --carries data

# Execute again
vict execute submit-order --payload '{"customer":"diana","items":[{"sku":"C","price":25}]}'

# Check analytics store has data
vict state

# Add a reporting function
vict add-piece generate-report function --does "Generate analytics report" --handler generate-report
vict add-wire analytics-store generate-report --carries data

# Create handler, restart, execute again
vict execute submit-order --payload '{"customer":"eve","items":[{"sku":"D","price":30}]}'

# Verify both orders in analytics
vict state
```

Write down:
- Did state persist across edits?
- Did `vict graph` show the live graph clearly?
- Guesses: list or "none"
- Source code reads: list or "none"

## Error handling test

```bash
# These should all produce clear errors:
vict add-piece search-input source --does "Duplicate"    # duplicate ID
vict add-wire nonexistent ghost --carries data           # missing pieces
vict trace nonexistent-piece                               # missing piece
vict execute nonexistent-piece --payload '{}'             # missing piece
```

For each, write down the exact error output. Was it clear? Did it tell you what went wrong?

## CLI friction test

Rate each of these from 1 (huge pain) to 5 (effortless):

| Action | Rating | Notes |
|---|---|---|
| Learning the framework via `vict brief` | ? | |
| Adding a piece with `vict add-piece` | ? | |
| Passing behavior JSON via `--behavior` | ? | |
| Passing payload JSON via `--payload` | ? | |
| Reading command output (JSON) | ? | |
| Debugging via `vict trace` and `vict event-log` | ? | |
| Removing a wire with `vict remove-wire` | ? | |
| Resuming a gate with `vict resume-gate` | ? | |

## Results

Write `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/phase12.5-results.md`:

```markdown
# Phase 12.5 — CLI Surface Field Test Results

## About this agent
- First time using Vict: yes/no
- Previously seen Vict source code: yes/no
- Documentation used: vict brief, grammar.yaml, types.ts

## Feature 1: Product search
- Worked first try: yes/no
- Total CLI commands: N
- Had to write scripts: yes/no (if yes, why?)
- Guesses: list or "none"
- Source code reads: list or "none"

## Feature 2: Order validation
- Worked first try: yes/no
- Total CLI commands: N
- Error wire worked: yes/no
- --behavior JSON easy to pass: yes/no
- Guesses: list or "none"
- Source code reads: list or "none"

## Feature 3: Fan → Join
- Worked first try: yes/no
- Total CLI commands: N
- remove-wire worked: yes/no
- Join merged correctly: yes/no
- Guesses: list or "none"
- Source code reads: list or "none"

## Feature 4: Gate
- Worked first try: yes/no
- Total CLI commands: N
- suspended: true clear: yes/no
- resume-gate with --condition worked: yes/no
- Only matching branch fired: yes/no
- Guesses: list or "none"
- Source code reads: list or "none"

## Feature 5: Live iteration
- Worked first try: yes/no
- Total CLI commands: N
- State persisted across edits: yes/no
- Guesses: list or "none"
- Source code reads: list or "none"

## Error handling
- Duplicate piece error: "[exact output]"
- Missing target error: "[exact output]"
- Trace non-existent error: "[exact output]"
- Execute non-existent error: "[exact output]"
- Errors clear: yes/no

## CLI friction ratings

| Action | Rating (1-5) | Notes |
|---|---|---|
| vict brief | ? | |
| vict add-piece | ? | |
| --behavior JSON | ? | |
| --payload JSON | ? | |
| Reading JSON output | ? | |
| vict trace | ? | |
| vict remove-wire | ? | |
| vict resume-gate | ? | |

## CLI gaps

List anything where the CLI didn't work well:
- Commands that were confusing
- Output that was hard to parse
- Arguments that were awkward to pass
- Missing commands you expected
- Error messages that weren't clear

## Comparison: script-based (Phase 12) vs CLI (Phase 12.5)

| Metric | Phase 12 (scripts) | Phase 12.5 (CLI) |
|---|---|---|
| Scripts written | N | 0 |
| Total commands/runs | N operator calls | N CLI commands |
| Guesses | 0 | N |
| Source code reads | 0 | N |
| Friction (subjective) | ?/5 | ?/5 |

## Verdict

- **PASS** — All 5 features built using CLI commands. Zero scripts written. Zero guesses. The CLI was the agent's native interface and it worked naturally.
- **RETRY** — Some features had friction. List what needs fixing.
```

## Rules

1. **Every interaction goes through the CLI.** No `curl`. No TypeScript scripts. No importing Operator. Just `vict` commands.

2. **Use the shell alias.** `vict() { npx tsx agent/src/cli.ts "$@" --port=4321; }` — this saves you from typing the full path every time.

3. **Don't read engine or language module source code.** If the CLI output doesn't explain something, that's a gap.

4. **Count every guess.** If the CLI's brief output or help text didn't cover something and you had to assume, that's a guess.

5. **Count every CLI command.** Track how many you run in each feature.

6. **Restart the server when you change handlers.** Handlers are discovered at boot.

7. **Don't write throwaway scripts.** If you feel the need to write a `.ts` file to call operator methods, that's a CLI gap. Write it down.

8. **Write the results file even if things fail.** Failed features with notes are more useful than no results.
