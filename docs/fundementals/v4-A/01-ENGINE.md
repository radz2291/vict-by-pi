# @vict/engine — Storage, Delivery, Shape Checking, Live Editing

## What It Is

The graph storage and traversal machine. Stores nodes and edges. Delivers signal from piece to piece. Checks data shapes mechanically. Accepts incremental edits without dying.

The engine has zero dependencies. It is the leaf of the dependency tree. It never interprets piece types or property values. All meaning comes from the language module plugged into it.

---

## The Three Plugs

The engine provides three connection points where language modules inject behavior:

### Plug 1: Validator (asked during loading)

```ts
interface Validator {
  validateEdge(edge: EngineEdge, nodes: EngineNode[]): ValidationResult;
  validateGraph(nodes: EngineNode[], edges: EngineEdge[]): ValidationResult;
}
```

The language module fills this. The engine calls it during blueprint loading and during live edits that add wires.

### Plug 2: Processor (asked during execution)

```ts
interface Processor {
  processNode(node: EngineNode, payload: any): Promise<ProcessResult>;
  processError(node: EngineNode, error: any): Promise<ErrorResult>;
}
```

The language module fills this. The engine calls it during the delivery loop.

### Plug 3: Editor (asked during live edits)

```ts
interface Editor {
  validateNodeAddition(node: ProposedNode): ValidationResult;
  validateEdgeAddition(edge: ProposedEdge, nodes: EngineNode[]): ValidationResult;
  validateNodeRemoval(id: string, affectedEdges: EngineEdge[]): ValidationResult;
  validateEdgeRemoval(id: string): ValidationResult;
}
```

The language module fills this. The engine calls it when the runtime sends live edits. Validates only the affected region — not the whole graph.

---

## Storage

### NodeSystem

```ts
class NodeSystem {
  create(id: string, type: string, properties: Record<string, any>): EngineNode
  read(id: string): EngineNode | undefined
  update(id: string, properties: Record<string, any>): void
  delete(id: string): void
  list(filter?: { type?: string }): EngineNode[]
  clear(): void
}
```

Nodes store: `id`, `type` (opaque to engine), `properties` (opaque to engine), `children` (composition), `parent`.

### EdgeSystem

```ts
class EdgeSystem {
  create(id: string, from: string, to: string, properties: Record<string, any>, scope: string | null): EngineEdge
  read(id: string): EngineEdge | undefined
  delete(id: string): void
  getOutgoing(nodeId: string): EngineEdge[]
  getIncoming(nodeId: string): EngineEdge[]
  list(filter?: { from?: string; to?: string; scope?: string | null }): EngineEdge[]
  clear(): void
}
```

Edges store: `id`, `from`, `to`, `properties` (opaque to engine), `scope` (flow name).

### CompositionSystem

```ts
class CompositionSystem {
  addChild(parentId: string, childId: string): void
  getChildren(nodeId: string): EngineNode[]
  getParent(nodeId: string): EngineNode | null
  flatten(nodeId: string): EngineNode[]
}
```

Nodes can contain other nodes. Cycle-safe. Used for subgraph composition (transform pieces containing inner transforms).

---

## The Delivery Loop

Data arrives at a node. Engine asks the processor what to do. Delivers result to targets. Repeats.

### ProcessResult

```ts
interface ProcessResult {
  result: any;
  targets: Target[];
  deliveryMode?: 'sequential' | 'parallel' | 'suspended' | 'collected';
  // deliveryMode extensions (used by fan, gate, join):
  gateId?: string;        // for suspended mode
  timeout?: number;       // for suspended mode (seconds)
  expectCount?: number;   // for collected mode
}

interface Target {
  edgeId: string;
  payload: any;
}
```

Default `deliveryMode` is `'sequential'`. Language modules that use fan, gate, or join set the mode explicitly.

### The four delivery modes

