# Agent Queryability — Specification
## Buildable spec for five methods across three packages

---

## PURPOSE

An AI agent builds a Vict app. Then it can't verify its own work. Five methods across three packages solve this. Zero grammar changes. Zero app changes.

```
@vict/engine    → describe(), getEventLog(), clearEventLog(), check()    (4 methods)
@vict/runtime   → execute(), inspect()                                     (2 methods)
@vict/gateway   → HTTP bridge exposing all six                              (1 file)
```

---

## PACKAGE 1: `@vict/engine`

---

### 1.1 Contract Change — `validConnections`

`validConnections` joins the `GrammarDefinition` contract. It already exists as a public field on every grammar. This makes the contract honest about what's already true.

```typescript
// engine/src/types.ts

export interface GrammarDefinition {
  id: string;
  types: string[];
  validConnections: [string, string][];   // NEW — promoted from field to contract

  validateEdge(edge: EngineEdge, nodes: EngineNode[]): ValidationResult;
  validateGraph(nodes: EngineNode[], edges: EngineEdge[]): ValidationResult;
  processNode(node: EngineNode, payload: any): Promise<ProcessResult>;
  processError(node: EngineNode, error: any): Promise<ErrorResult>;
}
```

**Why zero grammar work:** Every grammar already has this field:

```
AppGrammar       → readonly validConnections: [string, string][]   ✅
CliGrammar       → readonly validConnections: [string, string][]   ✅
PiServiceGrammar → readonly validConnections = VALID_CONNECTIONS   ✅
CombinedGrammar  → get validConnections(): [string, string][]      ✅
```

Adding `validConnections` to the interface is the TypeScript compiler acknowledging what's already there. No implementation changes. No constructor changes. No test changes.

---

### 1.2 DESCRIBE — The Engine Reads the Contract

#### New Type

```typescript
// engine/src/types.ts

/** What the engine knows about its registered grammar. */
export interface GrammarSchema {
  /** Grammar identifier */
  id: string;

  /** All type names this grammar defines */
  types: string[];

  /** Valid type-to-type connection pairs */
  validConnections: [string, string][];
}
```

#### Engine Facade

```typescript
// engine/src/engine.ts — new method on GraphEngine

/** Describe the registered grammar */
describe(): GrammarSchema {
  const grammar = this.grammarSlot.getGrammar();
  if (!grammar) {
    return { id: 'none', types: [], validConnections: [] };
  }
  return {
    id: grammar.id,
    types: grammar.types,
    validConnections: grammar.validConnections,
  };
}
```

#### Behavior

**When:** Agent calls `engine.describe()` or `app.describe()`.

**Steps:**
1. Engine retrieves registered grammar from slot.
2. Return `{ id: grammar.id, types: grammar.types, validConnections: grammar.validConnections }`.
3. If no grammar registered, return `{ id: 'none', types: [], validConnections: [] }`.

**Invariants:**
- Never throws.
- Always returns a valid `GrammarSchema`.
- Does not mutate any state.
- Uses only fields in the `GrammarDefinition` contract.

---

### 1.3 RECALL — The Engine Records Events

#### New Type

```typescript
// engine/src/types.ts

/** A recorded runtime event with timing information */
export interface LoggedEvent {
  /** Milliseconds since engine construction */
  t: number;

  /** The original runtime event */
  event: RuntimeEvent;
}
```

#### Runtime Changes

The engine's `Runtime` class gains a ring buffer. Every event passes through `emit()` — that's the single recording point.

```typescript
// engine/src/runtime.ts — additions

const MAX_EVENT_LOG = 500;

export class Runtime {
  // ... existing fields ...
  private eventLog: LoggedEvent[] = [];
  private bootTime: number;

  constructor(...) {
    // ... existing constructor ...
    this.bootTime = Date.now();
  }

  /** Get all recorded events since boot (or last clear) */
  getEventLog(): LoggedEvent[] {
    return [...this.eventLog];
  }

  /** Clear the event log */
  clearEventLog(): void {
    this.eventLog = [];
  }

  // ── Modified emit ──

  private emit(event: RuntimeEvent): void {
    // Record before broadcast
    if (this.eventLog.length >= MAX_EVENT_LOG) {
      this.eventLog.shift();
    }
    this.eventLog.push({ t: Date.now() - this.bootTime, event });

    // Broadcast (unchanged)
    for (const listener of this.listeners) {
      listener(event);
    }
  }
}
```

