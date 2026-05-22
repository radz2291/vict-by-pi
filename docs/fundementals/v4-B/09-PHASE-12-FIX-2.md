# Phase 12 Fix 2 — removeWire Edge ID Mismatch

## The bug

`removeWire('validate', 'charge')` fails because the operator constructs edge IDs as `from->to` but the engine generates them as `__edge_0__`, `__edge_1__`, etc. The remove request sends an ID that doesn't match any real edge.

An agent can **add to** a live graph but cannot **restructure** one. This makes iterative editing impossible when you need to change connections.

## Root cause

When `addWire` creates an edge, the operator sends no `id` field:

```ts
// operator.ts → toEngineBatch, addWires section
add.push({
  from: wire.from,
  to: wire.to,
  properties: edgeProps,
  scope: wire.flow ?? null,
});
```

The engine auto-generates an ID:

```ts
// engine.ts → edit(), batch apply phase
const edgeId = edgeDef.id ?? `__edge_${this.edges.size}__`;
```

So the real edge gets an ID like `__edge_5__`.

But when `removeWire` constructs the remove batch:

```ts
// operator.ts → toEngineBatch, removeWires section
for (const { from, to } of batch.removeWires) {
  remove.push({ type: 'edge', id: `${from}->${to}` });
}
```

It sends `validate->charge` as the edge ID. The engine's `validateEdgeRemoval(id)` looks up this ID in the edge map, doesn't find it, and returns an error: `"Edge not found: validate->charge"`.

## The fix

The operator needs to resolve the real edge ID before removing. Two approaches:

### Approach A: Lookup in toEngineBatch (recommended)

In `toEngineBatch`, when processing `removeWires`, resolve the `{ from, to }` to the real edge ID using `GET /state` or `GET /trace/:id`.

The problem: `toEngineBatch` is a synchronous private method that only transforms data. It doesn't make HTTP calls.

**Better approach:** resolve the edge IDs in `removeWire()` itself, before calling `edit()`.

### Approach B: Resolve in removeWire (clean)

Change `removeWire` to look up the actual edge ID, then pass it to `edit()`.

The operator already has `trace()` which returns edge IDs. The trace response includes `flowsTo` and `receivesFrom` arrays, each with an `edge` field containing the real edge ID.

```ts
// Before (broken):
async removeWire(from: string, to: string): Promise<OperatorEditResult> {
  return this.edit({ removeWires: [{ from, to }] });
}

// After (fixed):
async removeWire(from: string, to: string): Promise<OperatorEditResult> {
  // Look up the real edge ID via trace
  const trace = await this.trace(from);
  const match = trace.flowsTo.find(e => e.to === to);
  if (!match) {
    return {
      applied: false,
      changes: { added: [], removed: [] },
      errors: [{ message: `No wire found from "${from}" to "${to}"` }],
      state: { storesPreserved: true, gatesPreserved: true, joinsPreserved: true },
    };
  }

  // Send the real edge ID to the engine
  return this.edit({ removeWiresById: [match.edgeId] });
}
```

This requires two changes:

1. **New internal batch type** — `removeWiresById: string[]` that sends real edge IDs directly
2. **`toEngineBatch` handles both** — `removeWires` (resolved by `removeWire`) becomes `removeWiresById` internally

### What to change in operator.ts

**1. Update the internal batch type:**

```ts
// In the private edit batch (internal, not exported):
// Replace removeWires with removeWiresById
interface InternalEditBatch {
  addPieces?: PieceDef[];
  addWires?: WireDef[];
  removePieces?: string[];
  removeWiresById?: string[];  // real edge IDs, not from->to
}
```

**2. Update `removeWire` to resolve the real ID:**

```ts
async removeWire(from: string, to: string): Promise<OperatorEditResult> {
  // Resolve the real edge ID via trace
  const traceResult = await this.trace(from);

  // Find the edge from this node to the target
  const edge = traceResult.edges.find(
    e => e.from === from && e.to === to
  );

  if (!edge) {
    return {
      applied: false,
      changes: { added: [], removed: [] },
      errors: [{ message: `No wire found from "${from}" to "${to}"` }],
      state: { storesPreserved: true, gatesPreserved: true, joinsPreserved: true },
    };
  }

  // Send the real edge ID
  const engineBatch = {
    remove: [{ type: 'edge' as const, id: edge.id }],
    add: [],
  };
  const raw = await this.post<any>('/edit', engineBatch);

  return this.mapEditResult(raw);
}
```

**3. Keep `edit()` for batch operations working:**

The public `edit()` method accepts `OperatorEditBatch` which has `removeWires: { from, to }[]`. This also needs the same fix. Two options:

- **Option A:** Resolve all `{ from, to }` pairs to edge IDs in `edit()` before calling `toEngineBatch`. This requires making `edit()` async (it already is — it calls `this.post`).
- **Option B:** Add a private helper `resolveEdgeIds()` that takes `{ from, to }[]` and returns real edge IDs.

Recommended: Option B.

```ts
private async resolveEdgeIds(pairs: Array<{ from: string; to: string }>): Promise<string[]> {
  const edgeIds: string[] = [];

  for (const { from, to } of pairs) {
    const traceResult = await this.trace(from);
    const edge = traceResult.edges.find(
      (e: any) => e.from === from && e.to === to
    );
    if (edge) {
      edgeIds.push(edge.id);
    }
    // If not found, skip it — the engine will report "edge not found" if needed
  }

  return edgeIds;
}
```

Then in `edit()`:

```ts
async edit(batch: OperatorEditBatch): Promise<OperatorEditResult> {
  // Resolve edge IDs before building the engine batch
  let edgeIdsToRemove: string[] = [];
  if (batch.removeWires && batch.removeWires.length > 0) {
    edgeIdsToRemove = await this.resolveEdgeIds(batch.removeWires);
  }

  const engineBatch = this.toEngineBatch(batch, edgeIdsToRemove);
  const raw = await this.post<any>('/edit', engineBatch);
  return this.mapEditResult(raw);
}
```

And `toEngineBatch` uses the resolved IDs instead of constructing `from->to`:

```ts
private toEngineBatch(batch: OperatorEditBatch, resolvedEdgeIds?: string[]): any {
  const add: any[] = [];
  const remove: any[] = [];

  // ... addPieces and addWires stay the same ...

  if (batch.removePieces) {
    for (const id of batch.removePieces) {
      remove.push({ type: 'node', id });
    }
  }

  if (resolvedEdgeIds) {
    for (const id of resolvedEdgeIds) {
      remove.push({ type: 'edge', id });
    }
  }

  return { add, remove };
}
```

## What to check before fixing

1. Read `agent/src/operator.ts` — the `removeWire`, `edit`, and `toEngineBatch` methods
2. Read `agent/src/trace.ts` — confirm the trace function returns edge IDs in the response
3. Read `engine/src/engine.ts` — the `edit()` batch handling, specifically how it processes `remove` items with `{ type: 'edge', id }`
4. Read `engine/src/edge.ts` — confirm `delete(id)` deletes by the real edge ID
5. Read `engine/src/editor.ts` — `validateEdgeRemoval(id)` — confirm it also uses the real edge ID

## Trace response structure (what you'll query)

The trace endpoint returns `OperatorTraceResult`:

```ts
interface OperatorTraceResult {
  pieceId: string;
  nodes: Array<{ id: string; type: string; properties: Record<string, any> }>;
  edges: Array<{ id: string; from: string; to: string; carries?: string; error?: boolean }>;
}
```

The `edges` array contains real edge IDs. Filter by `from` and `to` to find the edge you want to remove.

## Edge cases to handle

1. **Multiple edges between same nodes** — If there are two wires from A to B (e.g., one normal, one error), `trace(from).edges` will have both. You need to match on more than just `from`/`to`. Check `error` or other properties to disambiguate.

   Current `WireDef` only has `{ from, to }` for removal. If we need to remove a specific wire when multiple exist between the same nodes, we need to extend `WireDef`:
   ```ts
   interface WireRemoval {
     from: string;
     to: string;
     error?: boolean;   // disambiguate when multiple edges exist
   }
   ```

   Or the trace lookup could return all matching edges and remove all of them.

2. **Wire doesn't exist** — Return a clear error: `"No wire found from X to Y"`. Don't silently succeed.