| Mode | Behavior | Used by | On failure |
|---|---|---|---|
| **Sequential** | Deliver to targets one at a time. | All standard pieces | Error flows to error-output wire. No error wire = flow stops. `processError()` decides action. |
| **Parallel** | Fire all targets simultaneously. Await all. | Fan | One item fails → that item's error propagates independently. Other items continue. Join receives results + errors. |
| **Suspended** | Pause execution. Hold state. Resume on external signal or timeout. | Gate | Timeout fires the timeout branch with `{ __timedOut: true }`. Explicit timeout wire in the flow. |
| **Collected** | Accumulate K signals. Emit when complete. | Join | Partial collection (some items errored) → join emits `{ results: [...], errors: [...] }`. Both present in output. |

### The loop (simplified)

```ts
async processNode(node: EngineNode, payload: any): Promise<void> {
  try {
    const result = await this.processor.processNode(node, payload);

    this.emit({ type: 'node-processed', nodeId: node.id, payload: result.result });

    if (result.deliveryMode === 'suspended') {
      this.registerSuspension(result.gateId, node, result.timeout);
      return; // execution pauses here
    }

    if (result.deliveryMode === 'collected') {
      this.registerCollection(node.id, result.expectCount, result.targets);
      return; // waits for more signals
    }

    // Sequential or parallel delivery to targets
    for (const target of result.targets) {
      const edge = this.edges.read(target.edgeId);
      if (!edge) continue;
      const destNode = this.nodes.read(edge.to);
      if (!destNode) continue;
      await this.processNode(destNode, target.payload);
    }

    if (result.targets.length === 0) {
      this.emit({ type: 'flow-done', nodeId: node.id, payload: result.result });
    }

  } catch (error) {
    const errorResult = await this.processor.processError(node, error);
    this.emit({ type: 'node-error', nodeId: node.id, error: String(error) });

    // If there's an error wire, send error-signal there
    const errorWires = this.edges.getOutgoing(node.id)
      .filter(e => e.properties?.error === true);

    if (errorWires.length > 0) {
      for (const wire of errorWires) {
        const destNode = this.nodes.read(wire.to);
        if (destNode) {
          await this.processNode(destNode, {
            pieceId: node.id,
            error: String(error),
            payload,
            timestamp: new Date().toISOString()
          });
        }
      }
    }
    // No error wire → flow stops. Error already emitted.
  }
}
```

---

## ShapeChecker

A pure utility. Answers one question: **does shape A satisfy shape B?**

The engine provides the ruler. Language modules and the runtime call it when they need to validate contracts.

```ts
class ShapeChecker {
  /**
   * Does `source` have everything `target` requires?
   * Returns valid + specific errors for each mismatch.
   */
  isCompatible(source: ContractShape, target: ContractShape): ShapeValidationResult

  /**
   * Does a concrete value satisfy a contract shape?
   * Used for handler output enforcement.
   */
  validate(value: any, contract: ContractShape): ShapeValidationResult
}

interface ContractShape {
  fields: FieldShape[];
}

interface FieldShape {
  name: string;
  type: 'string' | 'number' | 'boolean' | 'array' | 'object' | 'ref';
  required: boolean;
  of?: string;         // for array and ref types
  values?: string[];   // enum constraint
}

interface ShapeValidationResult {
  valid: boolean;
  errors: ShapeError[];
}
```

### Compatibility rules

| Source | Target | Compatible? | Why |
|---|---|---|---|
| Has all required fields of target | Expects those fields | ✓ | Consumer gets what it needs |
| Has extra fields beyond target | Only expects specific fields | ✓ | Consumer ignores extras |
| Missing a required field | Expects that field | ✗ | Consumer can't function |
| Field type differs | Expects different type | ✗ | Type mismatch |

### What calls ShapeChecker