#### Engine Facade

```typescript
// engine/src/engine.ts — new methods on GraphEngine

/** Get the recorded event log */
getEventLog(): LoggedEvent[] {
  return this.runtime.getEventLog();
}

/** Clear the event log */
clearEventLog(): void {
  this.runtime.clearEventLog();
}
```

#### Behavior

**getEventLog():**
1. Return a shallow copy of the internal buffer.
2. Events in chronological order (oldest first).
3. Each event has `t` (ms since engine construction) and `event` (the original `RuntimeEvent`).

**clearEventLog():**
1. Set internal buffer to empty array.

**Invariants:**
- Buffer caps at 500. Oldest discarded.
- `getEventLog()` never mutates the buffer.
- `clearEventLog()` does not affect listeners. Broadcast continues.

---

### 1.4 PREDICT — Validate Without Mutating

#### Loader Changes

Add a `check()` method. Same validation logic as `load()`, but on temporary data structures. The real graph is untouched.

```typescript
// engine/src/loader.ts — new method

/** Validate a proposed blueprint without modifying the loaded graph */
check(proposed: BlueprintDefinition): LoadResult {
  // 1. Build temporary node + edge + composition systems
  const tempNodes = new NodeSystem();
  const tempEdges = new EdgeSystem(tempNodes);
  const tempComposition = new CompositionSystem(tempNodes);

  const allNodes = [...proposed.nodes];
  const allEdges = [...proposed.edges];

  // 2. Check for duplicate node IDs
  const seenIds = new Set<string>();
  for (const nodeDef of allNodes) {
    if (seenIds.has(nodeDef.id)) {
      return this.fail(`Duplicate node ID: ${nodeDef.id}`);
    }
    seenIds.add(nodeDef.id);
  }

  // 3. Create all nodes in temp
  for (const nodeDef of allNodes) {
    tempNodes.create(nodeDef.id, nodeDef.type, nodeDef.properties ?? {});
  }

  // 4. Wire up composition in temp
  for (const nodeDef of allNodes) {
    if (nodeDef.children && nodeDef.children.length > 0) {
      for (const childId of nodeDef.children) {
        try {
          tempComposition.addChild(nodeDef.id, childId);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          return this.fail(`Composition error for ${nodeDef.id}: ${msg}`);
        }
      }
    }
  }

  // 5. Create all edges in temp + validate each via grammar
  let edgeIndex = 0;
  for (const edgeDef of allEdges) {
    const edgeId = edgeDef.id ?? `__edge_${edgeIndex}__`;
    edgeIndex++;

    let edge;
    try {
      edge = tempEdges.create(
        edgeId,
        edgeDef.from,
        edgeDef.to,
        edgeDef.properties ?? {},
        edgeDef.scope ?? null
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return this.fail(`Edge creation failed (${edgeDef.from} → ${edgeDef.to}): ${msg}`);
    }

    // Validate against grammar (same as load())
    const nodes = tempNodes.list();
    const validation = this.grammarSlot.validateEdge(edge, nodes);
    if (!validation.valid) {
      return this.failFromValidation(validation.errors);
    }
  }

  // 6. Validate full graph
  const allCreatedNodes = tempNodes.list();
  const allCreatedEdges = tempEdges.list();
  const graphValidation = this.grammarSlot.validateGraph(allCreatedNodes, allCreatedEdges);

  if (!graphValidation.valid) {
    return this.failFromValidation(graphValidation.errors);
  }

  // 7. Success — temp systems discarded
  return {
    success: true,
    errors: [],
    nodeCount: allCreatedNodes.length,
    edgeCount: allCreatedEdges.length,
  };
}
```

#### Engine Facade

