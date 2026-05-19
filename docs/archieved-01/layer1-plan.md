# Layer 1 Build Plan
## Building the Dumb Engine From Scratch

---

## CONTEXT

Layer 1 spec: `/Dev-Concept/05/layer1-spec.md`
Layer 1 concept: `/Dev-Concept/05/layer1-concept.md`
Reference code (existing mixed engine): `/05-ara-v6/src/lib/engine/`

This plan builds Layer 1 as its own project. Clean. No opinions. No grammar knowledge. Six systems, nothing more.

The reference code has all the answers for what Layer 2 will need to do later. But right now we only build the studio. Not the movie.

---

## REPO STRUCTURE

```
engine/
  src/
    node.ts              ← Node System
    edge.ts              ← Edge System
    composition.ts       ← Composition System
    grammar-slot.ts      ← Grammar Slot
    loader.ts            ← Loading System
    runtime.ts           ← Runtime
    types.ts             ← Shared types for the six systems
  tests/
    node.test.ts
    edge.test.ts
    composition.test.ts
    grammar-slot.test.ts
    loader.test.ts
    runtime.test.ts
    integration.test.ts  ← Full flow: load → validate → run
  package.json
  tsconfig.json
```

Zero dependencies. Zero framework. Pure TypeScript. Runs anywhere — browser, server, edge.

---

## BUILD ORDER

Each step is buildable and testable on its own. No forward dependencies until they're needed.

---

### Step 1: Types

The shared vocabulary of the engine. Nothing here interprets meaning.

```typescript
// types.ts

export interface EngineNode {
  id: string;
  type: string;           // defined by grammar, meaningless to engine
  properties: Record<string, any>;
  children: string[];     // child node IDs (composition)
  parent: string | null;  // parent node ID
}

export interface EngineEdge {
  id: string;
  from: string;           // source node ID
  to: string;             // target node ID
  properties: Record<string, any>;
  scope: string | null;   // defined by grammar (e.g. flow name)
}

export interface GrammarDefinition {
  id: string;
  types: string[];
  validateGraph: (nodes: EngineNode[], edges: EngineEdge[]) => ValidationResult;
  validateEdge: (edge: EngineEdge, nodes: EngineNode[]) => ValidationResult;
  processNode: (node: EngineNode, payload: any) => Promise<ProcessResult>;
  processError: (node: EngineNode, error: any) => Promise<ErrorResult>;
}

export interface ProcessResult {
  result: any;
  targets: Array<{ edgeId: string; payload: any }>;
}

export interface ErrorResult {
  action: 'stop' | 'retry' | 'skip';
  targets?: Array<{ edgeId: string; payload: any }>;
}

export interface ValidationResult {
  valid: boolean;
  errors: Array<{ message: string; nodeId?: string; edgeId?: string }>;
}

export interface BlueprintDefinition {
  grammar: string;
  nodes: NodeDefinition[];
  edges: EdgeDefinition[];
}

export interface NodeDefinition {
  id: string;
  type: string;
  properties: Record<string, any>;
  children?: string[];
}

export interface EdgeDefinition {
  from: string;
  to: string;
  properties: Record<string, any>;
  scope?: string;
}
```

**Test:** Types compile. That's it.

---

### Step 2: Node System

Store nodes. Find nodes. Nothing more.

```typescript
// node.ts

export class NodeSystem {
  create(node): EngineNode
  read(id: string): EngineNode | undefined
  update(id: string, properties: Record<string, any>): void
  delete(id: string): void    // also removes all connected edges
  list(filter?: { type?: string; parent?: string | null }): EngineNode[]
  exists(id: string): boolean
}
```

**Tests:**
- Create a node, read it back
- Duplicate ID rejected
- Update properties
- Delete removes the node
- List all, list by type, list by parent
- Exists check

**Reference:** Your `registry.ts` pieces map — `Map<string, Piece>` — is this, but simpler. Same idea.

---

### Step 3: Edge System

Store edges. Find edges. Nothing more.

```typescript
// edge.ts

export class EdgeSystem {
  create(edge): EngineEdge          // from/to must exist (validates node existence)
  read(id: string): EngineEdge | undefined
  update(id: string, properties: Record<string, any>): void
  delete(id: string): void
  list(filter?: { from?: string; to?: string; scope?: string }): EngineEdge[]
  outgoing(nodeId: string): EngineEdge[]    // all edges leaving a node
  incoming(nodeId: string): EngineEdge[]    // all edges arriving at a node
}
```

**Tests:**
- Create an edge, read it back
- From/to must reference existing nodes — rejected if not
- Multiple edges between same nodes allowed
- Outgoing/incoming filters work
- Scope filter works
- List, update, delete

