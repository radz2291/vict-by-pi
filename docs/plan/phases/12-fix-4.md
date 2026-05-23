# Phase 12 Fix 4 — `suspended: true` on Non-Suspended Executions

## The bug

`POST /execute` returns `suspended: true` for executions that never hit a gate. A cheap order ($15) that goes through the full pipeline without touching the gate still reports `suspended: true` if a previous execution left a different gate suspended.

## Root cause

In `runtime/src/app-instance.ts`, the `execute()` method checks suspension globally:

```ts
// Detect suspension: check if any gate is now suspended
const suspendedGates = engine.getSuspendedGates();
const suspended = suspendedGates.length > 0;
```

`getSuspendedGates()` returns ALL currently suspended gates in the entire engine. This doesn't tell you whether **this specific execution** caused a suspension. If execution A hits a gate and suspends, then execution B runs a completely different flow that doesn't touch any gate, execution B still reports `suspended: true` because execution A's gate is still pending.

## The fix

Track which gates were suspended **before** the execution, then compare after. Only report `suspended: true` if a new gate was suspended by this execution.

In `runtime/src/app-instance.ts`, `execute()` method:

**Before:**
```ts
await engine.inject(nodeId, payload);

// ...

const suspendedGates = engine.getSuspendedGates();
const suspended = suspendedGates.length > 0;
const suspendedAt = suspended ? suspendedGates[suspendedGates.length - 1] : undefined;
```

**After:**
```ts
// Snapshot gates before execution
const gatesBefore = new Set(engine.getSuspendedGates());

await engine.inject(nodeId, payload);

// ...

// Only report suspended if THIS execution caused a new suspension
const gatesAfter = engine.getSuspendedGates();
const newSuspended = gatesAfter.filter(g => !gatesBefore.has(g));
const suspended = newSuspended.length > 0;
const suspendedAt = suspended ? newSuspended[newSuspended.length - 1] : undefined;
```

This way:
- If execution A hits gate `wait-for-manager` → `gatesBefore = []`, `gatesAfter = ['wait-for-manager']`, `newSuspended = ['wait-for-manager']` → `suspended: true` ✅
- If execution B runs a different flow without a gate → `gatesBefore = ['wait-for-manager']`, `gatesAfter = ['wait-for-manager']`, `newSuspended = []` → `suspended: false` ✅
- If execution C hits a different gate `wait-for-approval` → `gatesBefore = ['wait-for-manager']`, `gatesAfter = ['wait-for-manager', 'wait-for-approval']`, `newSuspended = ['wait-for-approval']` → `suspended: true`, `suspendedAt: 'wait-for-approval'` ✅
- If execution D resumes gate `wait-for-manager` and the flow hits a new gate → `gatesBefore = ['wait-for-manager']`, `gatesAfter = ['new-gate']`, `newSuspended = ['new-gate']` → `suspended: true`, `suspendedAt: 'new-gate'` ✅

## What to check before fixing

1. Read `runtime/src/app-instance.ts` — find the `execute()` method (around line 89)
2. Read `engine/src/runtime.ts` — `getSuspendedGates()` method, understand the suspension registry
3. Read `engine/src/engine.ts` — `getSuspendedGates()` delegation

## Tests to write

### Suspended only reports new suspensions

```ts
it('reports suspended: true only when this execution caused the suspension', async () => {
  // Build a graph with two flows:
  // Flow 1: source-A → gate-A → sink-A
  // Flow 2: source-B → function-B → sink-B (no gate)

  // Execute flow 1 → should return suspended: true, suspendedAt: 'gate-A'
  const result1 = await app.execute('source-A', { data: 'test' });
  expect(result1.suspended).toBe(true);
  expect(result1.suspendedAt).toBe('gate-A');

  // Execute flow 2 → should return suspended: false (gate-A is still pending but this flow didn't hit it)
  const result2 = await app.execute('source-B', { data: 'test' });
  expect(result2.suspended).toBe(false);
  expect(result2.suspendedAt).toBeUndefined();
});

it('reports correct gate when multiple gates exist', async () => {
  // Build a graph with two gates:
  // source-X → gate-X → sink-X
  // source-Y → gate-Y → sink-Y

  // Execute X → suspends at gate-X
  const resultX = await app.execute('source-X', {});
  expect(resultX.suspended).toBe(true);
  expect(resultX.suspendedAt).toBe('gate-X');

  // Execute Y → suspends at gate-Y
  const resultY = await app.execute('source-Y', {});
  expect(resultY.suspended).toBe(true);
  expect(resultY.suspendedAt).toBe('gate-Y');

  // Execute X again → should report gate-X (new suspension for X), NOT gate-Y
  // Note: gate-X is already suspended. Second inject may fail or create a second suspension.
  // This depends on implementation — document the expected behavior.
});

it('reports suspended: false after gate is resumed', async () => {
  // source → gate → sink
  const result1 = await app.execute('source', { data: 'test' });
  expect(result1.suspended).toBe(true);

  // Resume the gate
  await app.resumeGate('gate', { approved: true }, 'approved');

  // Execute again → should report suspended: false
  const result2 = await app.execute('source', { data: 'test' });
  expect(result2.suspended).toBe(true); // This one DOES hit the gate again
  expect(result2.suspendedAt).toBe('gate');
});
```

### Regression: existing execute behavior unchanged

```ts
it('execute without any gates returns suspended: false', async () => {
  // Simple flow: source → function → sink (no gate)
  const result = await app.execute('source', { data: 'test' });
  expect(result.suspended).toBe(false);
  expect(result.suspendedAt).toBeUndefined();
  expect(result.success).toBe(true);
});
```

## Run after fixing

```bash
cd /Users/YBRJ/Desktop/RZ/Vict/runtime && npm test
cd /Users/YBRJ/Desktop/RZ/Vict/engine && npm test
```

All tests must pass. No regressions.

## What NOT to do

- Do NOT clear the suspension registry before checking — other executions may depend on suspended gates
- Do NOT change the suspension API in the engine — the engine correctly tracks all suspensions. The bug is only in how `execute()` reports them.
- Do NOT add a "flow ID" or "execution ID" concept — the before/after comparison is sufficient without adding tracking infrastructure