```typescript
// engine/src/engine.ts — new method on GraphEngine

/** Validate a proposed blueprint without loading it */
check(proposed: BlueprintDefinition): LoadResult {
  return this.loader.check(proposed);
}
```

#### Behavior

**When:** Agent calls `engine.check(proposed)` or `app.check(blueprintYaml)`.

**Steps:**
1. Create temporary node, edge, and composition systems.
2. Check for duplicate node IDs.
3. Create all proposed nodes in temp systems.
4. Wire composition in temp systems.
5. Create all proposed edges in temp systems.
6. For each edge, call `grammar.validateEdge(edge, tempNodes)`.
7. Call `grammar.validateGraph(tempNodes, tempEdges)`.
8. Return `LoadResult`.
9. Discard temp systems.

**Invariants:**
- Never modifies the real graph.
- Never modifies grammar state.
- Uses the same validation logic as `load()`.
- Returns the same `LoadResult` shape as `load()`.
- After `check()`, the engine is in the identical state as before.
- Works with `CombinedGrammar` — dispatches to owning grammars automatically.

---

### 1.5 Engine File Changes

| File | Change |
|------|--------|
| `src/types.ts` | Add `validConnections` to `GrammarDefinition`. Add `GrammarSchema`, `LoggedEvent`. |
| `src/runtime.ts` | Add `eventLog`, `bootTime`, `getEventLog()`, `clearEventLog()`. Modify `emit()`. |
| `src/loader.ts` | Add `check()` method. Reuses existing `fail()` and `failFromValidation()`. |
| `src/engine.ts` | Add `describe()`, `getEventLog()`, `clearEventLog()`, `check()` facades. |
| `src/index.ts` | Export `GrammarSchema`, `LoggedEvent`. |

---

## PACKAGE 2: `@vict/runtime`

---

### 2.1 EXECUTE — Inject and Collect Results

#### New Type

```typescript
// runtime/src/types.ts

/** Result of executing a flow through the runtime */
export interface ExecutionResult {
  /** Whether the flow completed without errors */
  success: boolean;

  /** All engine events that occurred during execution */
  events: LoggedEvent[];

  /** All grammar events that occurred during execution */
  grammarEvents: any[];

  /** Error messages from any node-error events */
  errors: string[];

  /** Wall-clock duration in milliseconds */
  duration: number;
}
```

#### Implementation

`engine.inject()` already resolves after the full flow completes (it awaits the recursive `processNode`). `execute()` wraps it with event capture.

```typescript
// runtime/src/runtime.ts — inside boot() return

async execute(nodeId: string, payload: any): Promise<ExecutionResult> {
  const engineEvents: LoggedEvent[] = [];
  const grammarEvents: any[] = [];
  const start = Date.now();

  const unsubEngine = engine.onEvent(e => engineEvents.push(
    { t: Date.now() - start, event: e }
  ));
  const unsubGrammar = grammar.onEvent(e => grammarEvents.push(e));

  try {
    await engine.inject(nodeId, payload);
  } catch (err) {
    // inject may throw on node-error — catch it, include in result
  }

  unsubEngine();
  unsubGrammar();

  const errors = engineEvents
    .filter(e => e.event.type === 'node-error')
    .map(e => e.event.error);

  return {
    success: errors.length === 0,
    events: engineEvents,
    grammarEvents,
    errors,
    duration: Date.now() - start,
  };
}
```

#### Behavior

**When:** Agent calls `app.execute('msg-input', { text: 'Hello' })`.

**Steps:**
1. Subscribe to engine and grammar events.
2. Call `engine.inject(nodeId, payload)`. Awaits full flow completion.
3. Unsubscribe from both.
4. Collect errors from `node-error` events.
5. Return `ExecutionResult` with events, errors, duration.

**Invariants:**
- Resolves after the full flow completes (same as `inject()`).
- Never throws — errors are captured in the result.
- Does not modify the running app beyond what `inject()` already does.

---

### 2.2 INSPECT — Full Picture in One Call

#### New Type

