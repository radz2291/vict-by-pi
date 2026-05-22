# Phase 11 — Agent Acceptance Test

## Before you start

1. Phase 10 is complete. All 7 packages pass their tests. Directory structure is clean.
2. READ the agent-facing HTTP spec:
   `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/05-GATEWAY.md`
3. READ the agent briefing spec:
   `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/04-AGENT.md`

## Purpose

You are an agent arriving to build an app on the Vict framework. You have never seen this codebase. You only know what the HTTP API tells you. Build a working app, debug a broken one, iterate on a live one. If something doesn't work or isn't discoverable from the API alone, fix the framework and try again.

This is not a code review. This is not a test suite. This is you actually using the framework the way it's meant to be used.

## Step 1: Create and boot the test app

Create a minimal test app:

```
/Users/YBRJ/Desktop/RZ/Vict/test-app/
  app.yaml
  blueprint.yaml
  src/
    handlers/
      .gitkeep
```

**app.yaml:**
```yaml
app:
  name: Agent Test
  description: Acceptance test app

languages:
  - id: app
    module: "@vict/lang-app"
    config:
      handlers: ./src/handlers/*.ts

blueprints:
  - language: app
    file: blueprint.yaml
```

**blueprint.yaml:**
```yaml
pieces: []
flows: []
effects: []
```

Boot it in the background:
```bash
cd /Users/YBRJ/Desktop/RZ/Vict/test-app
npx tsx ../runtime/src/cli.ts . --port 4321 &
```

Verify:
```bash
curl -s localhost:4321/grammar | head -50
curl -s localhost:4321/state
```

If either fails, something in Phase 8 or 9 is broken. Diagnose and fix before continuing.

## Step 2: Build from scratch

You know nothing about this framework. All you have is the running HTTP server.

1. `GET /grammar` — learn what types exist, what they do, how they connect
2. Using only what `/grammar` told you, build this graph via `POST /edit`:

```
source[search-input]  →  function[run-search]  →  sink[display-results]
                                    ↓ (error wire)
                            function[log-error]
```

The `run-search` piece uses a handler. The `log-error` piece uses a behavior (call to a URL — use `https://httpbin.org/post`).

3. Create the handler file for `run-search` at `test-app/src/handlers/run-search.ts`:
```ts
export default async function runSearch(input: any) {
  if (!input.text) throw new Error('search text required');
  return { query: input.text, results: [`result for: ${input.text}`] };
}
```

4. Test each piece in isolation: `POST /test/search-input`, `POST /test/run-search`, `POST /test/log-error`
5. Run the full flow: `POST /execute` with `{ nodeId: "search-input", payload: { text: "hello" } }`

**Record every request and response.** If you get stuck — if `/grammar` doesn't tell you enough, if `/edit` rejects something with a confusing error, if `/test` returns something unexpected — that's a gap. Note it. Fix the framework. Re-test.

## Step 3: Debug a broken flow

Now someone gave you a broken app. Build this graph (which has a deliberate bug):

```
source[submit-order]  →  function[validate]  →  function[charge]
                                    ↓ (error wire)
                            function[handle-error]
```

The `validate` handler always throws `new Error('invalid order: missing items')`. The `handle-error` piece uses a behavior that writes to a store.

1. Create the handlers: `validate` throws, `charge` passes through
2. Load the graph via `POST /edit`
3. `POST /execute` with `{ nodeId: "submit-order", payload: { customer: "alice", items: [] } }` — observe the failure
4. `GET /event-log` — find the error
5. `GET /trace/validate` — see its wires
6. `POST /test/validate` — see the error in isolation
7. Now fix it: `POST /edit` to replace the `validate` handler with one that accepts orders with 0 items (or add a `default` behavior)
8. `POST /test/validate` — verify fix
9. `POST /execute` — confirm the full flow succeeds

**Record every request and response.** Note what was confusing or missing.

## Step 4: Iterate on a live graph

The app is running. It has state. Modify it without losing anything.

1. `GET /state` — see current state
2. `GET /graph` — see the current graph
3. `POST /edit` — add a `store` piece called `order-store`
4. `POST /edit` — add a wire from `charge` to `order-store`
5. `POST /execute` — run the flow, verify the store gets data
6. `GET /state` — confirm `order-store` has content
7. `POST /edit` — add another function piece that reads from `order-store`
8. `POST /execute` — run the flow again, verify the store still has BOTH the old and new data (state preserved!)
9. `GET /graph` — verify the graph reflects all edits

**Record every request and response.** If state is lost during edits, that's a bug. Fix it.

## Step 5: Build hard patterns