| Caller | When |
|---|---|
| Loader | During `engine.load()` — validates every wire's contract chain |
| Editor | During live edits — validates added wires |
| Language module processor | At runtime — validates handler output against declared contract |
| Runtime `/check` endpoint | When agent validates a proposed change |

---

## Live Editing

The engine accepts incremental modifications on a running graph. State is preserved.

### The four operations

```ts
class GraphEngine {
  // Existing
  load(blueprint: BlueprintDefinition): LoadResult;

  // New: live editing
  addNode(node: NodeDefinition): EditResult;
  removeNode(id: string): EditResult;
  addEdge(edge: EdgeDefinition): EditResult;
  removeEdge(id: string): EditResult;

  // New: batch editing
  edit(batch: EditBatch): EditBatchResult;
}
```

### EditResult

```ts
interface EditResult {
  applied: boolean;
  errors: ValidationError[];
  statePreserved: {
    stores: boolean;
    activeGates: boolean;
    pendingJoins: boolean;
  };
}
```

### EditBatch

```ts
interface EditBatch {
  add: (NodeDefinition | EdgeDefinition)[];
  remove: { type: 'node' | 'edge'; id: string }[];
}
```

Batch edits are atomic: everything validates first, then everything applies. If any item fails, nothing changes.

### What the engine does on each edit

```
addNode:
  1. Call editor.validateNodeAddition()
  2. Check no existing node with same ID
  3. If valid → create node
  4. Return result

addEdge:
  1. Call editor.validateEdgeAddition()
  2. Check from/to nodes exist
  3. Check no cycle created
  4. If valid → create edge
  5. Return result

removeNode:
  1. Call editor.validateNodeRemoval()
  2. Refuse if connected wires exist (remove wires first)
  3. Refuse if node is mid-processing
  4. If valid → delete node
  5. Return result

removeEdge:
  1. Call editor.validateEdgeRemoval()
  2. Check if removal orphans a piece (warning, not error)
  3. If valid → delete edge
  4. Return result
```

### What survives edits

| State | Survives? | Why |
|---|---|---|
| Store contents | ✓ | Stores are independent of wires |
| Gate pending signals | ✓ | Adding pieces elsewhere doesn't affect active gates |
| Join partial collections | ✓ | A join waiting for 3 signals keeps its 2 collected |
| Event log | ✓ | History is append-only |
| Active flow | ✓ | Current flow stays active |

### What refuses

| Attempt | Why refused |
|---|---|
| Remove a node mid-processing | Wait for delivery to finish |
| Remove a node with connected wires | Remove wires first |
| Remove a store node with data | Clear the store first |
| Add an edge that creates a cycle | Cycles break forward-only signal flow |

---

## Events

The engine emits structural events during execution. Language modules emit semantic events.

```ts
type RuntimeEventType =
  | 'node-processed'
  | 'node-error'
  | 'flow-done';

interface RuntimeEvent {
  type: RuntimeEventType;
  nodeId: string;
  payload?: any;
  error?: any;
}

interface LoggedEvent {
  t: number;            // milliseconds since engine construction
  event: RuntimeEvent;
}
```

Event log is bounded (last 500 events). Append-only. Cleared on request.

---

## File Structure

```
engine/
  src/
    node.ts              NodeSystem
    edge.ts              EdgeSystem
    composition.ts       CompositionSystem
    runtime.ts           Delivery loop with 4 delivery modes
    loader.ts            Batch loading + validation
    editor.ts            Live editing + incremental validation
    shape-checker.ts     Contract shape compatibility + validation
    engine.ts            GraphEngine facade
    types.ts             All type definitions
    index.ts             Public API
```

---

## What the Engine Does NOT Do

- Does not know which types are legal
- Does not know what any type means
- Does not know what data shapes are valid (it checks mechanically, doesn't define)
- Does not parse YAML
- Does not manage state (stores)
- Does not call handlers
- Does not know about other language modules
- Does not serve HTTP

It stores, delivers, checks shapes, and accepts edits. That's all.