```typescript
// runtime/src/types.ts

/** Full runtime state — everything an agent needs */
export interface InspectionResult {
  /** Grammar schema (from engine) */
  grammar: GrammarSchema;

  /** Detailed type definitions from parsed grammar.yaml (optional — only for YAML grammars) */
  typeDetails?: any[];

  /** Effect definitions from parsed grammar.yaml (optional — only for YAML grammars) */
  effects?: any[];

  /** All loaded pieces */
  pieces: { id: string; type: string; does: string; [key: string]: any }[];

  /** All flows */
  flows: { name: string; does: string; connectionCount: number }[];

  /** Current data store contents */
  dataStores: Record<string, any[]>;

  /** Recent engine events */
  eventLog: LoggedEvent[];

  /** Errors */
  errors: string[];
}
```

#### Implementation

The runtime already parses `grammar.yaml` and `blueprint.yaml` at boot. Today it extracts `types: string[]` from `ParsedGrammar` and throws the full type definitions away. `inspect()` keeps them.

```typescript
// runtime/src/runtime.ts — modifications to boot()

export async function boot(config: BootConfig): Promise<AppInstance> {
  // 1. Parse grammar — keep the full result
  const parsedGrammar = parseGrammar(config.grammarYaml);

  // ... existing boot steps ...

  // Store parsed grammar for inspect()
  const storedParsedGrammar = parsedGrammar;
  const storedParsedBlueprint = parsedBlueprint;

  // ... existing boot steps ...

  return {
    // ... existing fields ...

    describe(): GrammarSchema {
      return engine.describe();
    },

    getEngineLog(): LoggedEvent[] {
      return engine.getEventLog();
    },

    getGrammarLog(): any[] {
      return [...grammarEvents];
    },

    clearLogs(): void {
      engine.clearEventLog();
      grammarEvents.length = 0;
    },

    check(blueprintYaml: string): LoadResult {
      const parsed = parseBlueprint(blueprintYaml);
      return engine.check(parsed.engine);
    },

    async execute(nodeId: string, payload: any): Promise<ExecutionResult> {
      // ... as defined in 2.1 ...
    },

    inspect(): InspectionResult {
      const grammarSchema = engine.describe();

      // Pieces from grammar
      const pieces = [...grammar.pieces.values()].map(p => ({
        id: p.id,
        type: p.type,
        does: p.does,
        ...p.properties,
      }));

      // Flows from grammar
      const flows = [...grammar.flows.values()].map(f => ({
        name: f.name,
        does: f.does,
        connectionCount: f.connections.length,
      }));

      // Data stores from data layer
      const dataStores = grammar.dataLayer.snapshot();

      // Errors
      const errors = engine.getEventLog()
        .filter(e => e.event.type === 'node-error')
        .map(e => e.event.error);

      return {
        grammar: grammarSchema,
        typeDetails: storedParsedGrammar.types,
        effects: storedParsedGrammar.effectTypes,
        pieces,
        flows,
        dataStores,
        eventLog: engine.getEventLog(),
        errors,
      };
    },
  };
}
```

#### Behavior

**When:** Agent calls `app.inspect()`.

**Steps:**
1. `engine.describe()` → grammar schema (id, types, validConnections).
2. Stored `ParsedGrammar` → type details (properties, descriptions, processors) + effect definitions.
3. `grammar.pieces` → all loaded pieces.
4. `grammar.flows` → all flows.
5. `dataLayer.snapshot()` → all data store contents.
6. `engine.getEventLog()` → recent event history.
7. Compose and return `InspectionResult`.

**Invariants:**
- Never throws.
- Never mutates state.
- `typeDetails` and `effects` are only present for YAML-parsed grammars. Custom grammars (e.g., pi-service) return `undefined` for these fields. The agent can still read their source code directly.
- `dataStores` uses `DataLayer.snapshot()` which already exists.

---

### 2.3 Runtime File Changes

| File | Change |
|------|--------|
| `src/types.ts` | Add `ExecutionResult`, `InspectionResult`. Add `describe()`, `execute()`, `inspect()`, `check()`, `getEngineLog()`, `getGrammarLog()`, `clearLogs()` to `AppInstance` and `MultiAppInstance`. |
| `src/runtime.ts` | Store `ParsedGrammar` and `ParsedBlueprint` at boot. Wire grammar event buffer. Add all new methods to returned `AppInstance`. |
| `src/multi-runtime.ts` | Store parsed data per grammar. Same additions to `MultiAppInstance`. `inspect()` merges schemas from all grammars. |

