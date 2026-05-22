# Phase 5 Results — Delivery Primitives + Fan / Join / Gate

**Date:** 2026-05-22
**Status:** ✅ Complete

---

## What Was Built

### Part A: Delivery mode types in the engine

Extended `ProcessResult` in `engine/src/types.ts` with:

```ts
type DeliveryMode = 'sequential' | 'parallel' | 'suspended' | 'collected';

interface ProcessResult {
  result: any;
  targets: Target[];
  deliveryMode?: DeliveryMode;
  gateId?: string;        // for suspended mode
  timeout?: number;       // for suspended mode (seconds)
  expectCount?: number;   // for collected mode
}
```

The engine does NOT know what "fan", "gate", or "join" ARE. It knows HOW to deliver in four modes. Language modules USE these modes by setting `deliveryMode` in their `ProcessResult`.

### Part B: Runtime rewrite — four delivery modes

Rewrote `engine/src/runtime.ts` from scratch. The sequential-only `for` loop became a dispatch engine with four modes:

| Mode | Behavior |
|---|---|
| **Sequential** (default) | Deliver to targets one at a time. Identical behavior to old loop. |
| **Parallel** | Fire all targets simultaneously via `Promise.allSettled`. One fails → that item errors independently. Others continue. |
| **Suspended** | Register gate ID + timeout. Start timer. Return control. Resume via `runtime.resume(gateId, payload)` or timeout fires with `{ __timedOut: true }`. |
| **Collected** | Buffer signals via `runtime.collect(nodeId, payload, edgeId, expectCount)`. When `expectCount` reached, merge into `{ results, errors, count, successCount, errorCount }` and deliver. |

New public methods on `Runtime`:
- `resume(gateId, payload)` — resume a suspended gate
- `collect(nodeId, payload, edgeId, expectCount)` — buffer a signal for collection

New internal registries:
- `suspensions: Map<string, Suspension>` — gate ID → node + timer + targets
- `collectors: Map<string, Collector>` — node ID → expected count + collected items

### Part C: Three new piece types

Added to `app-flow/grammar.yaml`:

| Type | Description | Connects to |
|---|---|---|
| **fan** | Splits signal across an array field. One output per element. | function, sink, external, fan |
| **join** | Waits for all expected inputs, merges. | function, sink, external |
| **gate** | Suspends until external event or timeout. | function, sink, external |

Updated `grammar.ts` processNode switch with three new cases. Added `getIncoming` to `ProcessorContext` for join's wire counting.

### Part D: Three new processors

**`fan.ts`** — Reads `over` field from properties, splits array into one target per element wrapped with the `as` name. Sets `deliveryMode: 'parallel'`. Throws if `over` is missing or the field isn't an array.

**`join.ts`** — Counts incoming wires via `ctx.getIncoming(node.id).length`. If > 1, sets `deliveryMode: 'collected'` with `expectCount = incoming count`. If ≤ 1, passes through normally (no collection needed for single-input joins).

**`gate.ts`** — Sets `deliveryMode: 'suspended'` with `gateId = node.id` and optional `timeout` from properties. Targets are pre-built but not delivered until `runtime.resume()` or timeout.

---

## Test Counts

### Before Phase 5

| Package | Tests |
|---|---|
| engine | 115 |
| app-flow | 171 |
| pi-service | 36 |
| layout | 64 |
| runtime | 46 |
| gateway | 9 |
| grammar | 66 |
| **Total** | **507** |

### After Phase 5

| Package | Tests | Change |
|---|---|---|
| engine | 127 | +12 (delivery-modes) |
| app-flow | 186 | +15 (hard-patterns) |
| pi-service | 36 | — |
| layout | 64 | — |
| runtime | 46 | — |
| gateway | 9 | — |
| grammar | 66 | — |
| **Total** | **534** | **+27** |

All 534 tests pass. Zero existing tests broken.

---

## New Test Files