**Reference:** Your `runner.ts` connection index — `Map<string, IndexedConnection[]>` — is this.

---

### Step 4: Composition System

Nodes inside nodes. Going in, coming out.

```typescript
// composition.ts

export class CompositionSystem {
  addChild(parentId: string, childId: string): void
  removeChild(parentId: string, childId: string): void
  getChildren(parentId: string): EngineNode[]
  getParent(nodeId: string): EngineNode | null
  getDepth(nodeId: string): number     // root = 0
  flatten(parentId: string): EngineNode[]   // all descendants recursive
}
```

**Tests:**
- Add child, read children
- A node can only have one parent
- A node cannot be its own child (no cycles)
- Remove child — child becomes root-level
- Flatten gets all descendants at every depth
- Nesting 3+ levels deep works

**Reference:** Your `Piece.contains` field and the composed function execution in `runner.ts` (`innerFunctions`). Same concept, but generic.

---

### Step 5: Grammar Slot

Where Layer 2 registers. The contract between engine and grammar.

```typescript
// grammar-slot.ts

export class GrammarSlot {
  register(grammar: GrammarDefinition): void
  unregister(): void
  getGrammar(): GrammarDefinition | undefined
  
  // Delegated validation — calls the grammar's validators
  validateEdge(edge: EngineEdge, nodes: EngineNode[]): ValidationResult
  validateGraph(nodes: EngineNode[], edges: EngineEdge[]): ValidationResult
  
  // Delegated processing — calls the grammar's processor
  processNode(node: EngineNode, payload: any): Promise<ProcessResult>
  processError(node: EngineNode, error: any): Promise<ErrorResult>
}
```

**Tests:**
- Register a grammar, get it back
- Register replaces previous grammar (only one active)
- validateEdge delegates to grammar
- validateGraph delegates to grammar
- processNode delegates to grammar
- processError delegates to grammar
- Unregister clears the grammar
- All methods fail gracefully when no grammar registered

**Reference:** Your `kernel-schema.ts` is what the grammar will look like when it registers. The `PIECE_TYPES`, `VALID_CONNECTIONS`, `isConnectionValid()` — all of that becomes the grammar's content.

---

### Step 6: Loading System

Read a blueprint. Build the graph. Validate.

```typescript
// loader.ts — depends on NodeSystem, EdgeSystem, GrammarSlot

export class Loader {
  constructor(
    private nodes: NodeSystem,
    private edges: EdgeSystem,
    private grammar: GrammarSlot
  )

  load(blueprint: BlueprintDefinition): LoadResult
  loadWithModules(blueprint: BlueprintDefinition, modules: BlueprintDefinition[]): LoadResult
}

export interface LoadResult {
  success: boolean;
  errors: Array<{ message: string }>;
  nodeCount: number;
  edgeCount: number;
}
```

**Loading process:**
1. Clear existing graph
2. Create all nodes (top-level first, then children)
3. Create all edges
4. For each edge, call `grammar.validateEdge()` — reject if invalid
5. Call `grammar.validateGraph()` on the full graph
6. If valid → return success
7. If invalid → return errors, graph stays cleared

**Module merging:**
1. Collect all nodes from all modules
2. Check for duplicate node IDs — reject if found
3. Collect all edges
4. Treat as one merged blueprint
5. Same validation process

**Tests:**
- Load a simple blueprint — nodes and edges created
- Load with validation errors — graph is empty, errors returned
- Load with modules — merged correctly
- Duplicate node ID across modules — rejected
- Edge references non-existent node — rejected by grammar validation

**Reference:** Your `parser.ts` (parseBlueprint, parseModule, mergeModules, validateBlueprint) is this. Same process. But here the parser only reads structure — the grammar does all validation.

---

### Step 7: Runtime

The delivery loop. Dumb.

```typescript
// runtime.ts — depends on NodeSystem, EdgeSystem, CompositionSystem, GrammarSlot

export class Runtime {
  constructor(
    private nodes: NodeSystem,
    private edges: EdgeSystem,
    private composition: CompositionSystem,
    private grammar: GrammarSlot
  )

  // Start a flow — inject data at a node
  inject(nodeId: string, payload: any): Promise<void>

  // Listen to runtime events
  onEvent(listener: (event: RuntimeEvent) => void): () => void
}

export interface RuntimeEvent {
  type: 'node-processed' | 'error' | 'done';
  nodeId: string;
  payload?: any;
  error?: any;
}
```