---

## PACKAGE 3: `@vict/gateway`

---

### 3.1 Purpose

A thin HTTP server that boots the runtime once and exposes the six methods over HTTP. Any tool can query it — curl, Python, browser, another agent.

Uses `node:http`. Zero framework dependencies. One file.

### 3.2 Package Structure

```
@vict/gateway/
  package.json        → depends on @vict/runtime
  src/
    gateway.ts        → HTTP server, routes to runtime methods
    index.ts          → exports serve()
```

### 3.3 API

```typescript
// gateway/src/index.ts

export interface GatewayConfig {
  /** Raw grammar YAML string */
  grammarYaml: string;

  /** Raw blueprint YAML string */
  blueprintYaml: string;

  /** Function handlers */
  handlers?: Record<string, FunctionHandler>;

  /** Effect handlers */
  effectHandlers?: Record<string, EffectHandler>;

  /** External handlers */
  externals?: Record<string, ExternalHandler>;

  /** Port to listen on (default: 0 = random available port) */
  port?: number;

  /** Host to bind to (default: 'localhost') */
  host?: string;
}

/** Boot the runtime and start the HTTP gateway */
export async function serve(config: GatewayConfig): Promise<GatewayInstance>

export interface GatewayInstance {
  /** The running HTTP server */
  server: Server;

  /** The URL the gateway is listening on */
  url: string;

  /** Shut down the gateway */
  close(): void;
}
```

### 3.4 HTTP Routes

| Method | Path | Maps to | Returns |
|--------|------|---------|---------|
| `GET` | `/describe` | `engine.describe()` | `GrammarSchema` |
| `GET` | `/inspect` | `app.inspect()` | `InspectionResult` |
| `GET` | `/event-log` | `engine.getEventLog()` | `LoggedEvent[]` |
| `DELETE` | `/event-log` | `engine.clearEventLog()` | `{ ok: true }` |
| `POST` | `/execute` | `app.execute(body)` | `ExecutionResult` |
| `POST` | `/check` | `app.check(body.yaml)` | `LoadResult` |

### 3.5 Route Handlers

```typescript
// gateway/src/gateway.ts

import { createServer, IncomingMessage, ServerResponse } from 'node:http';
import { boot } from '@vict/runtime';
import type { GatewayConfig, GatewayInstance } from './types.js';

export async function serve(config: GatewayConfig): Promise<GatewayInstance> {
  const app = await boot(config);

  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    // CORS for browser-based tools
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

    const url = new URL(req.url ?? '/', `http://${req.headers.host}`);

    try {
      const result = await route(req, url, app);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(result));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: message }));
    }
  });

  const port = config.port ?? 0;
  const host = config.host ?? 'localhost';

  return new Promise((resolve) => {
    server.listen(port, host, () => {
      const addr = server.address();
      const actualPort = typeof addr === 'object' && addr ? addr.port : port;
      resolve({
        server,
        url: `http://${host}:${actualPort}`,
        close: () => server.close(),
      });
    });
  });
}

async function route(req: IncomingMessage, url: URL, app: any): Promise<any> {
  switch (`${req.method} ${url.pathname}`) {

    case 'GET /describe':
      return app.engine.describe();

    case 'GET /inspect':
      return app.inspect();

    case 'GET /event-log':
      return app.engine.getEventLog();

    case 'DELETE /event-log':
      app.engine.clearEventLog();
      return { ok: true };

    case 'POST /execute': {
      const body = await readBody(req);
      const { nodeId, payload } = JSON.parse(body);
      return app.execute(nodeId, payload);
    }

    case 'POST /check': {
      const body = await readBody(req);
      const { yaml } = JSON.parse(body);
      return app.check(yaml);
    }

    default:
      throw new Error(`Unknown route: ${req.method} ${url.pathname}`);
  }
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', chunk => data += chunk);
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}
```

### 3.6 Agent Usage

```bash
# Start the gateway (persists across queries)
npx vict-gateway --grammar grammar.yaml --blueprint blueprint.yaml --port 4321