Using only the HTTP API, build the three hard patterns:

### Fan (parallel)
```
source[fetch-orders]  →  fan[charge-each]  →  function[charge-one]  →  join[all-done]  →  sink[summary]
```

The fan iterates over `items` array. Each item goes to `charge-one`. Join waits for all. Summary emits the full result.

1. `GET /grammar` — find the `fan` type. Does it explain `over` and `as`?
2. Build it via `POST /edit`
3. Create the handler: `fetch-orders` returns `{ items: [{sku: "A", qty: 1}, {sku: "B", qty: 2}] }`
4. `POST /execute` — verify all items were processed

### Gate (suspended)
```
function[escalate]  →  gate[wait-for-agent]  →  function[apply]   (condition: responded)
                                          →  function[timeout]   (condition: timeout)
```

1. Build it via `POST /edit`
2. `POST /execute` — what happens? Does the response tell you execution suspended?
3. How do you resume? If you can't figure it out from the API, that's a gap.
4. Inject at the gate to resume: `POST /execute` at the gate node
5. Verify the correct branch fired

**Record every request and response.** If you can't discover how to use fan, gate, or join from `/grammar` alone, the guide section needs more detail.

## Step 6: Self-evaluate and write report

You just spent Steps 2-5 trying to build, debug, iterate, and use hard patterns. Now evaluate your own experience honestly.

### Answer these questions for each scenario:

**Did I complete it?** Yes or no. No partial credit. If you had to read source code to figure something out, the answer is no for that step — note what you had to look up and why the API didn't tell you.

**How many requests did it take?** Count. If it took 15 requests to build a 4-piece graph, the API has too much friction. A well-designed API should let you build that graph in 5 requests (1 grammar read + 1 edit batch + 3 tests).

**Did I get stuck?** Where exactly? What were you trying to do? What did the API return that confused you or didn't help? Be specific — quote the response that failed you.

**Did I have to guess?** Any time you tried a request format without being sure it was right, that's a guess. List every guess and whether it worked.

**Did I have to read source code?** If yes, what were you looking for? That information should have been in the API response.

### Write the report

Write `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/phase11-results.md` using this exact format:

```markdown
# Phase 11 — Agent Acceptance Test Report

## Summary

| Scenario | Completed? | Requests | Got stuck? | Had to guess? | Read source? |
|---|---|---|---|---|---|
| A: Build from scratch | yes/no | N | where | what | yes/no |
| B: Debug broken flow | yes/no | N | where | what | yes/no |
| C: Iterate live graph | yes/no | N | where | what | yes/no |
| D: Hard patterns | yes/no | N | where | what | yes/no |

## Scenario A: Build from scratch

### What I tried to build
[describe the graph]

### Request log
For each request:
- METHOD /path
- Request body (if any)
- Response status + body
- Did this response tell me enough to proceed? If no, what was missing?

### Where I got stuck
[specific moment, quote the response that failed you]

### What I had to guess
[every guess]

### Fixes I made to the framework
[what, why, where]

## Scenario B: Debug broken flow
[ same structure ]

## Scenario C: Iterate live graph
[ same structure ]

## Scenario D: Hard patterns
[ same structure ]

## Gaps

| # | Gap | Root cause | Fixed? | What I changed |
|---|---|---|---|---|
| 1 | ... | bug / docs / API | yes/no | ... |

## Verdict

One of:

- **PASS** — I completed all 4 scenarios without reading source code. The framework is usable by an agent.
- **PASS WITH GAPS** — I completed all 4 scenarios but had to fix things along the way. Gaps are listed above.
- **FAIL** — I could not complete one or more scenarios. The framework needs more work before an agent can use it.

### What to iterate on next

[If PASS WITH GAPS or FAIL: what are the highest-priority changes that would make the biggest difference?]
```

Be honest. If you struggled, say so. If something was confusing, say exactly what. This report is the feedback that drives the next iteration of the framework.

## Step 7: Clean up

```bash
# Kill the test server
pkill -f "runtime/src/cli.ts"

# Delete the test app
rm -rf /Users/YBRJ/Desktop/RZ/Vict/test-app
```

## What NOT to do

- Do NOT read framework source code to figure out how to use the API — you are the consumer, the API is all you have
- Do NOT skip a scenario — each one tests a different protocol
- Do NOT change the scenario to avoid a problem — fix the problem instead
- Do NOT say "it should work" without actually running it — run it
- Do NOT give yourself a passing grade if you had to read source code — that's a gap, not a pass
- Do NOT be vague about where you got stuck — quote the exact response that failed you
