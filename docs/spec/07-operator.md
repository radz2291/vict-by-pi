# @vict/agent — Operator

## Why This Exists

An AI agent building a Vict app needs to interact with a running server. It needs to learn the app's structure, build graphs, test pieces, execute flows, and debug failures. All of this happens over HTTP.

**Without the Operator:** the agent formats HTTP requests manually, parses raw JSON, handles edge ID quirks, flattens behaviors, and maps engine error shapes. Every agent reinvents this. Badly.

**With the Operator:** one typed method per endpoint. Errors as values. Edge ID resolution transparent. Behavior flattening automatic. The agent calls `op.addPiece(...)` and gets back a typed result.

```
Before:  format HTTP body → send → parse response → handle edge cases → extract data
After:   const result = await op.addPiece({ ... });
```

Field-tested across 7 scenarios (78 operator calls, 0 guesses, 0 source code reads).

---

## The Package

```
agent/
  src/
    operator.ts         ← Operator class (this spec)
    types.ts            ← PieceDef, WireDef, OperatorEditBatch, result types
```

### Dependencies

Zero external dependencies. Uses native `fetch`. Imports types from `./types.js`.

---

## Constructor

```ts
const op = new Operator('http://localhost:4321');
```

- `baseUrl` (required) — server URL. Trailing slash stripped automatically.
- All methods are async. All methods return typed results.

---

## Error Handling

All methods return `{ _operatorError: true, status: number, message: string }` on HTTP errors instead of throwing. The agent checks `result._operatorError` to detect failures.

```ts
const result = await op.trace('nonexistent');
if (result._operatorError) {
  console.log(`Failed: ${result.status} — ${result.message}`);
}
```

The agent never wraps operator calls in try/catch. It checks the error field.

---

## Methods — Complete API Reference

### brief(): Promise\<Briefing\>

Merged briefing — calls `GET /grammar` and `GET /state` in parallel, merges the results. The agent gets types, contracts, behaviors, connections, guide, pieces, stores, and events in one call.

**Returns:** `Briefing`

```ts
const result = await op.brief();
// result.types       → Record<string, GrammarTypeDefinition>
// result.contracts   → Record<string, ContractDefinition>
// result.behaviors   → Record<string, BehaviorDefinition>
// result.connections → ConnectionRule[]
// result.guide       → { procedures, rules }
// result.pieces      → any[] (live pieces)
// result.stores      → Record<string, any[]> (live store data)
// result.events      → LoggedEvent[]
```

### readState(): Promise\<OperatorAppState\>

Returns full live state: pieces, stores, events.

**Returns:** `OperatorAppState`

```ts
const state = await op.readState();
// state.pieces     → Array<{ id, type, does, ... }>
// state.flows      → Array<{ name, does, connectionCount }>
// state.dataStores → Record<string, any[]>
// state.eventLog   → any[]
// state.errors     → string[]
```

### readGraph(): Promise\<string\>

Returns the current live graph as a YAML string. Round-trippable with `POST /edit`.

**Returns:** `string` (YAML)

```ts
const yaml = await op.readGraph();
console.log(yaml);
// pieces:
//   - id: search-input
//     type: source
//     ...
```

### trace(id: string): Promise\<OperatorTraceResult\>

Follows the graph from a piece. Returns all nodes and edges reachable from the starting piece.

**Parameters:**
- `id` (required) — piece ID to trace from

**Returns:** `OperatorTraceResult`

```ts
const result = await op.trace('search-input');
// result.pieceId → "search-input"
// result.nodes   → Array<{ id, type, properties, contracts? }>
// result.edges   → Array<{ id, from, to, carries?, error? }>
// result.error   → string | undefined (if piece not found)
```

**Error case:** Returns `{ pieceId, nodes: [], edges: [], error: "Piece not found: <id>" }` for non-existent pieces.

### addPiece(piece: PieceDef): Promise\<OperatorEditResult\>

Adds a single piece to the live graph. Internally builds an edit batch with one node addition.

**Parameters:**
- `piece.id` (required) — unique piece identifier
- `piece.type` (required) — piece type from grammar (source, function, sink, store, external, fan, gate, join)
- `piece.does` — human-readable description
- `piece.input` — input contract name
- `piece.output` — output contract name
- `piece.handler` — handler name (for function pieces)
- `piece.behavior` — `{ type: string, fields: Record<string, any> }`
- `piece.properties` — additional properties

**Behavior flattening:** `behavior: { type: "route", fields: { field: "x" } }` is flattened into `properties.behavior = "route"` + `properties.field = "x"` before sending to the engine.

**Returns:** `OperatorEditResult`

```ts
const result = await op.addPiece({
  id: 'search-input',
  type: 'source',
  does: 'User search query',
  output: 'search-query',
  kind: 'tap',
  field: 'query',
});

// result = {
//   applied: true,
//   changes: { added: ['search-input'], removed: [] },
//   errors: [],
//   warnings: [],
//   state: { storesPreserved: true, gatesPreserved: true, joinsPreserved: true }
// }
```

