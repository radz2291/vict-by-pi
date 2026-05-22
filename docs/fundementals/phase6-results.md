# Phase 6 Results — Error Wires

**Date:** 2026-05-22
**Status:** ✅ Complete

---

## What Was Built

### Part A+B: Engine error-wire routing

Modified `engine/src/runtime.ts` `handleError()` to support error wires:

**Before Phase 6:** When a piece threw, the engine emitted `node-error` and stopped the flow. Always.

**After Phase 6:** When a piece throws:

1. Engine constructs error-signal: `{ pieceId, error: String(error), payload, timestamp }`
2. Engine checks for outgoing wires with `properties.error === true`
3. **If found:** delivers error-signal to those wires (the error handler piece processes it as normal data). Also emits `node-error` for observability.
4. **If not found:** emits `node-error` and stops the flow (old behavior preserved).

This means every piece has an *implicit* error output. Wire it with `error: true` to handle failures in the graph. If not wired, the flow stops. Old behavior is identical when no error wires exist — zero migration.

### Part C: Error-wire validation in blueprint

Modified `app-flow/src/validators.ts` `validateEdge()`:

- Error wires have relaxed type checking — they bypass the normal `validConnections` rules
- But the target must be a valid error handler type: `function`, `sink`, or `external`
- Error wire targeting `store`, `source`, `fan`, `join`, `gate` → validation error
- Error wire targeting `function` (even if not in validConnections) → accepted

### Part D: error-signal contract

Already existed from Phase 3 in `app-flow/grammar.yaml`. No changes needed.

### Part E: Function processor error handling

Already built in Phase 4. The function processor's `routeError()` function:
- Wraps handler/behavior calls in try/catch
- On error: finds error-output wires from outgoing edges
- If error wires exist: returns `{ targets: [error-signal targets] }`
- If no error wires: re-throws (engine handles event emission)

The key design: processors have a CHOICE. They handle the error themselves (route to error wires) or let it bubble up (engine stops the flow).

---

## Test Counts

### Before Phase 6

| Package | Tests |
|---|---|
| engine | 127 |
| app-flow | 186 |
| **Total** | **534** |

### After Phase 6

| Package | Tests | Change |
|---|---|---|
| engine | 137 | +10 (error-wires) |
| app-flow | 196 | +10 (error-wiring) |
| **Total** | **554** | **+20** |

All 554 tests pass. Zero existing tests broken.

---

## New Test Files

| File | Tests | What's tested |
|---|---|---|
| `engine/tests/error-wires.test.ts` | 10 | Sequential error wires (6), parallel error (1), gate timeout-not-error (1), multiple error handlers (1), collected errors (1) |
| `app-flow/tests/error-wiring.test.ts` | 10 | Function processor error routing (4), blueprint validation rules (6) |

---

## Files Changed

### Engine

| File | What changed |
|---|---|
| `engine/src/runtime.ts` | `handleError()` now constructs error-signal, checks for error wires, delivers to them if found |

### App-flow

| File | What changed |
|---|---|
| `app-flow/src/validators.ts` | `validateEdge()` now has relaxed type checking for error wires; rejects invalid error handler targets |

---

## Key Design Decisions

1. **Error wires are per-piece, not per-grammar.** Each piece can have its own error handler wired. Different pieces can share the same error handler or have different ones.

2. **Error wires bypass normal connection validation.** A `source → function` error wire is valid even if `source → function` isn't in `validConnections`, because error wires are a universal mechanism. Only the target type matters (must be function/sink/external).

3. **Timeout is NOT an error.** Gate timeouts fire the normal branch with `{ __timedOut: true }`. They don't trigger error wires. Only genuine failures (throws, exceptions) trigger error wires.

4. **Error signals are just data.** The error handler piece processes the error-signal as normal payload. It can be a function with a behavior (call Slack, write log), a sink (write to DB), or an external (send webhook).

5. **Both engine AND processor can route errors.** The function processor handles errors at the processor level (returns error targets instead of throwing). The engine handles errors at the delivery loop level (when a processor throws and doesn't catch). Both produce the same error-signal shape.

6. **`node-error` events always fire.** Even when error wires exist, the engine emits `node-error` for observability. Event log consumers always see errors regardless of wiring.

---

## Error Handling by Delivery Mode

| Mode | On failure | Error wire? |
|---|---|---|
| **Sequential** | Error flows to error wire. No wire → flow stops. | Optional |
| **Parallel** | Failed item's error flows to its own error wire. Other items continue. | Optional per item |
| **Suspended** | Timeout → normal branch with `__timedOut: true`. Setup errors flow to error wire. | Optional |
| **Collected** | Errors are part of merged output: `{ results, errors }`. No error wire needed. | Not applicable |

---

## What's NOT Done (Future Phases)

- **Gateway error endpoints** — The gateway doesn't expose error wire info or error-signal contracts yet. Phase 7+.
- **Error-wire connection rules in grammar.yaml** — The `validConnections` array doesn't document which types can receive error wires. This is currently code-only (validators.ts).
- **Retry on error wire** — Error handlers can't currently retry the failed piece. The error-signal is one-way.
- **Error-wire chains** — An error handler that itself fails: does it have its own error wire? Currently yes (any piece can have error wires), but no test covers multi-level error chains.