# Discover the grammar
curl localhost:4321/describe

# Full picture
curl localhost:4321/inspect

# Execute a flow
curl -X POST localhost:4321/execute \
  -H 'Content-Type: application/json' \
  -d '{"nodeId":"msg-input","payload":{"text":"Hello"}}'

# Check a proposed blueprint
curl -X POST localhost:4321/check \
  -H 'Content-Type: application/json' \
  -d '{"yaml":"fusion:\n  pool:\n    - id: test\n      type: input\n      does: test"}'

# Event history
curl localhost:4321/event-log

# Clear event history
curl -X DELETE localhost:4321/event-log
```

### 3.7 Gateway Package

```json
{
  "name": "@vict/gateway",
  "version": "0.1.0",
  "description": "HTTP gateway — exposes a Vict runtime over HTTP for agents and tools",
  "type": "module",
  "bin": {
    "vict-gateway": "./src/cli.ts"
  },
  "main": "src/index.ts",
  "exports": {
    ".": "./src/index.ts"
  },
  "scripts": {
    "test": "node --experimental-vm-modules node_modules/.bin/vitest run"
  },
  "dependencies": {
    "@vict/runtime": "file:../runtime"
  },
  "devDependencies": {
    "typescript": "^5.7.0",
    "vitest": "^3.0.0"
  }
}
```

### 3.8 CLI Entry Point

```typescript
// gateway/src/cli.ts

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { serve } from './gateway.js';

const args = process.argv.slice(2);
let grammarFile = '';
let blueprintFile = '';
let port = 0;

for (let i = 0; i < args.length; i++) {
  if (args[i] === '--grammar' && args[i + 1]) grammarFile = args[++i];
  if (args[i] === '--blueprint' && args[i + 1]) blueprintFile = args[++i];
  if (args[i] === '--port' && args[i + 1]) port = parseInt(args[++i]);
}

if (!grammarFile || !blueprintFile) {
  console.error('Usage: vict-gateway --grammar <file> --blueprint <file> [--port <number>]');
  process.exit(1);
}

const grammarYaml = readFileSync(resolve(grammarFile), 'utf-8');
const blueprintYaml = readFileSync(resolve(blueprintFile), 'utf-8');

const gateway = await serve({ grammarYaml, blueprintYaml, port });
console.log(`Vict gateway listening on ${gateway.url}`);
```

---

## CHANGES BY PACKAGE — SUMMARY

| Package | Files Changed | What |
|---------|--------------|------|
| `@vict/engine` | 5 | Contract gains `validConnections`. 4 new methods: `describe`, `getEventLog`, `clearEventLog`, `check`. 2 new types: `GrammarSchema`, `LoggedEvent`. |
| `@vict/runtime` | 3 | Stores `ParsedGrammar` at boot. 2 new methods: `execute`, `inspect`. 2 new types: `ExecutionResult`, `InspectionResult`. Facade methods: `describe`, `getEngineLog`, `getGrammarLog`, `clearLogs`, `check`. |
| `@vict/gateway` | NEW | 3 files: `gateway.ts`, `cli.ts`, `index.ts`. HTTP bridge. Zero framework deps. |
| `@vict/app-flow` | 0 | No changes. |
| `@vict/cli` | 0 | No changes. |
| `@vict/pi-service` | 0 | No changes. |
| Apps | 0 | No changes. |

---

## VALIDATION RULES

### Engine

| Method | Invariant |
|--------|-----------|
| `describe()` | Never throws. Always returns `GrammarSchema`. Uses only contract fields. |
| `getEventLog()` | Returns copy, not reference. Chronological. Max 500. |
| `clearEventLog()` | Does not affect listeners. |
| `check()` | Real graph unchanged. Same accept/reject as `load()`. Grammar state untouched. |

### Runtime

| Method | Invariant |
|--------|-----------|
| `execute()` | Never throws. Resolves after full flow. Errors captured in result. |
| `inspect()` | Never throws. Never mutates. `typeDetails` only for YAML grammars. |

### Gateway

| Method | Invariant |
|--------|-----------|
| All routes | Return JSON. Errors return `{ error: message }` with 500 status. |
| Unknown routes | Return `{ error: "Unknown route ..." }` with 500 status. |
| `POST /execute` | Body requires `nodeId` and `payload`. |
| `POST /check` | Body requires `yaml`. |

---

## NEW TEST CASES

### Engine Tests (`engine/`)

```
describe('GrammarDefinition contract', () => {
  it('validConnections is part of the contract')
  it('existing grammars satisfy the updated contract')
})

