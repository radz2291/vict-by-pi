# Phase 6 — Error Wires

## Note: Error wire logic is already baked in

Phases 4 and 5 rewrote `function.ts` and `runtime.ts` from scratch with error-wire routing included. This phase should NOT touch those files again. This phase focuses on:

- Adding `error: true` support to edge properties (small edit to edge system)
- The `error-signal` contract in grammar.yaml
- Error-wire validation rules
- Tests that prove error routing works end-to-end

## Before you start

1. READ the error paths spec:
   `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-A/06-HARD-PATTERNS.md` (section "4. Error Paths")

2. READ the current engine error handling:
   `/Users/YBRJ/Desktop/RZ/Vict/engine/src/runtime.ts` (the catch block in processNode)

3. READ the current function processor error handling:
   `/Users/YBRJ/Desktop/RZ/Vict/app-flow/src/processors/function.ts`

4. Run existing tests:
   ```bash
   cd /Users/YBRJ/Desktop/RZ/Vict/engine && npm test
   cd /Users/YBRJ/Desktop/RZ/Vict/app-flow && npm test
   ```
   All must pass.

## What to build

### Part A: Error wires in the edge system

An edge can have `properties.error = true`. This marks it as an error wire.

Error wires are invisible during normal processing (skipped when building targets). They only receive signal when the source piece fails.

### Part B: Error handling in the engine delivery loop

In `/Users/YBRJ/Desktop/RZ/Vict/engine/src/runtime.ts`, modify the catch block:

When processNode catches an error:

1. Construct error-signal: `{ pieceId: node.id, error: String(error), payload, timestamp: new Date().toISOString() }`
2. Find outgoing wires with `properties.error === true`
3. **If found:** deliver error-signal to those wires (run through processNode again — the error handler piece processes it)
4. **If not found:** emit `node-error` event and stop the flow

This changes the current behavior where errors always stop the flow. Now they only stop if no error wire exists.

### Part C: Error handling per delivery mode

| Mode | On failure |
|---|---|
| **Sequential** | Error flows to error wire. No error wire → flow stops. |
| **Parallel** (fan) | Failed item's error flows to fan's error wire. Other items continue. Join receives both results and errors. |
| **Suspended** (gate) | Timeout is NOT an error — it's a normal branch. Setup errors (invalid config) flow to error wire. |
| **Collected** (join) | Errors are part of merged output: `{ results: [...], errors: [...] }`. No separate error wire needed. |

### Part D: error-signal contract

If Phase 3 was completed, the `error-signal` contract already exists in grammar.yaml.
If not, add it now:

```yaml
contracts:
  - name: error-signal
    fields:
      - name: pieceId
        type: string
        required: true
      - name: error
        type: string
        required: true
      - name: payload
        type: object
        required: true
      - name: timestamp
        type: string
        required: true
```

### Part E: Language processor changes

Update the function processor to handle errors:
- Wrap the handler/behavior call in try/catch
- On error: find error-output wires from outgoing edges
- If error wires exist: return targets pointing to error wires with error-signal payload
- If no error wires: re-throw (engine handles the event emission)

The key change: processors now have a CHOICE. They can handle the error themselves (route to error wires) or let it bubble up (engine stops the flow).

## Write tests FIRST

Engine tests (`/Users/YBRJ/Desktop/RZ/Vict/engine/tests/error-wires.test.ts`):
- Piece fails, error wire exists → error-signal delivered to error handler piece
- Piece fails, no error wire → flow stops, `node-error` event emitted
- error-signal has correct shape: `{ pieceId, error, payload, timestamp }`
- Error handler piece processes the error-signal normally (it's just data)
- Fan: one item fails, fan has error wire → error for that item, other items succeed
- Gate: timeout → timeout branch fires (not error wire)
- Join: partial failure → merged output has `{ results: [...], errors: [...] }`

Processor tests:
- Function with error handler wired → error-signal arrives at handler with correct shape
- Function without error handler → error propagates, flow stops
- Error handler can be a behavior (call Slack, write log)

Blueprint validation tests:
- Wire with `error: true` where source piece and target piece types are valid → accepted
- Wire with `error: true` where target is not a function/sink → rejected

## How to verify

```bash
cd /Users/YBRJ/Desktop/RZ/Vict/engine && npm test
cd /Users/YBRJ/Desktop/RZ/Vict/app-flow && npm test
```

All existing tests must pass. Error handling is additive — the old behavior (flow stops on error) still works when no error wires exist.

Write results in `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/phase6-results.md`
