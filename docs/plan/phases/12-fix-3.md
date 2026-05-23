# Phase 12 Fix 3 — Edge ID Counter Collision

## The bug

After several add/remove cycles without restarting the server, auto-generated edge IDs (`__edge_0__`, `__edge_1__`, etc.) collide with existing IDs. Adding a new wire fails with `"Edge already exists: __edge_N__"` even though the edge being added is different from the one that already has that ID.

The field test agent hit this directly: after adding and removing multiple wires during Steps 2-5, the 6th wire addition in Step 5 failed with `"Edge already exists: __edge_10__"`. After restarting the server (which rebuilds from the persisted blueprint.yaml), the counter reset and everything worked.

## Root cause

There are two places in `engine.ts` that auto-generate edge IDs:

```ts
// Line 277 — addEdge() single-edge method
const edgeId = edgeDef.id ?? `__edge_${this.edges.size}__`;

// Line 456 — edit() batch method
const edgeId = edgeDef.id ?? `__edge_${this.edges.size}__`;
```

Both use `this.edges.size` (the current edge count) as the counter. This number **shrinks** when edges are removed:

1. Start: 0 edges. Add edge → `__edge_0__`. Size = 1.
2. Add edge → `__edge_1__`. Size = 2.
3. Add edge → `__edge_2__`. Size = 3.
4. Add edge → `__edge_3__`. Size = 4.
5. Add edge → `__edge_4__`. Size = 5.
6. Remove edge `__edge_1__`. Size = 4.
7. Add edge → `__edge_4__`. **COLLISION** — `__edge_4__` already exists.

The counter goes down when edges are removed, so it can generate an ID that's already taken.

The `loader.ts` also generates edge IDs, but uses a local `edgeIndex` counter that increments monotonically within a single `load()` call. The loader isn't affected because it runs once at boot and doesn't do add/remove cycles. **Do not change the loader.**

## The fix

Add a **monotonically increasing counter** to the engine that never decrements. Use it instead of `this.edges.size`.

### What to change in `engine/src/engine.ts`

**1. Add a private field:**

```ts
// Around line 62, with the other private fields:
private edgeIdCounter: number = 0;
```

**2. Create a private method for generating edge IDs:**

```ts
/**
 * Generate a unique edge ID.
 * Uses a monotonically increasing counter that never decrements,
 * even when edges are removed.
 */
private generateEdgeId(): string {
  return `__edge_${this.edgeIdCounter++}__`;
}
```

**3. Replace both occurrences in `engine.ts`:**

Line 277 in `addEdge()`:
```ts
// Before:
const edgeId = edgeDef.id ?? `__edge_${this.edges.size}__`;

// After:
const edgeId = edgeDef.id ?? this.generateEdgeId();
```

Line 456 in `edit()` batch apply:
```ts
// Before:
const edgeId = edgeDef.id ?? `__edge_${this.edges.size}__`;

// After:
const edgeId = edgeDef.id ?? this.generateEdgeId();
```

**4. Reset the counter when the engine loads a fresh blueprint:**

Find where `loader.load()` or `loader.loadWithModules()` is called. After a successful load, the counter should reset to 0 (since the loader creates its own IDs independently using its local `edgeIndex`). The live-edit counter starts fresh for any new edges added after boot.

Check if `load()` clears the edge system. If it does (it should — `loader.ts` calls `this.edgeSystem.clear()`), the counter should be reset there too. Look at the `load()` method in `engine.ts`:

```ts
// Find the load method and add after the loader runs:
this.edgeIdCounter = 0;
```

Actually, the cleanest approach: reset the counter inside the `load()` method after the loader succeeds. Find where `load()` or `loadWithModules()` is called in `engine.ts` and reset the counter there.

### What NOT to change

- **Do NOT change `loader.ts`.** The loader uses its own local `edgeIndex` counter that's scoped to a single load operation. It works correctly. It increments monotonically within a load call. Leave it alone.
- **Do NOT change `edge.ts`.** The EdgeSystem doesn't know about ID generation — it just stores whatever ID it's given.
- **Do NOT change the edge ID format.** Keep `__edge_N__`. The format is fine; only the counter logic needs fixing.
- **Do NOT change the `removeEdge` or `delete` methods.** They don't need to know about the counter.

## Tests to write

Add these to `engine/tests/editor.test.ts`:

### 1. Counter never collides after removals

