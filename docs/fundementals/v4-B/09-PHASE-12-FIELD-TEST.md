# Phase 12 — Field Test: Build a Real Vict App Using the Operator

You are an agent building a real application on the Vict framework. You have never used Vict before. Your only tools are the `Operator` class from `@vict/agent` and the project documentation.

Your task: build a working order management system with search, validation, parallel processing, and human approval. Use the Operator for every interaction with the running app — no raw HTTP calls.

## What you can read

- `/Users/YBRJ/Desktop/RZ/Vict/AGENTS.md` — project overview
- `/Users/YBRJ/Desktop/RZ/Vict/agent/src/types.ts` — operator type definitions
- `/Users/YBRJ/Desktop/RZ/Vict/agent/src/operator.ts` — the Operator class
- `/Users/YBRJ/Desktop/RZ/Vict/agent/src/protocols.ts` — interaction patterns
- `/Users/YBRJ/Desktop/RZ/Vict/lang-app/grammar.yaml` — piece types, behaviors, connection rules, guide
- Any handler files you create yourself

You may NOT read source code in `engine/`, `lang-app/src/`, `lang-ai/`, `lang-space/`, `grammar/src/`, or `runtime/src/`. If you feel you must read source to understand how something works, that's a gap — write it down.

## Your app: Order Management System

Build an order management system with these capabilities:

1. **Search** — user submits a search query, gets results
2. **Order validation** — user submits an order, it gets validated (errors go to an error handler)
3. **Parallel charging** — order items are charged in parallel, then collected
4. **Human approval** — expensive orders require manager approval (a gate)
5. **Live iteration** — add analytics without losing existing state

## Setup

```bash
cd /Users/YBRJ/Desktop/RZ/Vict
mkdir -p phase12-field-test/handlers
```

Create `phase12-field-test/blueprint.yaml` with an empty starting graph:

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
npx tsx runtime/src/cli.ts ./phase12-field-test --port=4321
```

Write your interaction code in `phase12-field-test/run.ts`:

```ts
import { Operator } from '@vict/agent';
const op = new Operator('http://localhost:4321');
// Your code here
```

Run it:

```bash
npx tsx phase12-field-test/run.ts
```

Important: after creating or editing handler files, restart the server. Your graph edits are persisted to `blueprint.yaml`, so you won't lose your work.

## Step 1: Learn the framework

Call `operator.brief()`. Read the response carefully — it contains everything: piece types, their properties, behaviors and their required fields, connection rules, edge properties, and the guide. This is your documentation. Use it.

Write down:
- Did brief() give you enough to start building? What was missing?
- Did you have to guess anything that wasn't in the briefing?

## Step 2: Build the search flow

Build this part of the app:

```
source[search-input]  →  function[run-search]  →  sink[display-results]
                                    ↓ (error wire)
                            function[log-error]
```

- `search-input`: source that receives `{ query: string }`
- `run-search`: function with a handler that returns search results
- `display-results`: sink that renders the results
- `log-error`: function with `call` behavior that logs errors to an external service (use https://httpbin.org/post)

Use the operator to:
1. Add each piece
2. Add each wire (don't forget the error wire uses a special property)
3. Test each piece individually
4. Execute the full flow from `search-input`

If anything goes wrong, use `operator.trace()` and `operator.readState()` to debug.

Write down:
- How many operator calls did you make?
- Did anything fail on the first try?
- Did you have to guess any behavior fields, piece properties, or wire formats?

## Step 3: Build the order validation flow

Add to your app:

```
source[submit-order]  →  function[validate]  →  function[charge]
                                    ↓ (error wire)
                            function[handle-error]  →  store[error-store]
```

- `validate`: function with handler that validates orders (rejects empty items)
- `charge`: function with handler that calculates total
- `handle-error`: function with `write` behavior (store: error-store, intent: append)
- `error-store`: store that holds error records

Use the operator to build this flow. Test with:
- Empty order (should trigger error path)
- Valid order (should reach charge)

Write down:
- Did the error wire work correctly? Did `handle-error` receive the error signal?
- Was the `write` behavior clear from the briefing? Did you know it needs `store` and `intent` fields?
- Did you have to guess anything?

## Step 4: Build parallel charging with fan and join

Add to your app:

```
source[submit-order]  →  function[validate]  →  fan[charge-each]  →  function[charge-one]  →  join[all-done]  →  function[summary]  →  sink[order-result]
                                    ↓ (error wire)
                            function[handle-error]  →  store[error-store]
```

This replaces the simple `charge` function from Step 3. Remove the old `charge` piece and wire, then add the fan/join pipeline.

- `charge-each`: fan that splits over `items` as `item`
- `charge-one`: function that processes each item
- `all-done`: join that collects all results
- `summary`: function that builds the final summary

Test with a multi-item order. Verify that:
- The fan splits items correctly
- The join collects them into a single merged result
- The sink receives exactly ONE delivery with all items

Write down:
- Did the briefing explain fan's `over`, `as`, and `outputFormat`?
- Did the briefing explain how join collects results?
- Did the join actually merge into one result or pass items through individually?
- Did you have to guess anything about fan or join behavior?

## Step 5: Build human approval with a gate

Add a gate for expensive orders:

```
function[validate]  →  function[check-amount]  →  gate[wait-for-manager]  →  function[approve]      (condition: approved)
                                                               →  function[reject]       (condition: rejected)