**Execution loop:**
```
inject(nodeId, payload):
  1. Look up the node
  2. Call grammar.processNode(node, payload)
  3. Grammar returns { result, targets }
  4. For each target { edgeId, payload }:
     - Find the edge
     - Find the edge's destination node
     - If destination is a composed node, enter it (same loop)
     - Call grammar.processNode(destination, payload)
     - Repeat
  5. If processNode throws:
     - Call grammar.processError(node, error)
     - Follow error result (stop / retry / skip)
  6. Emit events at each step
```

**Tests:**
- Inject at a node with one outgoing edge — data arrives at target
- Inject at a node with multiple outgoing edges — all targets receive data
- Inject at a node with no outgoing edges — stops cleanly
- Composed node — data enters the sub-graph and runs through it
- Error in processing — grammar.processError is called
- No grammar registered — graceful failure
- Event listener receives events

**Reference:** Your `runner.ts` is this PLUS all the Layer 2 intelligence. The `fireInput → fireConnections → deliver → executeFunction → fireConnections → deliver` loop is the same loop. Just stripped of opinions.

---

### Step 8: Engine Facade

One public API that wires all six systems together.

```typescript
// engine.ts

export class GraphEngine {
  private nodes: NodeSystem
  private edges: EdgeSystem
  private composition: CompositionSystem
  private grammarSlot: GrammarSlot
  private loader: Loader
  private runtime: Runtime

  constructor()

  // Grammar management
  registerGrammar(grammar: GrammarDefinition): void
  getGrammar(): GrammarDefinition | undefined

  // Loading
  load(blueprint: BlueprintDefinition): LoadResult
  loadWithModules(blueprint: BlueprintDefinition, modules: BlueprintDefinition[]): LoadResult

  // Execution
  inject(nodeId: string, payload: any): Promise<void>

  // Query (for debugging, tooling, Layer 2)
  getNode(id: string): EngineNode | undefined
  getEdge(id: string): EngineEdge | undefined
  getAllNodes(filter?: { type?: string }): EngineNode[]
  getAllEdges(filter?: { from?: string; to?: string; scope?: string }): EngineEdge[]
  getOutgoing(nodeId: string): EngineEdge[]
  getIncoming(nodeId: string): EngineEdge[]
  getChildren(nodeId: string): EngineNode[]
  getParent(nodeId: string): EngineNode | null

  // Events
  onEvent(listener: (event: RuntimeEvent) => void): () => void
}
```

**Tests:**
- Full integration: register grammar → load blueprint → inject → data flows through graph
- Query methods return correct data after loading
- Events fire during execution

---

### Step 9: Integration Test

The real proof. A fake grammar. A real graph. Data flows.

```typescript
// Build a fake grammar with 3 types: source, transform, sink
// Rules: source → transform, transform → transform, transform → sink
// Load a blueprint with: source → transform → sink
// Inject data at source
// Verify data arrives at sink with transform applied
```

**This is the "dumb test" from the concept doc:**
- If you swap the grammar to something completely different — different types, different rules — the engine doesn't change.
- Prove it with a second fake grammar. Same engine. Different types. Same test passes.

---

## WHAT'S NOT IN SCOPE

These are NOT part of Layer 1. They come later in Layer 2 or the app:

- ❌ Screen/rendering system
- ❌ Data stores (reactive, persisted)
- ❌ Param resolution
- ❌ Component resolution
- ❌ Streaming state
- ❌ Layout engine
- ❌ Navigation
- ❌ Extension loading
- ❌ Any specific piece types (Function, Input, Output, Data, External)
- ❌ Effects (auth, loading, error, validation, caching, logging)
- ❌ Write intents
- ❌ Flow scoping
- ❌ Subscription management
- ❌ Branching/routing

All of that is Layer 2 intelligence. It plugs in through the Grammar Slot.

---

## RULES FOR THE BUILDER

1. **Zero dependencies.** No npm packages. Pure TypeScript.
2. **Zero opinions.** If you're writing code that knows what a "Function" is, you're in the wrong layer.
3. **Every system testable alone.** Node System tests don't need Edge System. Loader tests need all systems but that's the only cross-dependency.
4. **Pass the dumb test.** After everything is built, write a test with a completely made-up grammar (not the six-piece grammar) and verify the engine runs it without modification.
5. **Reference the existing code.** Your `/05-ara-v6/src/lib/engine/` has all the answers for what Layer 2 will need. Study it. But don't port opinions.
6. **Small files.** No file over 200 lines. If it's bigger, split it.

---

## DELIVERABLES

After all 9 steps:

- `engine/` repo with 6 core files + types + facade
- Full test suite, all passing
- Integration test proving the dumb test
- `package.json` with build scripts (`build`, `test`)
- Zero npm dependencies
