# Phase 12 Fix 5 — Server Crash on Rejected Gate Resume

## The bug

During the Phase 12 field test, the server crashed (ECONNRESET) when resuming a gate with the `"rejected"` condition. The approved branch worked fine. The crash happened during the resume operation itself — the client got a connection reset, not an error response.

After restart, the same rejected resume worked correctly.

## Root cause investigation

The crash is likely an **unhandled rejection** or **uncaught exception** inside the async processing chain during gate resume. The HTTP server's try/catch in `http.ts` should catch errors and return 500, so the crash must be happening in one of these scenarios:

1. **A handler in the rejected branch throws an unhandled error** — the `processNode` chain might throw, and if the error propagation in `runtime.ts` doesn't catch it, Node.js terminates the process.

2. **The suspension registry is in an inconsistent state** — if the same gate was suspended multiple times (two executions hit the same gate), the resume might find stale data.

3. **A timing issue with the event listener** — `resumeGate()` in `app-instance.ts` subscribes to events, resumes the gate, then processes events. If the resume triggers processing that errors, the event listener might not be properly unsubscribed.

## Where to look

### 1. The resume → deliver chain in `engine/src/runtime.ts`

The `resume()` method (line ~102) does:
```ts
this.suspensions.delete(gateId);
// ... filter targets by condition ...
await this.deliverTargets(targets);
```

`deliverTargets` calls `processNode` for each target. If a processor throws inside `deliverTargets`, and the error isn't caught, the rejection propagates up.

Check: does `resume()` have error handling? Looking at the code — it does NOT have a try/catch. If `deliverTargets` throws, the error propagates to the caller.

### 2. The `resumeGate()` wrapper in `runtime/src/app-instance.ts`

```ts
try {
  const resumed = await engine.resume(gateId, payload, { condition, mergeOriginal: true });
  if (!resumed) {
    return { resumed: false, ... };
  }
} catch (err) {
  return { resumed: false, ..., error: err.message };
} finally {
  unsub();
}
```

This has a try/catch, so errors from `engine.resume()` should be caught. BUT — if the error is thrown asynchronously (not in the same microtask), the try/catch won't catch it. For example, if `deliverTargets` starts an async operation that rejects later.

### 3. The `processNode` error handling in `engine/src/runtime.ts`

```ts
private async processNode(node: EngineNode, payload: any): Promise<void> {
  this.activeCount++;
  try {
    const result = await this.engine.processNode(node, payload);
    // ... delivery logic ...
  } catch (error) {
    await this.handleError(node, payload, error);
  } finally {
    this.activeCount--;
  }
}
```

`processNode` has a try/catch that calls `handleError`. But `handleError` itself is async and could throw. If `handleError` throws, the error propagates.

### 4. The `handleError` method

```ts
private async handleError(node: EngineNode, payload: any, error: unknown): Promise<void> {
  // ... builds error signal ...
  // ... routes to error wires ...
  for (const wire of errorWires) {
    const destNode = this.nodeSystem.read(wire.to);
    if (destNode) {
      await this.processNode(destNode, errorSignal);
    }
  }
  // ...
}
```

If `processNode` throws inside `handleError`, and there's no catch, the rejection propagates. This could be the chain: resume → deliver → processNode → handler throws → handleError → processNode again → throws again → unhandled.

## The fix

### Fix A: Add error handling to `resume()` in `engine/src/runtime.ts`

The `resume()` method should catch errors from delivery and not let them propagate as unhandled rejections:

```ts
// In engine/src/runtime.ts, resume() method
async resume(gateId: string, payload: any, options?: { condition?: string; mergeOriginal?: boolean }): Promise<boolean> {
  const suspension = this.suspensions.get(gateId);
  if (!suspension) return false;

  if (suspension.timer) {
    clearTimeout(suspension.timer);
  }

  this.suspensions.delete(gateId);

  const effectivePayload = options?.mergeOriginal !== false && suspension.originalPayload
    ? { ...suspension.originalPayload, ...payload }
    : payload;

  this.emit({
    type: 'node-processed',
    nodeId: gateId,
    payload: effectivePayload,
  });

  const targets = options?.condition
    ? suspension.targets.filter(t => {
        const edge = this.edgeSystem.read(t.edgeId);
        if (!edge) return false;
        const on = edge.properties?.on;
        if (on === undefined || on === null) {
          const hasMatchingEdge = suspension.targets.some(other => {
            const otherEdge = this.edgeSystem.read(other.edgeId);
            return otherEdge?.properties?.on === options.condition;
          });
          return !hasMatchingEdge;
        }
        return on === options.condition;
      })
    : suspension.targets;

  // Wrap delivery in try/catch — errors in downstream processing
  // should not crash the server
  try {
    await this.deliverTargets(targets.map(t => ({ ...t, payload: effectivePayload })));
  } catch (err) {
    // Log the error but don't let it propagate — the resume itself succeeded
    this.emit({
      type: 'node-error',
      nodeId: gateId,
      error: err instanceof Error ? err.message : String(err),
    });
  }

  return true;
}
```

### Fix B: Add a global unhandled rejection handler in `http.ts`