```ts
it('auto-generated edge IDs never collide after add/remove cycles', () => {
  const engine = makeEngine();
  engine.addNode({ id: 'a', type: 'source', properties: {} });
  engine.addNode({ id: 'b', type: 'function', properties: {} });
  engine.addNode({ id: 'c', type: 'function', properties: {} });
  engine.addNode({ id: 'd', type: 'function', properties: {} });

  // Add 5 edges
  engine.addEdge({ from: 'a', to: 'b' });  // __edge_0__
  engine.addEdge({ from: 'a', to: 'c' });  // __edge_1__
  engine.addEdge({ from: 'b', to: 'c' });  // __edge_2__
  engine.addEdge({ from: 'c', to: 'd' });  // __edge_3__
  engine.addEdge({ from: 'b', to: 'd' });  // __edge_4__

  const outgoingA = engine.getOutgoing('a');
  expect(outgoingA.length).toBe(2);

  // Remove 3 edges
  engine.removeEdge(outgoingA[0].id);  // remove __edge_0__
  engine.removeEdge(outgoingA[1].id);  // remove __edge_1__
  const outgoingC = engine.getOutgoing('c');
  engine.removeEdge(outgoingC[0].id);  // remove __edge_3__

  // Now size = 2, but counter should be at 5
  // Add more edges — these must NOT collide with __edge_2__ or __edge_4__
  const e5 = engine.addEdge({ from: 'a', to: 'b' });
  expect(e5.applied).toBe(true);  // should be __edge_5__, not __edge_2__

  const e6 = engine.addEdge({ from: 'a', to: 'c' });
  expect(e6.applied).toBe(true);  // should be __edge_6__, not __edge_3__

  const e7 = engine.addEdge({ from: 'a', to: 'd' });
  expect(e7.applied).toBe(true);  // should be __edge_7__, not __edge_4__

  // Verify all 4 edges exist (1 remaining original + 3 new)
  const final = engine.getOutgoing('a');
  expect(final.length).toBe(3);
});
```

### 2. Counter works in batch edit too

```ts
it('batch edit auto-generated edge IDs never collide after removals', () => {
  const engine = makeEngine();
  engine.addNode({ id: 'a', type: 'source', properties: {} });
  engine.addNode({ id: 'b', type: 'function', properties: {} });
  engine.addNode({ id: 'c', type: 'function', properties: {} });

  // Add and remove edges individually
  const e1 = engine.addEdge({ from: 'a', to: 'b' });
  const e2 = engine.addEdge({ from: 'a', to: 'c' });
  engine.removeEdge(e1.changes?.added?.[0] ?? 'unknown');

  // Now add via batch — should not collide with remaining edge
  const result = engine.edit({
    add: [
      { from: 'a', to: 'b' },  // auto-generated ID
    ],
    remove: [],
  });

  expect(result.applied).toBe(true);
  expect(engine.getOutgoing('a').length).toBe(2);
});
```

### 3. Counter resets on fresh load

```ts
it('edge counter resets when a new blueprint is loaded', () => {
  // This test requires a full engine + loader setup
  // If the test infrastructure supports it:
  // 1. Create engine, add nodes and edges via live editing
  // 2. Load a fresh blueprint
  // 3. Add a new edge — should get __edge_0__ (counter reset)
  // If the test infrastructure doesn't support this, skip this test
  // and verify manually.
});
```

### 4. Counter with heavy churn

```ts
it('survives 100 add/remove cycles without collision', () => {
  const engine = makeEngine();
  engine.addNode({ id: 'a', type: 'source', properties: {} });
  engine.addNode({ id: 'b', type: 'function', properties: {} });

  for (let i = 0; i < 100; i++) {
    const result = engine.addEdge({ from: 'a', to: 'b' });
    expect(result.applied).toBe(true);

    const outgoing = engine.getOutgoing('a');
    const edge = outgoing[outgoing.length - 1];
    engine.removeEdge(edge.id);
  }

  // After 100 cycles, the edge map should have 0 edges
  // but the counter should be at 100
  expect(engine.getOutgoing('a').length).toBe(0);

  // Add one more — should get __edge_100__ (not __edge_0__)
  const final = engine.addEdge({ from: 'a', to: 'b' });
  expect(final.applied).toBe(true);
});
```

## Run after fixing

```bash
cd /Users/YBRJ/Desktop/RZ/Vict/engine && npm test
cd /Users/YBRJ/Desktop/RZ/Vict/lang-app && npm test
cd /Users/YBRJ/Desktop/RZ/Vict/runtime && npm test
cd /Users/YBRJ/Desktop/RZ/Vict/agent && npm test
```

All tests must pass. No regressions.

## Verify manually

1. Start a test server with any app
2. Add 5 pieces and 4 wires via the operator
3. Remove 2 wires
4. Add 2 new wires — must NOT get "Edge already exists" errors
5. Remove all wires
6. Add 4 new wires — must all succeed
7. Execute a flow through the new wires — must work

## Also fix: minor documentation gaps

While in the codebase, fix these two minor items:

### 1. Join outputFormat in `lang-app/grammar.yaml`

Find the join type's `outputFormat` and update it to include the actual fields:

```yaml
# Before:
outputFormat: "Emits { results: [collectedResults], count: N, errors: [] } when all inputs arrive"

# After:
outputFormat: "Emits { results: [collectedResults], count: N, errors: [], successCount: N, errorCount: N } when all inputs arrive"
```

### 2. Condition → on mapping note

Add a note in the guide section of `lang-app/grammar.yaml`:

```yaml
- title: Edge property mapping
  content: |
    The operator's WireDef uses `condition` for branch filtering.
    This maps to the edge property `on` in the engine.
    Both refer to the same thing: the condition value that activates a wire.
```

## What NOT to do

- Do NOT change `loader.ts` — its local `edgeIndex` counter works correctly
- Do NOT change the edge ID format — keep `__edge_N__`
- Do NOT make the counter public — it's an internal implementation detail
- Do NOT add collision detection or retry logic — prevent collisions at the source with a monotonic counter
- Do NOT reset the counter on edge removal — only reset on fresh blueprint load
