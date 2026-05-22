# Phase 4 Results — Seven Behaviors

**Date:** 2026-05-22
**Status:** ✅ Complete

---

## What Was Built

### Part A: behaviors.ts

Created `/app-flow/src/behaviors.ts` — seven built-in behavior handlers.

Each behavior is a plain async function. No DSL. No special syntax. They receive a `BehaviorConfig`, the payload, and a `BehaviorContext`. They return a result.

| Behavior | What it does | Input → Output |
|---|---|---|
| **map** | Transform fields from input to output | Payload → mapped object |
| **call** | HTTP request to external service | Payload → response JSON |
| **write** | Write to a store (side effect) | Payload → payload (passthrough) |
| **route** | Branch on a field value | Payload → `{ branch, data }` |
| **pick** | Select specific fields | Payload → subset object |
| **default** | Fill missing fields with defaults | Payload → payload + defaults |
| **template** | Produce a string from a template | Payload → string |

Expression resolution system:
- Bare word → field from payload (`customer` → `payload.customer`)
- `'quoted text'` → literal string
- `+` → string concatenation
- `{{field}}` → template resolution
- `{{config.X}}` → config reference (for `call` behavior)

Registry pattern: `BEHAVIOR_HANDLERS` maps type names to handler functions. The function processor looks up `behavior.type` the same way it looks up a handler by name. One code path.

### Part B+D: Function processor rewrite

Rewrote `/app-flow/src/processors/function.ts` from scratch.

Dispatch priority: **behavior → handler → passthrough**

```
1. piece.properties.behavior?  → executeBehavior()
2. piece.properties.handler?   → call handler (with composition support)
3. neither?                    → passthrough (result = payload)
```

If both `behavior` and `handler` are set, behavior wins. The grammar should validate mutual exclusivity, but the processor handles it gracefully.

### Part C: Contract enforcement

The function processor wraps both behaviors and handlers:

```
1. Execute behavior or handler → get result
2. If piece.output contract declared → ShapeChecker.validate(result, contract)
3. If invalid → throw with specific error naming the source (behavior/handler)
```

Contract enforcement is opt-in. Pieces without an `output` contract skip validation entirely.

### Error wire routing (Phase 6 preview)

The rewritten processor includes error wire routing built in:

```
try {
  // execute behavior/handler
  // enforce output contract
} catch (err) {
  // Check for error wires (edges with error: true)
  // If found → construct error-signal and deliver to those wires
  // If not found → re-throw, flow stops
}
```

Error wires won't be added to blueprints until Phase 6, but the routing logic is already in place.

---

## Test Counts

### Before Phase 4

| Package | Tests |
|---|---|
| engine | 115 |
| app-flow | 120 |
| pi-service | 36 |
| layout | 64 |
| runtime | 46 |
| gateway | 9 |
| grammar | 66 |
| **Total** | **456** |

### After Phase 4

| Package | Tests | Change |
|---|---|---|
| engine | 115 | — |
| app-flow | 171 | +51 (behaviors) |
| pi-service | 36 | — |
| layout | 64 | — |
| runtime | 46 | — |
| gateway | 9 | — |
| grammar | 66 | — |
| **Total** | **507** | **+51** |

All 507 tests pass. Zero existing tests broken.

---

## Files Changed

### New files

| File | Purpose |
|---|---|
| `app-flow/src/behaviors.ts` | Seven behavior handlers + expression resolution + config references |
| `app-flow/tests/behaviors.test.ts` | 51 tests: expression resolution (8), config references (4), each behavior (3-7), registry (2), function processor integration (6) |

### Rewritten files

| File | What changed |
|---|---|
| `app-flow/src/processors/function.ts` | Complete rewrite: behavior→handler→passthrough dispatch, contract enforcement, error wire routing |

---

## Key Design Decisions

1. **Behaviors are pre-registered handlers** — No special code path. `BEHAVIOR_HANDLERS` is a map. The processor looks up `behavior.type` the same way it looks up a handler by name. This means adding new behaviors is a one-line registration.

2. **Expression resolution is three syntaxes** — Bare words (field references), single-quoted literals, and `+` concatenation cover the map behavior's needs. Template `{{field}}` syntax covers template and config references. No attempt to build a full expression language.

3. **Write is a side-effect passthrough** — The write behavior modifies a store but returns the payload unchanged. This lets subsequent pieces in the graph still see the original data. The write is a side-effect, not a transformation.

4. **Route returns `{ branch, data }` — not the wire itself.** The processor's `buildTargets` function matches `edge.properties.on` against the branch name. The behavior doesn't know about wires. It just names the branch.

5. **Contract enforcement names the source** — Error messages say `Behavior "map" on "transform-msg" violated output contract "strict-contract"` or `Handler "processOrder" on "charge-card" violated...`. This makes debugging fast — you know exactly which behavior/handler and which piece failed.

6. **Error wire routing built in** — The processor already checks for error wires on catch. This means Phase 6 (error wires) just needs blueprint support and validator tests. The processor routing is done.

7. **Function processor rewritten once, not patched three times** — The file now has behaviors + contract enforcement + error routing all integrated. Phases 5 and 6 don't need to touch this file again.

---

## What's NOT Done (Future Phases)

- **Grammar validation of mutual exclusivity** — The grammar should reject pieces with both `behavior` and `handler`. Currently the processor handles it (behavior wins), but it should be caught at validation time.
- **Behavior validation** — The grammar should validate behavior configs (e.g., `write` must have `store` and `intent`). Currently invalid configs throw at runtime.
- **`call` behavior retry/recovery** — No retry logic. If the HTTP call fails, the error flows to error wires or stops the flow.
- **`write` with `ref` type** — The upsert logic uses `id` matching. More sophisticated matching (e.g., composite keys) would need handler code.