As a safety net, catch any unhandled rejections in the HTTP server process:

In `runtime/src/http.ts`, add before the server creation:

```ts
// Catch unhandled rejections from async processing
process.on('unhandledRejection', (reason) => {
  console.error('Unhandled rejection in Vict server:', reason);
  // Don't crash — log and continue
});
```

This prevents server crashes from any future unhandled rejections.

### Fix C: Make `handleError` not throw

In `engine/src/runtime.ts`, the `handleError` method should catch errors from its own processing:

```ts
private async handleError(node: EngineNode, payload: any, error: unknown): Promise<void> {
  try {
    // ... existing logic ...
  } catch (secondaryError) {
    // Error during error handling — log but don't throw
    this.emit({
      type: 'node-error',
      nodeId: node.id,
      error: `Error handler failed: ${secondaryError instanceof Error ? secondaryError.message : String(secondaryError)}`,
    });
  }
}
```

## What to check before fixing

1. Read `engine/src/runtime.ts` — the `resume()` method (line ~102), `deliverTargets()` (line ~168), and `handleError()` (line ~190)
2. Read `runtime/src/app-instance.ts` — the `resumeGate()` method (line ~220)
3. Read `runtime/src/http.ts` — the server error handling
4. Read `lang-app/src/processors/gate.ts` — the gate processor

## How to reproduce the crash

This is the hardest part. The crash may only happen under specific conditions:
- A specific graph configuration
- A handler that throws in the rejected branch
- Multiple executions hitting the same gate

Try to reproduce by:

1. Build a graph with a gate that has two condition branches (approved, rejected)
2. The rejected branch has a handler that does something non-trivial
3. Execute → suspend at gate
4. Resume with `"rejected"` condition
5. Observe if the server crashes

If you can't reproduce it, apply the fixes anyway — they're defensive measures that prevent crashes even if the exact trigger is hard to reproduce.

## Tests to write

### Resume doesn't crash on downstream errors

```ts
it('gate resume does not crash when downstream handler throws', async () => {
  // Build: source → gate → function-with-bad-handler → sink
  // The function handler always throws
  const result1 = await app.execute('source', { data: 'test' });
  expect(result1.suspended).toBe(true);

  // Resume — the downstream handler will throw, but resume should not crash
  const result2 = await app.resumeGate('gate', { approved: true }, 'approved');
  expect(result2.resumed).toBe(true);
  // The error should be in the events, not a crash
});
```

### Resume with rejected branch works

```ts
it('gate resume with rejected condition fires only rejected branch', async () => {
  // Build: source → gate → function[approve] (condition: approved)
  //                        → function[reject] (condition: rejected)
  await app.execute('source', { data: 'test' });

  const result = await app.resumeGate('gate', { reason: 'denied' }, 'rejected');
  expect(result.resumed).toBe(true);
  expect(result.branch).toBe('rejected');

  // Verify only the rejected handler ran, not the approved one
  const state = app.inspect();
  // ... check that reject handler output exists and approve handler output doesn't
});
```

### Multiple sequential resumes

```ts
it('can resume the same gate multiple times across different executions', async () => {
  // Execute → suspend → resume approved → verify
  // Execute → suspend → resume rejected → verify
  // Both should work without crashes

  const exec1 = await app.execute('source', { id: 1 });
  expect(exec1.suspended).toBe(true);
  const resume1 = await app.resumeGate('gate', { approved: true }, 'approved');
  expect(resume1.resumed).toBe(true);

  const exec2 = await app.execute('source', { id: 2 });
  expect(exec2.suspended).toBe(true);
  const resume2 = await app.resumeGate('gate', { rejected: true }, 'rejected');
  expect(resume2.resumed).toBe(true);
});
```

### Server survives any error

```ts
it('server does not crash on any resume error', async () => {
  // Resume a gate that doesn't exist
  const result = await app.resumeGate('nonexistent-gate', {}, 'approved');
  expect(result.resumed).toBe(false);

  // Server should still be running — execute should still work
  const alive = await app.execute('source', { data: 'test' });
  expect(alive.success).toBeDefined();
});
```

## Run after fixing

```bash
cd /Users/YBRJ/Desktop/RZ/Vict/engine && npm test
cd /Users/YBRJ/Desktop/RZ/Vict/runtime && npm test
cd /Users/YBRJ/Desktop/RZ/Vict/lang-app && npm test
```

All tests must pass. No regressions.

## Verify manually

1. Start a test server
2. Build a graph with a gate + approved/rejected branches
3. Execute → suspend at gate
4. Resume with `"approved"` — should work, no crash
5. Execute again → suspend at gate
6. Resume with `"rejected"` — should work, no crash
7. Make one of the branch handlers throw
8. Execute → suspend → resume — server should survive the error, return it in the response

## What NOT to do

- Do NOT suppress the error silently — emit it as a `node-error` event so it shows in the event log
- Do NOT remove the try/catch in `app-instance.ts` `resumeGate()` — keep both layers of protection
- Do NOT change the gate processor — it's correct. The issue is in error propagation during resume delivery.
- Do NOT add a timeout to resume operations — the delivery should complete normally or fail gracefully