### addWire(wire: WireDef): Promise\<OperatorEditResult\>

Adds a single wire (edge) between two pieces.

**Parameters:**
- `wire.from` (required) — source piece ID
- `wire.to` (required) — target piece ID
- `wire.carries` (required) — contract name carried by this wire
- `wire.flow` — flow name scope
- `wire.error` — mark as error wire (`true`)
- `wire.condition` — gate condition value

**Returns:** `OperatorEditResult`

```ts
const result = await op.addWire({
  from: 'search-input',
  to: 'run-search',
  carries: 'search-query',
});

// result = {
//   applied: true,
//   changes: { added: ['__edge_5__'], removed: [] },
//   errors: [],
//   warnings: [],
//   state: { storesPreserved: true, gatesPreserved: true, joinsPreserved: true }
// }
```

### removePiece(id: string): Promise\<OperatorEditResult\>

Removes a single piece. **Fails** if the piece has connected wires — remove wires first or use `--cascade` via the CLI.

**Parameters:**
- `id` (required) — piece ID to remove

**Returns:** `OperatorEditResult`

```ts
const result = await op.removePiece('old-fn');
// If piece has connected wires:
// result = { applied: false, errors: [{ message: "Node has N connected wire(s)" }] }
```

### removeWire(from: string, to: string): Promise\<OperatorEditResult\>

Removes a wire between two pieces. **Resolves the real edge ID via trace** — the engine auto-generates IDs like `__edge_N__` that don't match the `from->to` pattern. The operator handles this transparently.

**Parameters:**
- `from` (required) — source piece ID
- `to` (required) — target piece ID

**Returns:** `OperatorEditResult`

**Error cases:**
- Source node not found: `{ applied: false, errors: [{ message: "No wire found from X to Y — source node not found" }] }`
- Wire not found: `{ applied: false, errors: [{ message: "No wire found from X to Y" }] }`

```ts
const result = await op.removeWire('search-input', 'run-search');
// result = {
//   applied: true,
//   changes: { added: [], removed: ['__edge_5__'] },
//   errors: [],
//   warnings: [],
//   state: { storesPreserved: true, gatesPreserved: true, joinsPreserved: true }
// }
```

### edit(batch: OperatorEditBatch): Promise\<OperatorEditResult\>

Raw batch access for complex operations. Add multiple pieces and wires in one atomic batch.

**Parameters:**
- `batch.addPieces` — array of `PieceDef` to add
- `batch.addWires` — array of `WireDef` to add
- `batch.removePieces` — array of piece IDs to remove
- `batch.removeWires` — array of `{ from, to }` pairs to remove (resolved to real edge IDs automatically)

**Returns:** `OperatorEditResult`

```ts
const result = await op.edit({
  addPieces: [
    { id: 'src', type: 'source', does: 'Entry', output: 'data' },
    { id: 'fn', type: 'function', does: 'Process', handler: 'my-handler', input: 'data' },
    { id: 'sink', type: 'sink', does: 'Output', input: 'data' },
  ],
  addWires: [
    { from: 'src', to: 'fn', carries: 'data' },
    { from: 'fn', to: 'sink', carries: 'data' },
  ],
});

// Atomic: all or nothing. If any validation fails, nothing changes.
```

### test(id: string, payload: any): Promise\<OperatorTestResult\>

Tests a piece in isolation. No side effects. No state mutation. No downstream processing. Pure evaluation.

**Parameters:**
- `id` (required) — piece ID to test
- `payload` (required) — input data to pass to the processor

**Returns:** `OperatorTestResult`

```ts
const result = await op.test('run-search', { query: 'hello' });

// result = {
//   pieceId: 'run-search',
//   output: { results: [...], count: 5 },
//   targets: [
//     { edgeId: '__edge_1__', condition: null, payload: { results: [...], count: 5 } }
//   ],
//   contract: { declared: 'search-results', valid: true },
//   sideEffects: false,
//   duration: 3,
// }
```

### execute(nodeId: string, payload: any): Promise\<OperatorExecutionResult\>

Runs the full delivery loop starting from a node. Data flows through the graph.

**Parameters:**
- `nodeId` (required) — starting piece ID
- `payload` (required) — input data to inject

**Returns:** `OperatorExecutionResult`

```ts
const result = await op.execute('search-input', { query: 'hello' });

// result = {
//   success: true,
//   suspended: false,
//   events: [
//     { t: 0, event: { type: 'node-processed', nodeId: 'search-input' } },
//     { t: 12, event: { type: 'node-processed', nodeId: 'run-search' } },
//   ],
//   grammarEvents: [],
//   errors: [],
//   duration: 12,
// }
```

**Suspended execution:** If a gate is hit, `suspended: true` and `suspendedAt` contains the gate ID. Use `resumeGate()` to continue.

### check(blueprintYaml: string): Promise\<OperatorCheckResult\>

Validates a blueprint YAML without loading it. Dry run.

**Parameters:**
- `blueprintYaml` (required) — YAML string to validate

