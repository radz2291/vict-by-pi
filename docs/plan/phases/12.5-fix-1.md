# Phase 12.5 Fix — `vict trace` Returns Empty Arrays for Non-Existent Pieces

## The bug

`vict trace nonexistent-piece` returns `{ pieceId: "nonexistent-piece", nodes: [], edges: [] }` with no error indication. The agent can't tell if the piece doesn't exist or if the piece simply has no connections.

Compare with `vict execute nonexistent-piece` which returns `{ success: false, errors: ["Node not found: nonexistent-piece"] }` — clear and specific.

## Root cause

In `runtime/src/app-instance.ts`, the `buildTrace()` function silently skips missing pieces:

```ts
function buildTrace(app: AppInstance, pieceId: string) {
  const nodes: any[] = [];
  const edges: any[] = [];
  const visited = new Set<string>();

  function walk(id: string) {
    if (visited.has(id)) return;
    visited.add(id);

    const node = app.engine.getNode(id);
    if (!node) return;  // ← silently returns, no error
    // ...
  }

  walk(pieceId);

  return { pieceId, nodes, edges };  // ← empty arrays, no error field
}
```

When `pieceId` doesn't exist, `walk()` hits `if (!node) return` immediately and `buildTrace` returns empty arrays.

Note: the agent package has its own `trace.ts` that correctly returns `error: "Piece not found: ..."` when called directly on the engine. But the HTTP endpoint uses `buildTrace()` instead, which bypasses that error handling.

## The fix

In `runtime/src/app-instance.ts`, `buildTrace()` function, check if the starting piece exists before walking:

**Before:**
```ts
function buildTrace(app: AppInstance, pieceId: string) {
  const nodes: any[] = [];
  const edges: any[] = [];
  const visited = new Set<string>();

  function walk(id: string) {
    if (visited.has(id)) return;
    visited.add(id);

    const node = app.engine.getNode(id);
    if (!node) return;
    // ...
  }

  walk(pieceId);

  return { pieceId, nodes, edges };
}
```

**After:**
```ts
function buildTrace(app: AppInstance, pieceId: string) {
  // Check if the starting piece exists
  const startNode = app.engine.getNode(pieceId);
  if (!startNode) {
    return {
      pieceId,
      nodes: [],
      edges: [],
      error: `Piece not found: ${pieceId}`,
    };
  }

  const nodes: any[] = [];
  const edges: any[] = [];
  const visited = new Set<string>();

  function walk(id: string) {
    if (visited.has(id)) return;
    visited.add(id);

    const node = app.engine.getNode(id);
    if (!node) return;

    nodes.push({
      id: node.id,
      type: node.type,
      properties: node.properties,
      contracts: {
        input: node.properties?.input,
        output: node.properties?.output,
      },
    });

    const outgoing = app.engine.getOutgoing(id);
    for (const edge of outgoing) {
      edges.push({
        id: edge.id,
        from: edge.from,
        to: edge.to,
        carries: edge.properties?.carries,
        error: edge.properties?.error ?? false,
      });
      walk(edge.to);
    }
  }

  walk(pieceId);

  return { pieceId, nodes, edges };
}
```

The fix is three lines added at the top of `buildTrace`: check if the piece exists, return early with an `error` field if not.

## What to check before fixing

1. Read `runtime/src/app-instance.ts` — find the `buildTrace` function
2. Read `agent/src/trace.ts` — note it already returns `error` for missing pieces (but this code path isn't used by the HTTP endpoint)
3. Read `agent/src/types.ts` — check `OperatorTraceResult` type, see if it has an `error` field

## Also update the operator types

In `agent/src/types.ts`, `OperatorTraceResult` should include an optional `error` field:

```ts
interface OperatorTraceResult {
  pieceId: string;
  nodes: Array<{ id: string; type: string; properties: Record<string, any>; contracts?: { input?: string; output?: string } }>;
  edges: Array<{ id: string; from: string; to: string; carries?: string; error?: boolean }>;
  error?: string;  // ← ADD THIS
}
```

## Also check: operator's removeWire uses trace

The operator's `removeWire()` method calls `trace()` internally to look up edge IDs. After this fix, a trace for a non-existent piece will return an `error` field. Check that `removeWire` handles this correctly — it already has a check for `_operatorError`, so verify the new `error` field doesn't break anything.

Read `agent/src/operator.ts` around lines 117-135 where `trace` is called in `removeWire`, and lines 295-305 in `resolveEdgeIds`. Both already handle trace errors by checking for an error indicator. Make sure the new `error` field is compatible with these checks.

## Tests to write

### Trace returns error for non-existent piece

```ts
it('trace returns error for non-existent piece', async () => {
  const result = await op.trace('nonexistent-piece');
  expect(result.nodes).toEqual([]);
  expect(result.edges).toEqual([]);
  expect(result.error).toContain('Piece not found');
});

it('trace returns nodes and edges for existing piece', async () => {
  // Add pieces and wire first
  await op.addPiece({ id: 'a', type: 'source', does: 'Test' });
  await op.addPiece({ id: 'b', type: 'function', does: 'Test' });
  await op.addWire({ from: 'a', to: 'b', carries: 'data' });

  const result = await op.trace('a');
  expect(result.nodes.length).toBeGreaterThan(0);
  expect(result.edges.length).toBeGreaterThan(0);
  expect(result.error).toBeUndefined();
});
```

### CLI trace for non-existent piece shows error

```ts
it('vict trace nonexistent shows error', () => {
  const output = cli('trace nonexistent-piece');
  const parsed = JSON.parse(output);
  expect(parsed.error).toContain('Piece not found');
});
```

## Run after fixing

```bash
cd /Users/YBRJ/Desktop/RZ/Vict/runtime && npm test
cd /Users/YBRJ/Desktop/RZ/Vict/agent && npm test
```

All tests must pass. No regressions.

## What NOT to do

- Do NOT throw an error from `buildTrace` — return a structured response with an `error` field, matching the pattern used by other endpoints
- Do NOT change the internal `walk()` function's `if (!node) return` behavior — that's correct for intermediate nodes during graph traversal. Only the starting piece should produce an error.
- Do NOT change `agent/src/trace.ts` — it already handles missing pieces correctly. The fix is only in the HTTP endpoint's `buildTrace`.
