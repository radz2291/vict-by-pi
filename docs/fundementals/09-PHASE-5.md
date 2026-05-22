# Phase 5 — Delivery Primitives + Fan / Join / Gate

## Files to REWRITE (not edit)

This phase rewrites the core engine delivery loop. The current `runtime.ts` is 130 lines of sequential-only delivery. Do not patch it — write it fresh with all four delivery modes built in from day one.

- **`engine/src/runtime.ts`** — rewrite from scratch. Sequential, parallel, suspended, and collected delivery all built in. Error wire routing built in (not added later). The current file's processNode → for loop → recursive call becomes a proper delivery engine with suspension registries and collection buffers.

Do NOT also rewrite `engine/src/engine.ts` here — that happens in Phase 7 (Live Editing). The facade just calls into runtime.ts. Adding delivery modes to runtime.ts is enough for this phase.

## Before you start

1. READ the hard patterns spec:
   `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-A/06-HARD-PATTERNS.md`

2. READ the current engine delivery loop:
   `/Users/YBRJ/Desktop/RZ/Vict/engine/src/runtime.ts`

3. READ the v4-B engine spec for delivery modes:
   `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/01-PROPOSAL.md` (section "Delivery primitives")

4. Run existing tests:
   ```bash
   cd /Users/YBRJ/Desktop/RZ/Vict/engine && npm test    # 91
   cd /Users/YBRJ/Desktop/RZ/Vict/app-flow && npm test   # 105
   ```
   Record test counts. All must pass.

## What to build

### Part A: Extend ProcessResult with delivery modes

In `/Users/YBRJ/Desktop/RZ/Vict/engine/src/types.ts`, extend:

```ts
interface ProcessResult {
  result: any;
  targets: Target[];
  deliveryMode?: 'sequential' | 'parallel' | 'suspended' | 'collected';
  // Extensions for specific modes:
  gateId?: string;        // for suspended mode
  timeout?: number;       // for suspended mode (seconds)
  expectCount?: number;   // for collected mode
}
```

### Part B: Modify the delivery loop

In `/Users/YBRJ/Desktop/RZ/Vict/engine/src/runtime.ts`, extend the `processNode` method.

The current loop processes targets sequentially in a `for` loop. Extend it to handle four modes:

| Mode | Behavior |
|---|---|
| **Sequential** (default) | Current behavior. Deliver to targets one at a time. |
| **Parallel** | Fire all targets simultaneously using `Promise.allSettled`. One fails → that item errors independently. Others continue. |
| **Suspended** | Pause. Register the gate ID + timeout. Start a timer. Do NOT process targets. Return control. |
| **Collected** | Register a collector for this node. Buffer incoming signals until `expectCount` is reached. Then emit merged result to targets. |

The engine does NOT know what "fan", "gate", or "join" ARE. It knows HOW to deliver in these modes. Language modules USE these modes by setting `deliveryMode` in their ProcessResult.

#### Suspended delivery details

When `deliveryMode === 'suspended'`:
1. Store the gate ID, the node, and the timeout in an internal registry
2. Start a timer for the timeout (if set)
3. Return from processNode — the delivery loop pauses here
4. When external signal arrives via `inject(gateId, payload)`, resume processing from this node
5. When timeout fires, inject `{ __timedOut: true }` into the node

Add to the Runtime class:
```ts
private suspensions: Map<string, { node: EngineNode, timer?: NodeJS.Timeout }>
```

#### Collected delivery details

When `deliveryMode === 'collected'`:
1. Store the node ID and expectCount in an internal registry
2. Buffer each signal that arrives at this node
3. When buffer reaches expectCount, merge into `{ results: [...], errors: [...] }` and deliver to targets
4. Clear the collector

Add to the Runtime class:
```ts
private collectors: Map<string, { expected: number, collected: Target[] }>
```

### Part C: Three new piece types

Add to `/Users/YBRJ/Desktop/RZ/Vict/app-flow/grammar.yaml`:

```yaml
  fan:
    description: "Splits signal across an array field. One output per element."
    connects-to: [function, external]
    properties:
      over: { type: string, required: true, description: "Array field to iterate" }
      as: { type: string, required: true, description: "Name for each element" }

  join:
    description: "Waits for all expected inputs, merges."
    connects-to: [function, sink, external]

  gate:
    description: "Suspends until external event or timeout."
    connects-to: [function, sink, external]
    properties:
      timeout: { type: number, description: "Seconds before timeout branch" }
```

Update the grammar class to include these in the types array and processNode switch.

### Part D: Three new processors

Create in `/Users/YBRJ/Desktop/RZ/Vict/app-flow/src/processors/`:

**fan.ts**
- Read `over` field from properties → get that array from payload
- Create one target per array element, wrapping it with the `as` name
- Set `deliveryMode: 'parallel'`
- The single outgoing wire fires N times (once per element)

**join.ts**
- Count incoming wires using `ctx.getIncoming(node.id).length`
- Set `deliveryMode: 'collected'` with `expectCount = incoming count`
- No targets until collection is complete (engine handles the buffering)

**gate.ts**
- Set `deliveryMode: 'suspended'` with `gateId = node.id` and `timeout` from properties
- No targets until resumed (engine handles the suspension)

## Write tests FIRST

Engine tests (`/Users/YBRJ/Desktop/RZ/Vict/engine/tests/delivery-modes.test.ts`):
- Sequential delivery: 3 targets, all succeed (verify existing behavior unchanged)
- Parallel delivery: 3 targets, all succeed, all run simultaneously
- Parallel delivery: 3 targets, 1 fails → other 2 succeed, error for the failed one
- Suspended delivery: inject → paused → external injection resumes → targets fire
- Suspended delivery: inject → paused → timeout fires → timeout branch targets fire
- Collected delivery: 3 signals arrive → all collected → merged result delivered to targets

Processor tests (`/Users/YBRJ/Desktop/RZ/Vict/app-flow/tests/hard-patterns.test.ts`):
- Fan: array of 3 items → 3 targets, each carrying single item wrapped with `as` name
- Fan: empty array → 0 targets
- Fan: missing array field → error
- Join: 3 incoming wires → expectCount = 3
- Gate: timeout set → suspended mode with correct timeout
- Gate: no timeout → suspended mode with no timer

## How to verify

```bash
cd /Users/YBRJ/Desktop/RZ/Vict/engine && npm test      # 91 existing + new delivery mode tests
cd /Users/YBRJ/Desktop/RZ/Vict/app-flow && npm test    # 105 existing + new hard pattern tests
```

All existing tests must still pass. The sequential delivery mode MUST produce identical behavior to the current loop. New tests must pass.

Write results in `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/phase5-results.md`