| File | Tests | What's tested |
|---|---|---|
| `engine/tests/delivery-modes.test.ts` | 12 | Sequential (2), Parallel (2), Suspended (4), Collected (3), running state (1) |
| `app-flow/tests/hard-patterns.test.ts` | 15 | Fan (7), Join (4), Gate (4) |

---

## Files Changed

### Engine

| File | What changed |
|---|---|
| `engine/src/types.ts` | Added `DeliveryMode` type, extended `ProcessResult` with `deliveryMode`, `gateId`, `timeout`, `expectCount` |
| `engine/src/index.ts` | Exported `DeliveryMode` |
| `engine/src/runtime.ts` | **Full rewrite**: 4 delivery modes, suspension registry, collector registry, `resume()`, `collect()` |
| `engine/tests/delivery-modes.test.ts` | **New**: 12 tests for all four delivery modes |

### App-flow

| File | What changed |
|---|---|
| `grammar.yaml` | Added `fan`, `join`, `gate` type definitions |
| `src/grammar.ts` | Added imports for fan/join/gate processors, added switch cases, added `getIncomingFn` + `setIncomingLookup()` |
| `src/types.ts` | Added `getIncoming` to `ProcessorContext` |
| `src/processors/fan.ts` | **New**: fan processor — parallel split |
| `src/processors/join.ts` | **New**: join processor — collected merge |
| `src/processors/gate.ts` | **New**: gate processor — suspended delivery |
| `tests/hard-patterns.test.ts` | **New**: 15 tests for fan/join/gate |

### Runtime

| File | What changed |
|---|---|
| `runtime/src/runtime.ts` | Added `setIncomingLookup` call after boot |

---

## Key Design Decisions

1. **Delivery modes are opt-in on ProcessResult** — The default mode is sequential. Existing processors that don't set `deliveryMode` get identical behavior to the old loop. Zero migration.

2. **Engine doesn't know piece types** — The engine doesn't know "fan", "join", or "gate". It knows "parallel", "collected", "suspended". Language modules USE the modes. The engine PROVIDES them.

3. **Suspended delivery uses a gate registry, not a state machine** — Simpler. A `Map<string, Suspension>` holds node + timer + targets. `resume()` looks up the gate, clears the timer, delivers targets. No state transitions to manage.

4. **Collected delivery merges into structured output** — `{ results, errors, count, successCount, errorCount }`. Error signals (items with `__errorSignal: true`) go into `errors`, not `results`. Downstream pieces can handle both.

5. **Join auto-detects expectCount from incoming wires** — No manual count needed. The join processor counts `ctx.getIncoming(node.id).length` and sets `expectCount`. Single-wire joins pass through (no collection needed).

6. **Fan removes the array field from downstream payload** — The `over` field is stripped; each element is wrapped with the `as` name. This avoids carrying the full array into every parallel branch.

7. **Parallel failures are independent** — `Promise.allSettled` means one target failing doesn't stop others. Each failure is caught individually. The join downstream receives both successes and errors.

8. **Timeout is a normal branch, not an error** — The gate's timeout fires with `{ __timedOut: true }` through the same targets. It's a normal signal, not an error. The blueprint can wire it to a timeout handler or error handler.

9. **getIncoming added to ProcessorContext** — Join needs it to count incoming wires. The grammar stores `getIncomingFn` and wires it during boot via `setIncomingLookup()`.

---

## What's NOT Done (Future Phases)

- **Engine.ts facade does NOT expose `resume()` and `collect()` yet** — These are only on the `Runtime` class. Phase 7 (Live Editing) will expose them through the facade when the gateway needs them.
- **Gateway integration** — The gateway doesn't know about suspended gates or collectors yet. Phase 7+ will add endpoints for `POST /resume` and signal injection.
- **Grammar validation for fan/join/gate** — The grammar.yaml has the types, but blueprint validators don't check that fan has `over` and `as` properties yet.
- **Multi-grammar fan/join/gate** — Cross-grammar collected delivery isn't tested. The engine supports it (delivery modes are grammar-agnostic), but no test covers it.