**Returns:** `OperatorCheckResult`

```ts
const result = await op.check(`
pieces:
  - id: test
    type: source
    does: Test
`);

// result = {
//   success: true,
//   errors: [],
//   nodeCount: 1,
//   edgeCount: 0,
// }
```

### resumeGate(gateId: string, payload: any, condition?: string): Promise\<OperatorResumeResult\>

Resumes a suspended gate by injecting an external signal.

**Parameters:**
- `gateId` (required) — gate piece ID
- `payload` (required) — data to inject (merged with original payload)
- `condition` — which branch to activate (e.g., "approved", "rejected")

**Returns:** `OperatorResumeResult`

```ts
const result = await op.resumeGate('wait-for-manager', { manager: 'Alice' }, 'approved');

// result = {
//   resumed: true,
//   gateId: 'wait-for-manager',
//   branch: 'approved',
//   events: [...],
// }
```

**Branch matching:** Only wires whose `condition` matches the resume condition fire. Other branches are ignored.

### readEventLog(): Promise\<any[]\>

Returns recorded engine events since boot (or since the last `clearEventLog()`).

**Returns:** array of event objects

```ts
const events = await op.readEventLog();
// [{ t: 0, event: { type: 'node-processed', nodeId: 'search-input' } }, ...]
```

### clearEventLog(): Promise\<void\>

Clears the event log history.

```ts
await op.clearEventLog();
```

---

## Type Definitions

The types the agent sends and receives. Independent of engine internals — pure wire contract.

```ts
/** Definition for adding a new piece */
interface PieceDef {
  id: string;
  type: string;
  does: string;
  input?: string;
  output?: string;
  handler?: string;
  behavior?: { type: string; fields: Record<string, any> };
  properties?: Record<string, any>;
}

/** Definition for adding a new wire */
interface WireDef {
  from: string;
  to: string;
  carries: string;
  flow?: string;
  error?: boolean;
  condition?: string;
}

/** Batch edit for raw /edit access */
interface OperatorEditBatch {
  addPieces?: PieceDef[];
  addWires?: WireDef[];
  removePieces?: string[];
  removeWires?: Array<{ from: string; to: string }>;
}

/** Structured error from edit operations */
interface OperatorError {
  message: string;
  piece?: string;
  wire?: string;
}

/** Result from any edit operation */
interface OperatorEditResult {
  applied: boolean;
  changes: { added: string[]; removed: string[] };
  errors: OperatorError[];
  warnings: OperatorError[];
  state: {
    storesPreserved: boolean;
    gatesPreserved: boolean;
    joinsPreserved: boolean;
  };
}

/** Result from testing a piece in isolation */
interface OperatorTestResult {
  pieceId: string;
  output: any;
  targets: Array<{ edgeId: string; condition: string | null; payload: any }>;
  contract: { declared: string; valid: boolean; errors?: string[] };
  sideEffects: boolean;
  duration: number;
  error?: string;
}

/** Result from executing a full flow */
interface OperatorExecutionResult {
  success: boolean;
  suspended: boolean;
  suspendedAt?: string;
  events: Array<{ t: number; event: any }>;
  grammarEvents: any[];
  errors: string[];
  duration: number;
}

/** Result from tracing a piece */
interface OperatorTraceResult {
  pieceId: string;
  nodes: Array<{
    id: string;
    type: string;
    properties: Record<string, any>;
    contracts?: { input?: string; output?: string };
  }>;
  edges: Array<{
    id: string;
    from: string;
    to: string;
    carries?: string;
    error?: boolean;
  }>;
  error?: string;
}

/** Full app state from /state */
interface OperatorAppState {
  grammar: any;
  pieces: Array<{ id: string; type: string; does: string; [key: string]: any }>;
  flows: Array<{ name: string; does: string; connectionCount: number }>;
  dataStores: Record<string, any[]>;
  eventLog: any[];
  errors: string[];
}

/** Result from checking a blueprint */
interface OperatorCheckResult {
  success: boolean;
  errors: Array<{ message: string; nodeId?: string; edgeId?: string }>;
  nodeCount: number;
  edgeCount: number;
}

/** Result from resuming a gate */
interface OperatorResumeResult {
  resumed: boolean;
  gateId: string;
  branch?: string;
  events: any[];
  error?: string;
}

/** Merged briefing from brief() */
interface Briefing {
  types: Record<string, GrammarTypeDefinition>;
  contracts: Record<string, ContractDefinition>;
  behaviors: Record<string, BehaviorDefinition>;
  connections: ConnectionRule[];
  guide: GuideDefinition;
  pieces: any[];
  stores: Record<string, any[]>;
  events: LoggedEvent[];
}
```

---

## Summary

```
The Operator is the agent's HTTP vocabulary.

15 methods. 15 endpoints. Typed inputs. Structured outputs.
Errors as values. Edge ID resolution transparent. Behavior flattening automatic.

The agent never formats a request body.
The agent never parses a raw JSON response.
The operator handles all of it.
```
