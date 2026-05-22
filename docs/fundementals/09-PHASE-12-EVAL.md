# Phase 12 — Independent Operator Evaluation

You are a fresh agent evaluating the `Operator` class in `@vict/agent`. You have never seen this codebase before. Your job is to use the operator to build, debug, and iterate on a Vict app, then report whether the operator eliminates friction.

You may NOT read any source code files in `engine/`, `lang-app/`, `lang-ai/`, `lang-space/`, `grammar/`, or `runtime/`. You may only read:
- `AGENTS.md` (project overview)
- `agent/src/types.ts` (operator type definitions)
- `agent/src/operator.ts` (the class you're testing)
- `agent/src/protocols.ts` (interaction patterns)
- Handler files you create yourself

Your only way to interact with a running Vict app is through the `Operator` class. No raw HTTP calls. No `fetch`. No `curl`. Every interaction goes through `operator.something()`.

## Setup

### 1. Read the project overview

Read `/Users/YBRJ/Desktop/RZ/Vict/AGENTS.md`. This tells you what Vict is, what packages exist, and how things fit together.

### 2. Read the operator API

Read `/Users/YBRJ/Desktop/RZ/Vict/agent/src/types.ts` and `/Users/YBRJ/Desktop/RZ/Vict/agent/src/operator.ts`. These are your only reference for how to call the app.

Read `/Users/YBRJ/Desktop/RZ/Vict/agent/src/protocols.ts`. These are the recommended interaction patterns.

### 3. Read the grammar

Read `/Users/YBRJ/Desktop/RZ/Vict/lang-app/grammar.yaml`. This tells you what piece types exist, what properties they accept, what behaviors are available, and what the connection rules are.

### 4. Create a test app

Create a directory at `/Users/YBRJ/Desktop/RZ/Vict/phase12-test-app/` with:

- `blueprint.yaml` — start with an empty graph (one source, one flow)
- `handlers/` — create handler files as needed for each scenario

Blueprint template:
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

Handler template (save as `handlers/<name>.ts`):
```ts
export default async function handler(input: any, ctx: any) {
  // your logic here
  return input;
}
```

### 5. Start the server

```bash
cd /Users/YBRJ/Desktop/RZ/Vict && npx tsx runtime/src/cli.ts ./phase12-test-app --port=4321
```

### 6. Run your evaluation script

Create `/Users/YBRJ/Desktop/RZ/Vict/phase12-test-app/evaluate.ts` and import the operator:

```ts
import { Operator } from '@vict/agent';

const operator = new Operator('http://localhost:4321');

// Your evaluation code here
```

Run with:
```bash
cd /Users/YBRJ/Desktop/RZ/Vict && npx tsx phase12-test-app/evaluate.ts
```

## Scenarios

Run each scenario in order. Clear the event log between scenarios with `await operator.clearEventLog()`.

Before each scenario, call `await operator.brief()`. This is your documentation. If the briefing contains the answer to a question, that's NOT a guess — you just didn't read carefully enough. Only count it as a guess if the briefing genuinely doesn't cover it.

After each scenario, record your results. Count every operator call.

---

### Scenario A: Build from scratch

Build this graph using only operator methods:

```
source[search-input]  →  function[run-search]  →  sink[display-results]
                                    ↓ (error wire)
                            function[log-error]
```

- `search-input`: source, kind: tap, field: query
- `run-search`: function, handler: run-search (returns `{ results: ["result for: " + input.query] }`)
- `display-results`: sink, format: list
- `log-error`: function, behavior: call (url: https://httpbin.org/post, method: POST)
- Wire from `run-search` to `log-error` is an **error wire**

Steps:
1. Call `operator.brief()` — read the types, behaviors, guide, edge properties carefully
2. Create the handler file for `run-search` in `handlers/run-search.ts`
3. Use `operator.addPiece()` for each piece
4. Use `operator.addWire()` for each wire (including the error wire)
5. Use `operator.test()` on `search-input`, `run-search`, and `log-error`
6. Use `operator.execute()` on `search-input` with `{ query: "hello" }`
7. Verify the flow reaches `display-results`
8. Trigger the error path by testing what happens when `run-search` throws

Record: Did `brief()` give you everything you needed? Did you have to guess anything? Did it work first try? How many calls?

---

### Scenario B: Debug a broken flow

Build this graph, then break it, then fix it:

```
source[submit-order]  →  function[validate]  →  function[charge]
                                    ↓ (error wire)
                            function[handle-error]  →  store[error-store]
```

- `validate`: function, handler: validate (returns validated order OR throws for empty items)
- `charge`: function, handler: charge (calculates total)
- `handle-error`: function, behavior: write (store: error-store, intent: append)
- `error-store`: store

Steps:
1. Build the graph with `addPiece` and `addWire`
2. Execute with an empty order `{ customer: "alice", items: [] }`
3. Use `operator.trace()` on `validate`
4. Use `operator.readState()` to check error-store
5. Use `operator.test()` on `validate` to reproduce the error
6. Fix the handler
7. Restart the server (handlers are file-based, discovered at boot)
8. Re-execute with a valid order to confirm the fix

Record: Could you diagnose the problem using only operator methods? Were trace results, state, and test output clear enough?

---

### Scenario C: Iterate on a live graph

Starting from the working order flow (Scenario B after fix):

1. Use `operator.readGraph()` to see the current graph
2. Add a `store` piece called `order-store` with `operator.addPiece()`
3. Add a wire from `charge` → `order-store` with `operator.addWire()`
4. Execute the flow with a real order
5. Use `operator.readState()` to verify `order-store` has data
6. Add a `function` called `summarize-orders`
7. Add a wire from `order-store` → `summarize-orders`
8. Execute again with a different customer
9. Verify both customers appear in `order-store`

Record: Did state persist across edits? Did `readGraph()` show all changes?

---

### Scenario D1: Fan → Join

Build this graph:

```
source[fetch-orders]  →  function[get-orders]  →  fan[charge-each]  →  function[charge-one]  →  join[all-done]  →  sink[summary]
```

- `get-orders`: function, handler that returns `{ items: [{sku: "A", qty: 1, price: 10}, {sku: "B", qty: 2, price: 20}] }`
- `charge-each`: fan, over: items, as: item
- `charge-one`: function, handler that processes each item
- `all-done`: join
- `summary`: sink

Steps:
1. Build the graph
2. Execute on `fetch-orders` with `{}` (empty payload, the handler provides the data)
3. Verify: join emitted ONE merged result (not individual items)
4. Use `operator.readEventLog()` to see the full flow
5. Use `operator.trace()` on `charge-one` to verify the fan output format

Record: Did the join merge all fan outputs? Did `brief()` explain fan's outputFormat and join's collection behavior?

---

### Scenario D2: Gate (suspended execution)

Build this graph:

```
function[escalate]  →  gate[wait-for-agent]  →  function[apply-response]      (condition: responded)
                                               →  function[handle-timeout]    (condition: timeout)
```

- `escalate`: function, handler that returns `{ issue: "urgent", priority: "high" }`
- `wait-for-agent`: gate (no timeout)
- `apply-response`: function, handler that processes approvals
- `handle-timeout`: function, handler that handles timeouts

Steps:
1. Build the graph (remember: `condition` on the wire, not on the gate)
2. Execute on `escalate` with `{}`
3. Check: does the response have `suspended: true` and `suspendedAt: "wait-for-agent"`?
4. Resume with `operator.resumeGate("wait-for-agent", { response: "approved" }, "responded")`
5. Verify: only `apply-response` fired. `handle-timeout` did NOT fire.
6. Verify: `apply-response` received the merged payload (original + resume)
7. Execute again and resume with condition `"timeout"`
8. Verify: only `handle-timeout` fired

Record: Did `execute()` return suspended info clearly? Did `resumeGate()` work with the condition? Did only the matching branch fire? Was the merged payload correct?

---

### Scenario E: Error clarity

Test that operator error messages are structured and specific:

1. Add a piece with an ID that already exists (e.g., add `search-input` again)
2. Add a wire to a piece that doesn't exist (e.g., from `search-input` to `nonexistent`)
3. Add a wire between invalid types (e.g., from `sink` to `source`)
4. Execute on a piece that doesn't exist

For each, record the exact error message. Is it clear? Does it tell you what's wrong and where?

---

## Results

Write your results to `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/phase12-eval-fresh.md` using this format:

```markdown
# Phase 12 — Fresh Agent Operator Evaluation

## Agent info
- Previously seen Vict codebase: no
- Previously seen operator API: no
- Only reference: AGENTS.md, operator types, grammar.yaml

## Scenario A: Build from scratch
- Worked first try: yes/no
- Total operator calls: N
- Guesses: list each one, or "none"
- Source code reads: list each one, or "none"
- Notes:

## Scenario B: Debug
- Worked first try: yes/no
- Total operator calls: N
- Guesses: list each one, or "none"
- Source code reads: list each one, or "none"
- Notes:

## Scenario C: Iterate
- Worked first try: yes/no
- Total operator calls: N
- Guesses: list each one, or "none"
- Source code reads: list each one, or "none"
- Notes:

## Scenario D1: Fan → Join
- Worked first try: yes/no
- Total operator calls: N
- Guesses: list each one, or "none"
- Source code reads: list each one, or "none"
- Join merged correctly: yes/no
- Notes:

## Scenario D2: Gate
- Worked first try: yes/no
- Total operator calls: N
- Guesses: list each one, or "none"
- Source code reads: list each one, or "none"
- Suspended: true in response: yes/no
- Only matching branch fired: yes/no
- Merged payload forwarded: yes/no
- Notes:

## Scenario E: Error clarity
- Duplicate piece: what error message did you get?
- Missing target: what error message did you get?
- Invalid connection: what error message did you get?
- Non-existent piece execute: what error message did you get?

## Summary

| Metric | Count |
|---|---|
| Total guesses | N |
| Total source code reads | N |
| Scenarios that worked first try | N/5 |
| Clear error messages | N/4 |

## Gaps found

List any gaps where the operator or briefing did NOT provide enough information, and you had to guess or read source code to proceed.

## Verdict

- **PASS** — All 5 scenarios completed. Zero guesses. Zero source code reads. Operator provides everything needed.
- **RETRY** — One or more scenarios had friction. List what needs fixing.
```

## Rules

1. **Never use raw HTTP.** Every interaction with the running app goes through the `Operator` class. If you find yourself writing `fetch(...)` or `curl`, stop and use an operator method instead.

2. **Never read engine, lang-app, lang-ai, lang-space, grammar, or runtime source code.** You may only read: `AGENTS.md`, `agent/src/types.ts`, `agent/src/operator.ts`, `agent/src/protocols.ts`, `lang-app/grammar.yaml`, and handler files you create yourself.

3. **Every guess counts.** If you had to assume something that wasn't in the briefing, the operator types, or the grammar, it's a guess. If the information was there and you missed it, it's YOUR mistake — don't count it as a gap.

4. **Count every operator call.** Track how many times you called any operator method in each scenario.

5. **Restart the server when you change handlers.** Handlers are discovered at boot. After creating or editing a handler file, stop and restart the server. The graph state is persisted to blueprint.yaml, so you won't lose your edits.

6. **If the operator doesn't provide a method you need, that's a gap.** Write it down. Don't work around it with raw HTTP.

7. **Write the results file even if things fail.** A failed scenario with notes is more useful than no results.