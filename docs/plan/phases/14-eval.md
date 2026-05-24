# Phase 14 — Healer Field Test: Diagnose and Fix Broken Flows

You are an agent working with a Vict application. Your job is to diagnose and fix broken flows using the healer — `vict diagnose` and `vict heal`. You have never used the healer before. Your tools are the `vict` CLI commands.

Your task: build 5 features, then break them on purpose, then diagnose and fix the breaks.

## What you can read

- `/Users/YBRJ/Desktop/RZ/Vict/AGENTS.md` — project overview
- `/Users/YBRJ/Desktop/RZ/Vict/agent/src/types.ts` — type definitions (Briefing, Diagnosis, Symptom, etc.)
- `/Users/YBRJ/Desktop/RZ/Vict/lang-app/grammar.yaml` — piece types, behaviors, connection rules

You may NOT read source code in `engine/`, `lang-app/src/`, `lang-ai/`, `lang-space/`, `grammar/src/`, `runtime/src/`, or `agent/src/operator.ts`, `agent/src/cli.ts`, `agent/src/healer.ts`. If you feel you must read source to understand how diagnose or heal works, that's a gap — write it down.

## What you can use

All `vict` CLI commands:

```
vict brief                          Learn the app
vict state                          Full app state
vict pieces                         List pieces
vict stores                         Show stores
vict graph                         Show graph as YAML
vict trace <id>                     Trace from a piece
vict add-piece <id> <type>          Add a piece
vict add-wire <from> <to>           Add a wire
vict remove-piece <id>              Remove a piece
vict remove-wire <from> <to>         Remove a wire
vict test <id> --payload <json>     Test piece in isolation
vict execute <id> --payload <json>  Execute full flow
vict check --yaml <yaml>            Validate blueprint
vict resume-gate <id>               Resume suspended gate
vict event-log                      Read event log
vict clear-log                      Clear event log
vict playbooks                      List playbook catalog
vict playbook <name>                Read playbook entry
vict build-plan --plan <json>       Build graph from plan
vict diagnose <id>                  Diagnose a broken piece
vict heal --diagnosis <json>        Apply diagnosis and fix
```

## Setup

```bash
cd /Users/YBRJ/Desktop/RZ/Vict
mkdir -p phase14-field-test/handlers
```

Create `phase14-field-test/blueprint.yaml`:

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
npx tsx runtime/src/cli.ts ./phase14-field-test --port=4321
```

After creating or editing handler files, restart the server. Your graph edits are persisted to `blueprint.yaml`.

## Part 1: Build 3 working flows

Use playbooks and `vict build-plan` to build these 3 flows. This gives you a working app to break later.

### Feature 1: Product search with error handling

Use the `search-with-external-api` playbook pattern (or `search-with-local-store` variant). Build:

```
source[search-input] → function[run-search] → sink[show-results]
                                ↓ (error wire)
                        function[log-error] (write behavior → error-store)
```

- `search-input`: source, kind: tap, field: query
- `run-search`: function, handler that searches products (mock: return matching items from a list)
- `show-results`: sink
- `log-error`: function, write behavior targeting `error-store`
- `error-store`: store

Test: Execute from `search-input` with `{ "query": "laptop" }`. Verify results appear and error-store is empty (no errors).

Test error path: Execute with `{ "query": "" }` or create a handler that intentionally throws on certain inputs. Verify errors appear in error-store.

### Feature 2: Order processing with parallel fulfillment

Use the `parallel-processing` playbook pattern. Build:

```
source[order-input] → function[prepare-items] → fan[split-items] → function[fulfill-item] → join[collect-results] → function[build-summary] → sink[order-complete]
```

- `order-input`: source, kind: tap, field: order
- `prepare-items`: function, handler that wraps payload for fan (adds `items` array)
- `split-items`: fan, over: items, as: item
- `fulfill-item`: function, handler that processes each item
- `collect-results`: join
- `build-summary`: function, handler that formats the final summary
- `order-complete`: sink

Test: Execute from `order-input` with `{ "order": { "items": ["widget", "gadget"], "customer": "Alice" } }`. Verify one merged result at the sink.

### Feature 3: Expense approval with conditional gate

Use the `human-approval` playbook with the `conditional-gate-skip` variant. Build:

```
source[expense-input] → function[classify-expense] → function[route-by-amount] → gate[wait-for-manager] → function[approve] → sink[approved-output]
                                                      ↓ (condition: auto-approve)                   ↓ (condition: rejected)
                                              function[auto-approve] → sink[approved-output]    function[reject] → sink[rejected-output]
