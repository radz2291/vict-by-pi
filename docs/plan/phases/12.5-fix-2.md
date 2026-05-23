# Phase 12.5 Fix 2 — CLI Improvements + Write Behavior Warning

Four improvements in one pass. All are small, independent, and non-breaking.

## Fix A: `vict stores` and `vict pieces` convenience commands

### The gap

`vict state` returns everything — grammar, pieces, flows, stores, event log, errors. When an agent just wants to check store contents, it has to parse the full response. Same for listing pieces.

### The fix

Add two new commands to `agent/src/cli.ts`:

**`vict stores`** — prints only `dataStores` from state:
```ts
async function cmdStores(args: string[]): Promise<void> {
  const state = await op.readState();
  print(state.dataStores);
}
```

**`vict pieces`** — prints only `pieces` from state:
```ts
async function cmdPieces(args: string[]): Promise<void> {
  const state = await op.readState();
  print(state.pieces);
}
```

Add both to the command switch in `runCommand()` and to the help text.

## Fix B: `--compact` flag for `vict state` and `vict brief`

### The gap

`vict brief` returns the full grammar definition — types with all properties, all behaviors with all fields, all connection rules, full guide. This can be thousands of lines. For a quick check, agents want just the summary.

`vict state` has the same problem — full grammar plus full state.

### The fix

The `--compact` flag already exists in the CLI's global arg parsing. Make it do something useful for `brief` and `state`:

**`vict brief --compact`** — print a summary:
```ts
// In cmdBrief:
if (format === 'compact') {
  const types = Object.keys(result.types);
  const behaviors = Object.keys(result.behaviors);
  const rules = result.connections.length;
  console.log(`Types: ${types.join(', ')}`);
  console.log(`Behaviors: ${behaviors.join(', ')}`);
  console.log(`Connection rules: ${rules}`);
  console.log(`Guide rules: ${result.guide?.rules?.length ?? 0}`);
  console.log(`Guide procedures: ${Object.keys(result.guide?.procedures ?? {}).join(', ')}`);
  return;
}
```

**`vict state --compact`** — print a summary:
```ts
// In cmdState:
if (format === 'compact') {
  const state = await op.readState();
  console.log(`Pieces: ${state.pieces.length}`);
  for (const p of state.pieces) {
    console.log(`  ${p.id} (${p.type})`);
  }
  console.log(`Stores: ${Object.keys(state.dataStores).length}`);
  for (const [name, data] of Object.entries(state.dataStores)) {
    console.log(`  ${name}: ${(data as any[]).length} entries`);
  }
  console.log(`Events: ${state.eventLog.length}`);
  console.log(`Errors: ${state.errors.length}`);
  return;
}
```

For both: if `--compact` is not set, behavior stays the same (full JSON).

## Fix C: `vict remove-piece --cascade`

### The gap

Removing a piece with connected wires fails with `"Node has N connected wire(s) — remove wires first."` The agent has to trace the piece, find all connected wires, remove each one, then remove the piece. That's 3-5 commands for what should be one operation.

### The fix

Add a `--cascade` flag to `vict remove-piece` that auto-removes all connected wires before removing the piece.

In `agent/src/cli.ts`, update `cmdRemovePiece`:

**Before:**
```ts
async function cmdRemovePiece(args: string[]): Promise<void> {
  const parsed = parseArgs(args);
  const [id] = parsed._positional;
  if (!id) {
    console.error(JSON.stringify({ error: 'Usage: vict remove-piece <id>' }));
    process.exit(1);
  }
  print(await op.removePiece(id));
}
```

**After:**
```ts
async function cmdRemovePiece(args: string[]): Promise<void> {
  const parsed = parseArgs(args);
  const [id] = parsed._positional;
  if (!id) {
    console.error(JSON.stringify({ error: 'Usage: vict remove-piece <id> [--cascade]' }));
    process.exit(1);
  }

  if (parsed.cascade) {
    // Find all connected wires via trace, remove them, then remove the piece
    const traceResult = await op.trace(id);
    if (traceResult.error) {
      print({ applied: false, errors: [{ message: traceResult.error }] });
      return;
    }

    // Collect all edges to remove
    const edgesToRemove: Array<{ from: string; to: string }> = [];
    for (const edge of traceResult.edges) {
      if (edge.from === id || edge.to === id) {
        edgesToRemove.push({ from: edge.from, to: edge.to });
      }
    }

    // Remove all wires, then remove the piece
    const results: any[] = [];
    for (const { from, to } of edgesToRemove) {
      results.push(await op.removeWire(from, to));
    }
    const pieceResult = await op.removePiece(id);
    print({
      ...pieceResult,
      cascade: { wiresRemoved: edgesToRemove.length },
    });
  } else {
    print(await op.removePiece(id));
  }
}
```

