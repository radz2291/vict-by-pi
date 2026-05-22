# Phase 7 — Live Editing

## Files to REWRITE (not edit)

This phase rewrites the engine facade. The current `engine.ts` is a thin wrapper around 6 subsystems with a single grammar slot. Do not patch it — write it fresh with the 3-plug architecture built in from day one.

- **`engine/src/engine.ts`** — rewrite from scratch. Three plugs (setValidator, setProcessor, setEditor) instead of single GrammarSlot. Live editing API (addNode, removeNode, addEdge, removeEdge, edit batch). Piece isolation test() method. Keep all existing query methods.

Also rewrite:
- **`engine/src/grammar-slot.ts`** → split into three plug slots (ValidatorPlug, ProcessorPlug, EditorPlug). Or replace with a simple plugs registry. The current single-slot design doesn't fit the 3-plug architecture.
- **`engine/src/types.ts`** — rewrite the GrammarDefinition section. Replace the single fat interface with separate Validator, Processor, Editor interfaces. Add DeliveryMode, TestResult, EditResult, EditBatch types.

## Before you start

1. READ the live editing specs:
   `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/01-PROPOSAL.md` (section "Live editing")
   `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/03-ARCHITECTURE.md` (section "The Live Editing Flow")
   `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-A/01-ENGINE.md` (section "Live Editing")

2. READ the current engine facade:
   `/Users/YBRJ/Desktop/RZ/Vict/engine/src/engine.ts`

3. READ the current loader (for comparison with incremental editing):
   `/Users/YBRJ/Desktop/RZ/Vict/engine/src/loader.ts`

4. Run existing tests:
   ```bash
   cd /Users/YBRJ/Desktop/RZ/Vict/engine && npm test
   cd /Users/YBRJ/Desktop/RZ/Vict/app-flow && npm test
   ```
   All must pass.

## What to build

### Part A: The Editor plug

Add to `/Users/YBRJ/Desktop/RZ/Vict/engine/src/types.ts`:

```ts
interface Editor {
  validateNodeAddition(node: ProposedNode): ValidationResult;
  validateEdgeAddition(edge: ProposedEdge, nodes: EngineNode[]): ValidationResult;
  validateNodeRemoval(id: string, affectedEdges: EngineEdge[]): ValidationResult;
}

interface ProposedNode {
  id: string;
  type: string;
  properties: Record<string, any>;
}

interface ProposedEdge {
  id?: string;
  from: string;
  to: string;
  properties: Record<string, any>;
  scope: string | null;
}

interface EditResult {
  applied: boolean;
  errors: ValidationError[];
}

interface EditBatch {
  add: (NodeDefinition | EdgeDefinition)[];
  remove: { type: 'node' | 'edge'; id: string }[];
}

interface EditBatchResult {
  applied: boolean;
  changes: { added: string[]; removed: string[] };
  errors: ValidationError[];
  state: {
    storesPreserved: boolean;
    gatesPreserved: boolean;
    joinsPreserved: boolean;
  };
}
```

### Part B: Editor implementation

Create `/Users/YBRJ/Desktop/RZ/Vict/engine/src/editor.ts`

The Editor validates proposed changes. It does NOT execute them.

For each operation:
- `validateNodeAddition`: check no duplicate ID exists, type is non-empty
- `validateEdgeAddition`: check from/to nodes exist, check no cycle created, delegate to grammar for type validation
- `validateNodeRemoval`: check no wires connected to it (wires must be removed first)

Cycle detection: when adding an edge from A to B, walk from B's outgoing edges. If you reach A, it's a cycle.

### Part C: Live editing methods on GraphEngine

Add to `/Users/YBRJ/Desktop/RZ/Vict/engine/src/engine.ts`:

```ts
class GraphEngine {
  // Existing load method stays
  load(blueprint: BlueprintDefinition): LoadResult;

  // NEW: incremental editing
  addNode(node: NodeDefinition): EditResult;
  removeNode(id: string): EditResult;
  addEdge(edge: EdgeDefinition): EditResult;
  removeEdge(id: string): EditResult;
  edit(batch: EditBatch): EditBatchResult;

  // NEW: piece isolation testing
  test(nodeId: string, payload: any): TestResult;

  // NEW: set the editor plug
  setEditor(editor: Editor): void;
}
```

Each operation:
1. Validate via Editor plug + engine internal checks
2. If valid → apply mutation to node/edge systems
3. Return result

**Batch editing is atomic:** validate ENTIRE batch first. If anything fails, nothing applies. Only after ALL items pass → apply all mutations.

### Part D: State preservation

These MUST survive any edit:
- Store contents (language module data, never cleared by engine edits)
- Gate pending signals (adding pieces elsewhere doesn't affect active gates)
- Join partial collections (accumulated signals survive)
- Event log (append-only)

These MUST be refused:
- Remove a node that's mid-processing → error "wait for delivery to finish"
- Remove a node with connected wires → error "remove wires first"
- Add an edge that creates a cycle → error "forward-only signal flow required"

### Part E: Piece isolation testing

Add `test()` method to GraphEngine:

```ts
test(nodeId: string, payload: any): TestResult
```

Runs one processor. No graph traversal. No state mutation. No events emitted. Pure evaluation.

```ts
interface TestResult {
  pieceId: string;
  output: any;
  targets: Target[];
  contract: { valid: boolean; errors?: string[] };
  sideEffects: false;  // always false
  duration: number;    // milliseconds
}
```

Implementation: call the processor directly with a frozen context (no store writes, no event emission). Wrap in a try/catch to capture errors.

### Part F: Wire into GrammarSlot or new plug

Add `setEditor()` to GraphEngine. The runtime fills this plug during boot with a combined editor that routes to grammar validation.

## Write tests FIRST

Engine tests (`/Users/YBRJ/Desktop/RZ/Vict/engine/tests/editor.test.ts`):
- addNode: valid node → applied
- addNode: duplicate ID → rejected
- addNode: missing type → rejected
- removeNode: isolated node → applied
- removeNode: has connected wires → rejected
- addEdge: valid types, both nodes exist → applied
- addEdge: from node doesn't exist → rejected
- addEdge: creates cycle → rejected
- removeEdge: existing edge → removed
- removeEdge: removing the edge orphans a piece → warning but allowed
- edit batch: all valid → all applied atomically
- edit batch: one invalid → NONE applied (atomic)
- edit batch: add node + add wire to it → both succeed (batch sees the new node)
- test: runs processor, returns output, no state changed
- test: contract validation on output
- test: missing piece → error

## How to verify

```bash
cd /Users/YBRJ/Desktop/RZ/Vict/engine && npm test
cd /Users/YBRJ/Desktop/RZ/Vict/app-flow && npm test
```

All existing tests must pass. The load() path is unchanged — live editing is a separate API.

Write results in `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/phase7-results.md`