```

- `classify-expense`: function (mock: pass through)
- `route-by-amount`: function with route behavior, field: status, branches: { needs-review: "wait-for-manager", auto: "auto-approve", _: "auto-approve" }
- `wait-for-manager`: gate
- `approve`: function (mock: add "approved" field)
- `reject`: function (mock: add "rejected" field)
- `auto-approve`: function (mock: add "auto-approved" field)
- Plus sink pieces for output

Test: Execute cheap expense (auto-approve path), expensive expense (gate suspend), then resume with approved/rejected conditions.

### Record for Part 1

For each feature:
- Playbook used (name + variant if any)
- CLI commands used (count)
- Flow worked first try: yes/no
- Guesses: list or "none"
- Source code reads: list or "none"

---

## Part 2: Break and diagnose

Now introduce specific breaks into your working flows and use `vict diagnose` to identify the root cause.

### Break 1: Handler error

**What to break:** In the search flow, replace the `run-search` handler file content with something that throws:

```ts
export default function handler(payload: any) {
  throw new Error("Database connection failed");
}
```

Restart the server. Execute the search flow. It should fail.

**What to do:** Run `vict diagnose run-search`. The healer should:
1. Test the piece in isolation → handler-error symptom
2. Identify root cause: handler error
3. Propose a fix (replace handler or add error wire)

Record:
- Did `diagnose` identify the handler error as root cause?
- What was the confidence level?
- What fix did it propose?
- Did it correctly identify that the error wire to `log-error` already exists?

### Break 2: Missing error wire

**What to break:** In the order processing flow, remove the error wire from `fulfill-item` to its error handler (or if there isn't one, add a handler to `fulfill-item` that throws, then DON'T add an error wire).

```bash
vict remove-wire fulfill-item log-error
```

Execute the order flow. It should fail with an unhandled error.

**What to do:** Run `vict diagnose fulfill-item`. The healer should:
1. Test the piece → fails (handler throws)
2. Read trace → sees no error wire leaving the piece
3. Identify root cause: missing error wire
4. Propose fix: add wire with error: true

Record:
- Did `diagnose` identify the missing error wire?
- Did it distinguish between "handler error" (Break 1) and "missing error wire" (Break 2)?
- What fix did it propose?

### Break 3: Stuck gate

**What to break:** Execute the expense approval flow with an expensive item. The gate suspends. Now DON'T resume it — just leave it stuck.

**What to do:** Run `vict diagnose wait-for-manager`. The healer should:
1. Read state → gate is suspended
2. Identify root cause: gate stuck
3. Propose fix: resume-gate with a condition

Record:
- Did `diagnose` identify the stuck gate?
- Did it suggest resuming the gate?
- What was the confidence level?

### Break 4: Contract mismatch

**What to break:** In the search flow, change the `run-search` handler to expect a completely different input shape:

```ts
export default function handler(payload: any) {
  // Expects payload.searchQuery but source sends payload.query
  const query = payload.searchQuery;  // undefined!
  return { results: [] };
}
```

Don't restart yet. First, also change the input contract on `run-search` to something different than what `search-input` outputs. Or remove the input contract entirely.

Actually, simpler approach: add a new function `validate-search` between `search-input` and `run-search` that transforms the payload in a way `run-search` doesn't expect.

```bash
vict add-piece validate-search function --does "Validate search input" --input search-query --output validated-query
vict add-wire search-input validate-search --carries search-query
vict add-wire validate-search run-search --carries validated-query
vict remove-wire search-input run-search
```

Write a handler for `validate-search` that sends `{ validated: true, query: payload.query }` but `run-search` expects `{ query: string }` directly.

Execute the search. `run-search` receives a different shape than expected.

**What to do:** Run `vict diagnose run-search`. The healer should:
1. Test the piece → might pass (handler doesn't crash, just gets wrong data)
2. Read trace → sees `validate-search` feeding it data
3. Read event log → sees the data that arrived

Record:
- Did `diagnose` identify the contract mismatch?
- Or did it identify it as a generic handler error?
- What fix did it propose?

### Break 5: Multiple simultaneous breaks

**What to break:** In the search flow, introduce TWO breaks at once:
1. The `run-search` handler throws (Break 1)
2. The error wire from `run-search` to `log-error` is removed (Break 2)

Execute the search. Total failure — handler crashes AND error has nowhere to go.

**What to do:** Run `vict diagnose run-search`. The healer should:
1. Test the piece → handler error
2. Read trace → no error wire
3. Identify BOTH issues

Record:
- Did `diagnose` identify both symptoms?
- Did it prioritize which to fix first?
- What was the proposed fix?

---

## Part 3: Heal and verify

For each break diagnosis from Part 2, apply the fix using `vict heal`:

```bash
# Get the diagnosis
DIAGNOSIS=$(vict diagnose run-search)