Also update the help text to document `--cascade`.

## Fix D: Write behavior + wire duplication warning

### The gap

When a function has `write` behavior targeting store X, AND a wire from that function to store X, data appears twice in the store. This is a silent bug — no error, no warning, just wrong data. Two separate eval agents hit this.

The guide warns about it, but the warning is text that agents may not read. A runtime warning at the moment the wire is added would catch this immediately.

### The fix

This requires two changes:

**1. Add `warnings` to `EditBatchResult` in `engine/src/types.ts`:**

```ts
export interface EditBatchResult {
  applied: boolean;
  changes: { added: string[]; removed: string[] };
  errors: ValidationError[];
  warnings: ValidationError[];    // NEW — non-blocking issues
  state: {
    storesPreserved: boolean;
    gatesPreserved: boolean;
    joinsPreserved: boolean;
  };
}
```

**2. Initialize `warnings: []` everywhere `EditBatchResult` is constructed.**

Search for all places that return an `EditBatchResult` and add `warnings: []`. These are in `engine/src/engine.ts` — the `edit()` method has multiple return points. Add `warnings: []` to each one.

**3. Add the check in the grammar's edge validation.**

In `lang-app/src/module.ts`, the class implements the `Editor` interface with `validateEdge`. But `ValidationResult` is `{ valid, errors }` — no warnings. And the engine treats validation failure as a hard block.

The better place to add this check: **in the engine's `edit()` method**, after edge validation passes and before the batch is applied. This is a post-validation check that produces a warning, not an error.

In `engine/src/engine.ts`, in the `edit()` method's validation phase (after all validation passes, before the "Phase 2: Apply" section), add:

```ts
// Post-validation checks — produce warnings, not errors
const warnings: ValidationError[] = [];

for (const item of batch.add) {
  if (!('type' in item && item.type)) {
    // This is an edge addition
    const edgeDef = item as EdgeDefinition;
    const fromNode = this.nodes.read(edgeDef.from);
    const toNode = this.nodes.read(edgeDef.to);

    if (fromNode && toNode) {
      // Check: function with write behavior wired to the same store it writes to
      if (fromNode.type === 'function' && toNode.type === 'store') {
        const behavior = fromNode.properties?.behavior;
        const storeTarget = fromNode.properties?.store;
        if (behavior === 'write' && storeTarget === toNode.id) {
          warnings.push({
            message: `Function "${fromNode.id}" has write behavior targeting store "${toNode.id}". Adding this wire will cause duplicate entries — write behavior already stores data automatically.`,
            nodeId: fromNode.id,
            edgeId: edgeDef.id,
          });
        }
      }
    }
  }
}
```

Then include `warnings` in the return:

```ts
return {
  applied: true,
  changes: { added, removed },
  errors: allErrors,
  warnings,    // NEW
  state: { storesPreserved, gatesPreserved, joinsPreserved },
};
```

And for the error return path:

```ts
return {
  applied: false,
  changes: { added: [], removed: [] },
  errors: allErrors,
  warnings: [],    // NEW
  state: { storesPreserved: true, gatesPreserved: true, joinsPreserved: true },
};
```

**4. Propagate warnings through the operator and CLI.**

In `agent/src/types.ts`, update `OperatorEditResult`:
```ts
export interface OperatorEditResult {
  applied: boolean;
  changes: { added: string[]; removed: string[] };
  errors: OperatorError[];
  warnings: OperatorError[];    // NEW
  state: { storesPreserved: boolean; gatesPreserved: boolean; joinsPreserved: boolean };
}
```

In `agent/src/operator.ts`, map warnings in `edit()`:
```ts
const warnings: OperatorError[] = (raw.warnings ?? []).map((w: any) => ({
  message: w.message,
  piece: w.nodeId,
  wire: w.edgeId,
}));

return {
  applied: raw.applied ?? false,
  changes: raw.changes ?? { added: [], removed: [] },
  errors,
  warnings,    // NEW
  state: raw.state ?? { storesPreserved: false, gatesPreserved: false, joinsPreserved: false },
};
```

The CLI already prints the full JSON response — warnings will appear automatically.

## What to check before fixing