describe('describe()', () => {
  it('returns { id, types, validConnections } from registered grammar')
  it('returns { id: "none" } when no grammar registered')
  it('works with CombinedGrammar — returns merged types and connections')
})

describe('getEventLog()', () => {
  it('returns empty log after construction')
  it('records node-processed events after inject')
  it('records node-error events')
  it('records flow-done events')
  it('records events in chronological order')
  it('caps at 500 events, discarding oldest')
  it('returns a copy, not a reference')
})

describe('clearEventLog()', () => {
  it('clears the log')
  it('does not affect listeners — events still broadcast after clear')
})

describe('check()', () => {
  it('returns success for a valid blueprint')
  it('returns failure for invalid connections')
  it('returns failure for duplicate node IDs')
  it('returns failure for non-existent edge targets')
  it('does not modify the loaded graph — nodeCount and edgeCount unchanged')
  it('does not modify grammar state — pieces and flows unchanged')
  it('accepts same blueprints as load()')
  it('rejects same blueprints as load()')
})
```

### Runtime Tests (`runtime/`)

```
describe('execute()', () => {
  it('returns success for a valid flow')
  it('returns events collected during execution')
  it('returns errors when a node fails')
  it('returns duration > 0')
  it('never throws — errors captured in result')
})

describe('inspect()', () => {
  it('returns grammar schema')
  it('returns typeDetails from parsed grammar')
  it('returns effects from parsed grammar')
  it('returns pieces from grammar')
  it('returns flows from grammar')
  it('returns dataStores from data layer snapshot')
  it('returns eventLog from engine')
})

describe('check()', () => {
  it('validates a proposed blueprint without affecting the running app')
  it('returns errors for invalid YAML')
})

describe('describe()', () => {
  it('returns engine.describe() result')
})
```

### Gateway Tests (`gateway/`)

```
describe('GET /describe', () => {
  it('returns GrammarSchema JSON')
})

describe('GET /inspect', () => {
  it('returns InspectionResult JSON')
})

describe('GET /event-log', () => {
  it('returns LoggedEvent[] JSON')
})

describe('DELETE /event-log', () => {
  it('clears the log and returns { ok: true }')
})

describe('POST /execute', () => {
  it('executes a flow and returns ExecutionResult')
  it('returns 400 for missing nodeId')
})

describe('POST /check', () => {
  it('validates YAML and returns LoadResult')
  it('returns 400 for missing yaml')
})

describe('unknown routes', () => {
  it('returns 500 with error message')
})
```

---

## LAYER IMPACT ASSESSMENT

| Principle | Status |
|-----------|--------|
| Engine core purity | ✅ Zero new dependencies. `describe()` reads contract fields. `getEventLog()` stores data. `check()` validates on temp systems. |
| Grammar contract | ✅ `validConnections` promoted — already exists on every grammar. No grammar code changes. |
| Dumb engine | ✅ Read methods only. No opinions. No intelligence. |
| Runtime stays framework-free | ✅ No `node:` imports in runtime. `gateway` is a separate package. |
| Growth is additive | ✅ 6 new methods across 3 packages. Zero breaking changes. 272 existing tests stay green. |
| The dumb test | ✅ Swap the grammar — everything adapts. Engine doesn't change. |

---

## EXPORTS

```typescript
// engine/src/index.ts — additions
export type {
  GrammarSchema,
  LoggedEvent,
} from './types.js';
```

No existing exports are removed or changed.