# Review it — check the fix makes sense
echo "$DIAGNOSIS" | jq '.fix'

# Apply the fix
vict heal --diagnosis "$DIAGNOSIS"

# Or pass via stdin:
echo "$DIAGNOSIS" | vict heal --diagnosis -
```

After each heal:
1. Run `vict test <piece> --payload '<test-data>'` to verify the fix worked
2. Run `vict execute <source> --payload '<test-data>'` to verify end-to-end
3. Read `vict event-log` to check for errors
4. Run `vict state` to verify stores and pieces are correct

Record for each heal:
- Did the fix apply correctly?
- Did the post-fix test pass?
- Was `verified: true` in the heal result?
- If verification failed, what went wrong?

Then re-introduce the same break and try healing again to confirm reproducibility.

---

## Part 4: Multi-break recovery

### Scenario: Cascading failure

Build a 4-step pipeline:

```
source[input] → function[step-1] → function[step-2] → function[step-3] → sink[output]
```

Break `step-2` (handler throws) AND remove the error wire from `step-2` to its handler.

Run `vict diagnose step-2`. The healer should find both:
1. Handler error (the piece itself fails)
2. Missing error wire (no way to route the error)

Apply `vict heal`. Then:
1. But DON'T fix the handler yet — let the heal add the error wire first
2. Test `step-2` → still fails (handler still throws, but now error is caught)
3. Fix the handler manually
4. Restart the server
5. Test again → should pass

This tests whether heal applies partial fixes correctly and reports what's still broken.

### Scenario: Store overflow

Build a flow with a store that accumulates data:

```
source[feed] → function[process] → function[write-to-store] → store[data]
```

The `write-to-store` handler appends data on every execution. Execute the flow 20 times. The store fills up with duplicate data.

Run `vict diagnose write-to-store`. The healer should:
1. Read state → store has 20 entries
2. Identify: store is accumulating data (but this might be valid — the question is whether it's "full" or "overflowing")

Record:
- Did `diagnose` flag the store as a symptom?
- Was the confidence level appropriate? (This is ambiguous — the store might be intentional)
- What did it propose?

---

## Results

Write `/Users/YBRJ/Desktop/RZ/Vict/docs/work/evals/phase14-results.md`:

```markdown
# Phase 14 — Healer Field Test Results

## About this agent
- First time using Vict healer: yes
- Previously seen Vict source code: no (only AGENTS.md, types.ts, grammar.yaml)
- Documentation used: vict brief, vict diagnose, vict heal, grammar.yaml

## Part 1: Build flows
### Feature 1: Product search
- Playbook used: [name + variant]
- CLI commands: N
- Worked first try: yes/no
- Guesses: list or "none"
- Source code reads: list or "none"

### Feature 2: Order processing
- Playbook used: [name + variant]
- CLI commands: N
- Worked first try: yes/no
- Guesses: list or "none"
- Source code reads: list or "none"

### Feature 3: Expense approval
- Playbook used: [name + variant]
- CLI commands: N
- Worked first try: yes/no
- Guesses: list or "none"
- Source code reads: list or "none"