```

If the order total is under $100, skip the gate and go straight to charging. If over $100, suspend at the gate and wait for manager approval.

- `check-amount`: function that decides whether to escalate (you can implement this logic in a handler)
- `wait-for-manager`: gate
- `approve`: function that processes approved orders
- `reject`: function that processes rejected orders

The wires from the gate need a `condition` property (approved/rejected).

Test:
1. Execute with a cheap order (under $100) — should skip the gate and charge directly
2. Execute with an expensive order (over $100) — should suspend at the gate
3. Resume the gate with `operator.resumeGate()` and condition `"approved"` — only the approve branch should fire
4. Resume another gate with condition `"rejected"` — only the reject branch should fire

Write down:
- Did `execute()` clearly return `suspended: true`?
- Did `resumeGate()` clearly return the branch that fired?
- Did only the matching condition branch fire?
- Was the merged payload (original + resume) forwarded correctly?
- Did the briefing explain how gate conditions and resume work?

## Step 6: Live iteration — add analytics

Without restarting the server:

1. Use `operator.readGraph()` to see your current live graph
2. Add a `store` piece called `analytics-store`
3. Add a wire from `summary` to `analytics-store`
4. Execute the order flow again
5. Use `operator.readState()` to verify the analytics store has data
6. Add a `function` piece called `generate-report` that reads from `analytics-store`
7. Add a wire from `analytics-store` to `generate-report`
8. Execute again with a different order
9. Verify the analytics store has data from both orders

Write down:
- Did state persist across edits?
- Did `addPiece` and `addWire` confirm the changes with clear responses?
- Could you iterate without restarting?

## Step 7: Test error responses

Deliberately try things that should fail:

1. Add a piece with an ID that already exists
2. Add a wire to a piece that doesn't exist
3. Execute a flow on a piece that doesn't exist

For each, write down the exact error you got. Was it clear? Did it tell you what went wrong and where?

## Results

When you're done, write `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/phase12-eval-fresh.md`:

```markdown
# Phase 12 — Field Test Results

## About this agent
- First time using Vict: yes
- Previously seen Vict source code: no
- Documentation used: brief(), grammar.yaml, protocols.ts

## Step 1: Learn the framework
- Brief() provided enough to start: yes/no
- Missing from briefing: list anything you had to look up elsewhere
- Guesses during brief: list or "none"

## Step 2: Search flow
- Worked first try: yes/no
- Operator calls: N
- Guesses: list or "none"
- Source code reads: list or "none"
- Failures: describe any, or "none"

## Step 3: Order validation
- Worked first try: yes/no
- Operator calls: N
- Error wire worked: yes/no
- Write behavior fields clear: yes/no
- Guesses: list or "none"
- Source code reads: list or "none"

## Step 4: Fan → Join
- Worked first try: yes/no
- Operator calls: N
- Join merged correctly: yes/no
- Fan outputFormat clear from briefing: yes/no
- Join behavior clear from briefing: yes/no
- Guesses: list or "none"
- Source code reads: list or "none"

## Step 5: Gate
- Worked first try: yes/no
- Operator calls: N
- Execute returned suspended: true: yes/no
- ResumeGate returned correct branch: yes/no
- Only matching branch fired: yes/no
- Merged payload correct: yes/no
- Gate/resume in briefing: yes/no
- Guesses: list or "none"
- Source code reads: list or "none"

## Step 6: Live iteration
- State persisted across edits: yes/no
- Operator calls: N
- Guesses: list or "none"

## Step 7: Error responses
- Duplicate piece error: "[exact message]"
- Missing target error: "[exact message]"
- Non-existent piece execute error: "[exact message]"
- Were errors clear and specific: yes/no

## Total counts
- Total operator calls: N
- Total guesses: N
- Total source code reads: N
- Scenarios that worked first try: N/6

## Gaps

List anything where the operator or briefing did NOT give you enough information, and you had to guess or read source code.

## Verdict

- **PASS** — All 6 steps completed. Zero guesses. Zero source code reads. The operator and briefing provided everything needed to build a real app.
- **RETRY** — Some steps had friction. List what needs fixing.
```

## Rules

1. **Use the Operator for everything.** No `fetch`. No `curl`. Every server interaction goes through `operator.something()`.

2. **Don't read engine or language module source code.** If you feel lost, re-read `brief()`, the grammar, and the operator types. If you still can't figure it out, that's a gap — write it down.

3. **Count every guess.** If the briefing didn't tell you something and you had to assume it, that's a guess. If the briefing had it and you missed it, that's your mistake — don't count it as a gap.

4. **Count every operator call.** Track how many times you call any method in each step.

5. **Restart the server when you change handlers.** Handlers are discovered at boot. After creating or editing a handler file, stop and restart the server. Your graph is persisted, so you won't lose work.

6. **Write the results file even if things fail.** Failed steps with notes are more useful than no results.