1. Read `agent/src/cli.ts` — understand the command structure, `runCommand` switch, help text
2. Read `engine/src/types.ts` — find `EditBatchResult` interface
3. Read `engine/src/engine.ts` — find the `edit()` method, identify all return points
4. Read `agent/src/types.ts` — find `OperatorEditResult`
5. Read `agent/src/operator.ts` — find where `edit()` maps engine results to operator results

## Tests to write

### CLI convenience commands

```ts
it('vict stores returns only store data', () => {
  const output = JSON.parse(cli('stores'));
  // Should be an object with store names as keys
  expect(typeof output).toBe('object');
  // Should NOT contain grammar, pieces, eventLog
  expect(output.grammar).toBeUndefined();
  expect(output.pieces).toBeUndefined();
});

it('vict pieces returns only piece list', () => {
  const output = JSON.parse(cli('pieces'));
  expect(Array.isArray(output)).toBe(true);
});

it('vict brief --compact shows summary', () => {
  const output = cli('brief --format compact');
  expect(output).toContain('Types:');
  expect(output).toContain('Behaviors:');
  // Should NOT be JSON
  expect(() => JSON.parse(output)).toThrow();
});

it('vict state --compact shows summary', () => {
  const output = cli('state --format compact');
  expect(output).toContain('Pieces:');
  expect(output).toContain('Stores:');
});
```

### Cascade removal

```ts
it('vict remove-piece --cascade removes connected wires first', () => {
  // Setup: add pieces + wires
  cli('add-piece a source --does "A"');
  cli('add-piece b function --does "B"');
  cli('add-piece c sink --does "C"');
  cli('add-wire a b --carries data');
  cli('add-wire b c --carries data');

  // Cascade remove b — should remove both wires, then the piece
  const result = JSON.parse(cli('remove-piece b --cascade'));
  expect(result.applied).toBe(true);
  expect(result.cascade.wiresRemoved).toBe(2);

  // Verify: a and c still exist, b is gone, no wires remain
  const state = JSON.parse(cli('pieces'));
  const ids = state.map((p: any) => p.id);
  expect(ids).toContain('a');
  expect(ids).toContain('c');
  expect(ids).not.toContain('b');
});

it('vict remove-piece without --cascade still fails on connected wires', () => {
  // Same setup
  cli('add-piece d source --does "D"');
  cli('add-piece e function --does "E"');
  cli('add-wire d e --carries data');

  // Remove without cascade — should fail
  const result = JSON.parse(cli('remove-piece e'));
  expect(result.applied).toBe(false);
});
```

### Write behavior warning

```ts
it('warns when adding wire from write-behavior function to its target store', async () => {
  // Add a function with write behavior targeting error-store
  await op.addPiece({
    id: 'log-error',
    type: 'function',
    does: 'Log errors',
    behavior: { type: 'write', fields: { store: 'error-store', intent: 'append' } },
  });
  await op.addPiece({ id: 'error-store', type: 'store', does: 'Errors' });

  // Add a wire from log-error to error-store — should warn
  const result = await op.addWire({
    from: 'log-error',
    to: 'error-store',
    carries: 'data',
  });

  expect(result.applied).toBe(true);  // Not blocked — just warned
  expect(result.warnings.length).toBe(1);
  expect(result.warnings[0].message).toContain('write behavior');
  expect(result.warnings[0].message).toContain('duplicate');
});

it('does NOT warn when wire goes to a different store', async () => {
  await op.addPiece({
    id: 'log-error-2',
    type: 'function',
    does: 'Log errors',
    behavior: { type: 'write', fields: { store: 'error-store-2', intent: 'append' } },
  });
  await op.addPiece({ id: 'other-store', type: 'store', does: 'Other data' });

  const result = await op.addWire({
    from: 'log-error-2',
    to: 'other-store',
    carries: 'data',
  });

  expect(result.applied).toBe(true);
  expect(result.warnings.length).toBe(0);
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

## What NOT to do

- Do NOT make warnings block the edit — they're informational. The edit still applies. The agent decides whether to act on the warning.
- Do NOT add warnings for every possible edge case — only add the write-behavior duplication warning. Other warnings can be added later following the same pattern.
- Do NOT change the engine's validation logic — validation returns errors (hard blocks). Warnings are a separate post-validation pass.
- Do NOT couple the CLI's convenience commands to the engine — they just call existing operator methods and filter the output.
- Do NOT make `--cascade` the default for `remove-piece` — explicit opt-in is safer. An agent might not want wires removed automatically.
- Do NOT change the `ValidationResult` interface — warnings use a separate mechanism, not the existing validation chain.