3. **Trace fails** — If `trace(from)` fails (node doesn't exist), return a clear error instead of crashing.

## Tests to write

### removeWire resolves edge ID correctly

```ts
it('removes a wire by looking up the real edge ID', async () => {
  // Add two pieces and a wire
  await op.addPiece({ id: 'a', type: 'source', does: 'Test' });
  await op.addPiece({ id: 'b', type: 'function', does: 'Test' });
  await op.addWire({ from: 'a', to: 'b', carries: 'data' });

  // Verify wire exists via trace
  const before = await op.trace('a');
  expect(before.edges.length).toBe(1);

  // Remove the wire
  const result = await op.removeWire('a', 'b');
  expect(result.applied).toBe(true);
  expect(result.changes.removed.length).toBe(1);

  // Verify wire is gone via trace
  const after = await op.trace('a');
  expect(after.edges.length).toBe(0);
});

it('returns error when wire does not exist', async () => {
  const result = await op.removeWire('nonexistent', 'also-nonexistent');
  expect(result.applied).toBe(false);
  expect(result.errors[0].message).toContain('No wire found');
});

it('removes error wire specifically when multiple wires exist between same nodes', async () => {
  // Add pieces
  await op.addPiece({ id: 'a', type: 'function', does: 'Test' });
  await op.addPiece({ id: 'b', type: 'function', does: 'Test' });

  // Add normal wire and error wire between same nodes
  await op.addWire({ from: 'a', to: 'b', carries: 'data' });
  await op.addWire({ from: 'a', to: 'b', carries: 'error', error: true });

  // Remove only the error wire
  const result = await op.removeWire('a', 'b'); // should this remove both? or need disambiguation?
  // Document the expected behavior in the test
});
```

### Batch edit with removeWires

```ts
it('resolves edge IDs in batch edit', async () => {
  // Add pieces and wires
  await op.addPiece({ id: 'a', type: 'source', does: 'Test' });
  await op.addPiece({ id: 'b', type: 'function', does: 'Test' });
  await op.addPiece({ id: 'c', type: 'sink', does: 'Test' });
  await op.addWire({ from: 'a', to: 'b', carries: 'data' });
  await op.addWire({ from: 'b', to: 'c', carries: 'data' });

  // Remove both wires in one batch
  const result = await op.edit({
    removeWires: [
      { from: 'a', to: 'b' },
      { from: 'b', to: 'c' },
    ]
  });
  expect(result.applied).toBe(true);
  expect(result.changes.removed.length).toBe(2);
});
```

### Regression: addWire + removeWire + addWire again

```ts
it('can add, remove, and re-add a wire', async () => {
  await op.addPiece({ id: 'a', type: 'source', does: 'Test' });
  await op.addPiece({ id: 'b', type: 'function', does: 'Test' });

  // Add wire
  await op.addWire({ from: 'a', to: 'b', carries: 'data' });
  // Remove it
  await op.removeWire('a', 'b');
  // Add it again
  const result = await op.addWire({ from: 'a', to: 'b', carries: 'data' });
  expect(result.applied).toBe(true);

  // Verify flow still works
  const trace = await op.trace('a');
  expect(trace.edges.length).toBe(1);
});
```

### Regression: removePiece still removes connected edges

```ts
it('removePiece still works after removeWire fix', async () => {
  await op.addPiece({ id: 'a', type: 'source', does: 'Test' });
  await op.addPiece({ id: 'b', type: 'function', does: 'Test' });
  await op.addWire({ from: 'a', to: 'b', carries: 'data' });

  // Remove the piece (engine should also remove connected edges)
  const result = await op.removePiece('b');
  expect(result.applied).toBe(true);

  // Wire should be gone
  const trace = await op.trace('a');
  expect(trace.edges.length).toBe(0);
});
```

## Also fix: handler directory in briefing

While you're in the codebase, fix the minor gap:

In `lang-app/grammar.yaml`, the guide section should include the handler directory convention. Find the guide section and add:

```yaml
- title: Handler files
  content: |
    Handler files live in <app-dir>/handlers/*.ts.
    Each handler exports a function that receives (payload, { stateManager }) and returns a result.
    Example: if your app is at ./my-app, handlers go in ./my-app/handlers/*.ts.
    After adding or editing handler files, restart the server for changes to take effect.
```

And add one line to the briefing guide about write behavior and stores:

```yaml
- title: Write behavior and stores
  content: |
    The write behavior stores data automatically. No wire from the function to the store is needed.
    If you add a wire AND use write behavior, data may appear twice in the store.
```

## Run after fixing

```bash
cd /Users/YBRJ/Desktop/RZ/Vict/agent && npm test
cd /Users/YBRJ/Desktop/RZ/Vict/engine && npm test
cd /Users/YBRJ/Desktop/RZ/Vict/lang-app && npm test
cd /Users/YBRJ/Desktop/RZ/Vict/runtime && npm test
```

All tests must pass. No regressions.

## Verify the fix manually

1. Start a test server
2. Add two pieces and a wire via the operator
3. `removeWire(from, to)` — should succeed
4. `trace(from)` — wire should be gone
5. Add the wire back — should succeed
6. Execute a flow through it — should work

## What NOT to do

- Do NOT change the engine's edge ID format — `__edge_N__` is fine, the operator just needs to look it up
- Do NOT change the engine's `edit()` batch contract — `{ type: 'edge', id }` is correct
- Do NOT add edge lookup endpoints to the engine — the operator already has `trace()` which returns edge IDs
- Do NOT make `toEngineBatch` async — keep it as a synchronous data transformation. Do the async lookup in `removeWire()` and `edit()` before calling `toEngineBatch`.
- Do NOT silently ignore wires that aren't found — return a clear error