## Part 2: Break and diagnose
### Break 1: Handler error
- Diagnose identified handler error: yes/no
- Root cause: [what diagnose said]
- Confidence: high/medium/low
- Fix proposed: [what diagnose proposed]
- Correct identification that error wire already exists: yes/no/n/a

### Break 2: Missing error wire
- Diagnose identified missing error wire: yes/no
- Distinguished from Break 1 (handler error alone): yes/no
- Fix proposed: [what diagnose proposed]

### Break 3: Stuck gate
- Diagnose identified stuck gate: yes/no
- Proposed resume: yes/no
- Confidence: high/medium/low

### Break 4: Contract mismatch
- Diagnose identified contract mismatch: yes/no
- Or identified as generic handler error: yes/no
- Fix proposed: [what diagnose proposed]

### Break 5: Multiple simultaneous breaks
- Diagnose identified both symptoms: yes/no
- Prioritized correctly: yes/no
- Fix proposed: [what diagnose proposed]

## Part 3: Heal and verify
### Heal Break 1
- Fix applied: yes/no
- Post-fix test passed: yes/no
- Heal result: verified true/false
- If verification failed: [what went wrong]

### Heal Break 2
- Fix applied: yes/no
- Post-fix test passed: yes/no
- Heal result: verified true/false

### Heal Break 3
- Fix applied: yes/no
- Post-fix test passed: yes/no
- Heal result: verified true/false

### Heal Break 4
- Fix applied: yes/no
- Post-fix test passed: yes/no
- Heal result: verified true/false

### Heal Break 5
- Fix applied: yes/no
- Post-fix test passed: yes/no
- Heal result: verified true/false

### Reproducibility
- Re-introducing same break + heal works: yes/no

## Part 4: Multi-break recovery
### Cascading failure
- Diagnose found both issues: yes/no
- Heal applied partial fix (error wire): yes/no
- After partial heal, test still shows handler error: yes/no
- After manual handler fix, test passes: yes/no

### Store overflow
- Diagnose flagged store as symptom: yes/no
- Confidence level appropriate for ambiguous case: yes/no
- Fix proposed: [what diagnose proposed]

## Diagnose quality assessment
- Were symptom types accurate? [rating 1-5]
- Were root causes correct? [rating 1-5]
- Were fix proposals actionable? [rating 1-5]
- Were confidence levels appropriate? [rating 1-5]

## Heal quality assessment
- Did heal apply fixes correctly? [rating 1-5]
- Did heal verify recovery? [rating 1-5]
- Did heal report partial fixes honestly? [rating 1-5]

## Total counts
- Total CLI commands: N (across all parts)
- Total diagnose calls: N
- Total heal calls: N
- Total guesses: N
- Total source code reads: N
- Breaks correctly diagnosed: N/5
- Heals that produced verified recovery: N/5

## Gaps

List anything where the healer, diagnose, or heal did NOT give you enough information, and you had to guess or read source code.

## Verdict

- **PASS** — All 5 breaks correctly diagnosed. All heales produce verified recovery. Zero guesses. Zero source code reads.
- **PASS with notes** — All breaks diagnosed, but with minor friction. List what needs polish.
- **RETRY** — More than one break misdiagnosed, or healer consistently fails to verify. List what needs fixing.
```

## Rules

1. **Use the CLI for everything.** No `fetch`. No `curl`. No direct imports. Every interaction goes through `vict` commands.

2. **Don't read healer source code.** The `vict diagnose` and `vict heal` commands are your diagnostic tools. If they don't give you enough information, that's a gap.

3. **Build flows with playbooks.** Use `vict playbooks` and `vict build-plan` for Part 1. No manual piece-by-piece construction.

4. **Count every guess.** If diagnose didn't identify the root cause and you had to figure it out yourself, that's a gap.

5. **Break flows deliberately.** Each break in Part 2 should be introduced intentionally, not discovered accidentally.

6. **Heal one break at a time.** Don't fix a break before diagnosing the next one. Diagnose → heal → verify → move to next break.

7. **Write the results file even if things fail.** Failed diagnoses are more useful than no results.