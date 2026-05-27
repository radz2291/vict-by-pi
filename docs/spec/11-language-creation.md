# Vict — Language Creation Guide

A complete guide for designing and implementing new Vict language modules. No code changes to the framework — this document teaches you how to build a language that plugs into the existing engine, grammar, and runtime.

**Prerequisite reading:** `docs/spec/02-principles.md` (the root principle: engine delivers, grammar validates, language processes, app declares).

---

## Section 1: What a Language Is

### Grammar vs Language

**Grammar** = `grammar.yaml`. Pure data. Types, connections, contracts, behaviors, guide. Declares *what exists* — the vocabulary of a domain.

**Language** = grammar + processors. Code that implements `GrammarDefinition` (or `BootableGrammar`) and makes types *do something* when activated. Declares *what happens*.

The grammar is the blueprint. The language module is the factory that builds a running grammar from that blueprint. When the runtime boots an app, it:

1. Reads `grammar.yaml` → `parseGrammar()` → `ParsedGrammar` (data)
2. Feeds `ParsedGrammar` to the language's `createLanguage()` factory
3. Gets back a `GrammarDefinition` (code) that the engine can call

### Directory structure

Every language lives in `lang-<name>/`:

```
lang-<name>/
  grammar.yaml          ← the grammar (required)
  package.json          ← depends on @vict/engine + @vict/grammar only
  tsconfig.json         ← ESM, ES2022

  src/
    grammar.ts          ← LanguageModule class (required)
    processors/          ← one file per type (required)
      <type>.ts
    behaviors.ts        ← optional: built-in behavior implementations
    handler-registry.ts ← optional: named handler lookup
    state.ts            ← optional: reactive store management
    effects.ts          ← optional: pre/wrap/post effect runner
    params.ts           ← optional: expression resolution
    types.ts            ← optional: language-specific interfaces
    index.ts             ← exports

  test/
    <type>.test.ts      ← one test file per processor (required)
    integration.test.ts  ← optional: cross-processor flow tests
```

**Minimum file count: 5** — `grammar.yaml`, `src/grammar.ts`, `src/processors/` (minimum 1), `src/index.ts`, `package.json`.

### Real examples by size

**Minimal — lang-space** (3 types, no delivery, no state):

```
lang-space/src/
  grammar.ts        ← LayoutGrammar class, passthrough processNode
  types.ts          ← Screen, LayoutValidationError
  validators.ts     ← validateEdge, validateGraph
  parser.ts          ← Layout YAML parser
  renderer.ts        ← Tree renderer
  layout-engine.ts   ← Layout resolution
  index.ts
```

Layout types don't use the delivery loop — they form a structural tree, not a data flow. `processNode` returns `{ result, targets: [] }`.

**Focused — lang-ai** (4 types, Pi SDK integration, streaming events):

```
lang-ai/src/
  grammar.ts        ← PiServiceGrammar class, full lifecycle
  service.ts        ← Pi SDK session wrapper
  chat-store.ts     ← Chat message store
  processors/
    chat-input.ts
    agent.ts
    chat-store.ts
    session-control.ts
  types.ts
  index.ts
```

**General-purpose — lang-app** (8 types, handlers, behaviors, effects, state):

```
lang-app/src/
  module.ts         ← AppGrammar class, handler discovery, full lifecycle
  behaviors.ts      ← 7 built-in behaviors
  handler-registry.ts
  state.ts
  effects.ts
  params.ts
  processors/
    source.ts, function.ts, sink.ts, store.ts,
    external.ts, fan.ts, gate.ts, join.ts
  types.ts
  index.ts
```

---

## Section 2: The LanguageModule Contract

### Two interfaces, one reality

Vict has two related interfaces. The one you implement depends on how complex your language is:

**`LanguageModule`** (grammar/src/types.ts) — the factory-level contract:

```ts
interface LanguageModule {
  id: string;                                             // matches grammar.yaml name
  grammar: ParsedGrammar;                                  // parsed grammar data
  processNode(node: EngineNode, payload: any, ctx: any): Promise<ProcessResult>;
  processError(node: EngineNode, error: any): Promise<ErrorResult>;
}
```

**`BootableGrammar`** (engine/src/types.ts) — the engine-level contract with lifecycle hooks:

```ts
interface BootableGrammar extends GrammarDefinition {
  preBoot?(data: GrammarBootData): void;
  boot?(data: GrammarBootData, getOutgoing: (nodeId: string) => EngineEdge[]): Promise<void>;
}

interface GrammarDefinition {
  id: string;
  types: string[];
  validConnections: [string, string][];
  validateEdge(edge: EngineEdge, nodes: EngineNode[]): ValidationResult;
  validateGraph(nodes: EngineNode[], edges: EngineEdge[]): ValidationResult;
  processNode(node: EngineNode, payload: any): Promise<ProcessResult>;
  processError(node: EngineNode, error: any): Promise<ErrorResult>;
  getSchemaData?(): GrammarSchema;
}
```

**In practice, all three existing languages implement `BootableGrammar`.** This gives them:

- `preBoot()` — populate pieces/flows before the engine validates (because validation needs piece data)
- `boot()` — full initialization after the engine loads the graph (because processors need edge access)
- `getSchemaData()` — agent discoverability via `vict brief`

The `LanguageModule` interface is a simpler shape for factory construction. The `createLanguage()` factory receives `LanguageFactoryConfig` and returns `LanguageFactoryResult`, which includes a `GrammarDefinition` (typically a `BootableGrammar` instance).

### The factory pattern

Every language exports a `createLanguage()` function matching the `LanguageFactory` interface:

```ts
interface LanguageFactory {
  (config: LanguageFactoryConfig): Promise<LanguageFactoryResult>;
}

interface LanguageFactoryConfig {
  parsedGrammar: ParsedGrammar;
  parsedBlueprint: ParsedBlueprintData;
  appDir: string;
  blueprintDir: string;
  grammarDir: string;
  config?: Record<string, any>;
  offline?: boolean;
}

interface LanguageFactoryResult {
  grammar: GrammarDefinition;        // typically a BootableGrammar instance
  parsedBlueprint: ParsedBlueprintData;
}
```

The runtime CLI discovers and calls this factory. No hardcoded names — convention does the work.

### ProcessResult

What a processor returns after handling data:

```ts
interface ProcessResult {
  result: any;           // the output data
  targets: Target[];     // where to deliver next
  deliveryMode?: 'sequential' | 'parallel' | 'suspended' | 'collected';
  gateId?: string;       // for suspended mode: which gate suspended
  timeout?: number;      // for suspended mode: seconds until auto-timeout
  expectCount?: number;  // for collected mode: how many signals to wait for
}

interface Target {
  edgeId: string;        // the edge to deliver through
  payload: any;          // the data to deliver
}
```

Defaults: if `deliveryMode` is omitted, sequential delivery is assumed. Most processors return `{ result, targets }` with no delivery mode.

### ErrorResult

What `processError()` returns:

```ts
interface ErrorResult {
  action: 'stop' | 'retry' | 'skip';
  targets?: Target[];    // optional: route error signal to error wires
}
```

Most languages return `{ action: 'stop' }`. lang-app runs error effects before stopping.

### The ctx parameter

This is **not** part of the `GrammarDefinition` interface — the engine calls `processNode(node, payload)` with 2 params. The grammar class builds ctx internally and passes it to individual processor functions:

```ts
// Inside AppGrammar.processNode():
async processNode(node: EngineNode, payload: any): Promise<ProcessResult> {
  const piece = this.pieces.get(node.id);
  if (!piece) {
    const outgoing = this.getOutgoingFn(node.id);
    return { result: payload, targets: outgoing.map(e => ({ edgeId: e.id, payload })) };
  }

  const ctx: ProcessorContext = {                     // ← built here
    pieces: this.pieces,                              // Map<string, AppPiece>
    flows: this.flows,                                // Map<string, AppFlow>
    effects: new Map(),                                // Map<string, AppEffect[]>
    stateManager: this.stateManager,                  // StateManager
    handlerRegistry: this.handlerRegistry,            // HandlerRegistry
    effectRunner: this.effectRunner,                  // EffectRunner
    getOutgoing: this.getOutgoingFn,                  // (id) => EngineEdge[]
    getIncoming: this.getIncomingFn,                   // (id) => EngineEdge[]
    emitEvent: (event) => this.emitEvent(event),      // event emitter
    executionFlow: this.executionFlow,                // string | null
  };

  switch (piece.type) {
    case 'source':   return processInput(node, payload, ctx);
    case 'function': return processFunction(node, payload, ctx);
    // ...
  }
}
```

Your language decides what ctx contains. Common fields:

| Field | What it provides | Used by |
|---|---|---|
| `ctx.pieces` | Map of piece data (id, type, properties, does) | All processors — lookup piece config |
| `ctx.getOutgoing(id)` | Edges leaving a piece | All processors — build targets |
| `ctx.getIncoming(id)` | Edges arriving at a piece | Join, store — count expected signals |
| `ctx.handlerRegistry` | Named handler lookup | Function — resolve handler by name |
| `ctx.stateManager` | Store read/write | Store — persist and retrieve state |
| `ctx.emitEvent(event)` | Emit grammar-specific events | All — lifecycle events |
| `ctx.executionFlow` | Current flow name | Function — scope connections |

---

## Section 3: grammar.yaml Format

### Full grammar structure

```yaml
grammar:
  name: my-language      # Required. Must be unique across ALL loaded languages.

  types:                 # Required. At least one type.
    - name: ...          # Required. Unique within this language.
      description: ...   # Recommended. Shown to agents via brief().
      connectsTo: [...]  # Required. Which types this can send data to.
      properties: [...]  # Optional. Type-specific configuration.
      processor: ...     # Optional. Hint for which processor handles this type.
      outputFormat: ...   # Optional. Describes output shape for agents.

  effects: [...]         # Optional. Pre/wrap/post processing hooks.
  contracts: [...]       # Optional. Named data shapes for validation.
  behaviors: [...]       # Optional. Built-in behavior definitions.
  guide:                 # Optional. Agent-facing documentation.
    procedures: ...
    rules: ...
    edge-properties: ...
```

### Types section (required)

Each type declares its identity and connections:

```yaml
types:
  - name: source
    description: Entry point for user actions. Triggers flows when fired.
    connectsTo: [function, fan, gate]
    properties:
      - name: kind
        description: Source variant
        values: [tap, text, toggle, submit]
      - name: field
        description: The payload key this source provides
      - name: goesTo
        description: Screen ID for pure navigation
    processor: source
```

**`connectsTo`** defines *outgoing* connections — which types this one can send data to. Connections are directional: `source → function` means source can flow to function, not the reverse.

**`properties`** with `values` are constrained options. Without `values`, the field is free-form.

**`type: composition`** marks a property as compositional (contains child IDs), like `function.contains`.

**`type: map`** marks a property as key-value pairs, like `function.params` or `external.config`.

**`processor`** is an optional hint. Not used by the engine — it's for language implementors to map type names to processor functions.

**`outputFormat`** is documentation for agents. Not validated — purely informational. Example from fan:

```yaml
outputFormat: "Each element is wrapped as {[as]: element, __fanIndex: number, __fanTotal: number}"
```

### Effects section (optional)

```yaml
effects:
  - name: auth
    phase: pre
    description: Authorization check
  - name: loading
    phase: wrap
    description: Loading state during execution
  - name: error
    phase: post
    description: Error handling
```

Three phases: `pre` (before processing), `wrap` (around processing), `post` (after processing). Effects are declared in grammar.yaml and implemented as handler files in the app directory.

### Contracts section (optional)

Named data shapes for validation at runtime:

```yaml
contracts:
  - name: error-signal
    fields:
      - name: pieceId
        type: string
        required: true
      - name: error
        type: string
        required: true
      - name: payload
        type: object
        required: true
      - name: timestamp
        type: string
        required: true
```

Field types: `string`, `number`, `boolean`, `object`, `array`. Use `values` for enum constraints. Use `of` for array element types.

### Behaviors section (optional)

Built-in operations that function pieces can declare instead of custom handlers:

```yaml
behaviors:
  - name: map
    description: "Transform payload fields: map input to output"
    fields:
      - name: mapping
        type: object
        required: true
        description: "Key-value pairs mapping output field names to {{inputField}} templates"
  - name: call
    description: "Make an HTTP request to an external service"
    body: "Incoming payload is forwarded as the request body automatically"
    fields:
      - name: url
        type: string
        required: true
        description: "The URL to call"
```

The `body` field is prose documentation (not code). It explains details that the `description` doesn't cover.

### Guide section (optional)

Agent-facing procedures, rules, and edge-property documentation:

```yaml
guide:
  procedures:
    add-handler:
      steps:
        - "Create <app-dir>/handlers/[name].ts"
        - "Export default async function(input, ctx)"
        - "Return value must match piece's output contract"
      pitfalls:
        - "Filename must match properties.handler value"
        - "Handler files are discovered at boot — restart after adding or editing"
    resume-gate:
      steps:
        - "Execute the flow normally — it will suspend at the gate"
        - "POST /resume/<gateId> with { payload, condition }"
      pitfalls:
        - "The condition field is required"
  rules:
    - "One verb per behavior. Multiple steps = write a handler."
    - "Error paths are optional. No error wire = flow stops on error."
  edge-properties:
    error:
      type: boolean
      values: [true]
      description: "Marks this wire as an error path"
      example:
        from: run-search
        to: log-error
        error: true
    on:
      type: string
      description: "Makes this wire conditional"
```

### What happens if sections are missing

| Missing | Effect |
|---|---|
| `name` | Parse error. Language won't load. |
| `types` | Parse error. Language won't load. |
| `description` on a type | Agents see empty description. Works but less useful. |
| `connectsTo` on a type | Defaults to `[]`. Type can't connect to anything. |
| `effects` | No effect hooks. Handlers always execute directly. |
| `contracts` | No contract validation. Handlers can return any shape. |
| `behaviors` | No built-in behaviors. Everything needs custom handlers. |
| `guide` | No procedures or rules for agents. |
| `properties` on a type | Type has no configuration. Still works for passthrough types. |

---

## Section 4: Designing Types

### How to discover types from a domain

1. **What are the nouns?** Tables, queries, orders, signals, positions, devices, messages. These are type candidates. Each noun represents something that has a distinct role in the flow.

2. **What are the verbs?** Create, transform, filter, route, store, notify. These become behaviors or handlers — they operate *inside* function-type pieces, not as separate types. "Transform" is not a type — it's what a function does.

3. **What are the lifecycle stages?** Input → processing → output → storage. Each stage with a distinct delivery pattern or transformation is a type candidate. A source receives external input. A store persists state. A sink renders output. These are different roles, not the same role with different configs.

4. **What are the delivery patterns?** Sequential (default), parallel (fan), waiting (gate), collecting (join). If your domain needs fan-out or gate-wait, those become types — because the engine handles delivery differently for each.

### What makes a good type

From lang-app, every type is distinct because:

- **source** — entry point, no inbound logic, triggers flows. Distinct role: data enters the graph.
- **function** — transforms data via handlers or behaviors. Distinct role: the workhorse.
- **sink** — terminal, no outbound logic, renders data. Distinct role: data exits the graph.
- **store** — holds state, cross-scope readable. Distinct role: persistence with reactive reads.
- **fan** — splits arrays for parallel processing. Distinct role: changes delivery mode to parallel.
- **join** — collects parallel outputs. Distinct role: changes delivery mode to collected.
- **gate** — suspends until external event. Distinct role: changes delivery mode to suspended.
- **external** — outgoing gateway. Distinct role: side effects to outside systems.

Each type has a distinct **transformation** (what it does to data), a distinct **delivery pattern** (how results flow out), or a distinct **lifecycle** (entry/exit/intermediate). If two types differ only in configuration, they should be one type with properties.

### What makes a bad type

- **Configuration variants.** `text-source` and `button-source` are the same type (source) with a `kind` property. Don't create separate types for what properties express.

- **Missing behavior workaround.** If you need a type called "router" that just branches on a field value, you don't need a new type — the `route` behavior on a function piece does this. The language already provides the behavior.

- **Duplicate with different naming.** `task` and `action` doing the same thing as `function` is type explosion. Unify them.

- **Thin wrapper.** A type whose processor is just `{ result: payload, targets: buildTargets(id, payload, ctx) }` — a passthrough — is a type that doesn't justify itself. Lang-space uses passthrough processors because layout types form a tree, not a flow. That's a valid reason. A data-flow passthrough is not.

### How many types

| Count | Signal | Example |
|---|---|---|
| 1–2 | Domain probably doesn't need a separate language. Use existing types. | — |
| 3–5 | Focused domain. Good for specific integrations. | lang-space (3), lang-ai (4) |
| 6–10 | General-purpose language for a broad domain. | lang-app (8) |
| 11+ | Likely too granular. Merge types or use properties. | — |

Fewer than 3 suggests the domain might not have enough distinct roles to justify a language. More than 10 suggests types are separating what properties should combine.

### Connection design rules

1. **Every type connects to at least one other type** (except sinks/terminals). A type with empty `connectsTo` is a dead end. That's intentional for sinks. For non-terminals, it means data enters and never leaves.

2. **Connections are directional.** `connectsTo: [function]` means "this type can send data to function." The reverse isn't implied.

3. **Self-connections are valid.** `function.connectsTo: [function]` enables chaining — one function's output feeds another. `session-control.connectsTo: [session-control]` enables consecutive control commands.

4. **The `connectsTo` list is per-type, not per-direction.** If `source` connects to `function`, and `function` should be able to connect back to `source`, both must list each other:
   ```yaml
   source:
     connectsTo: [function]
   function:
     connectsTo: [source, function, sink, ...]
   ```

5. **Cross-language connections are NOT in grammar.yaml.** They're declared in `app.yaml` via `cross-connections`. The runtime merges them. Two grammars never reference each other. **Wires between types in different languages are rejected** unless the specific type pair is listed in `cross-connections`. You must restart the server after updating `cross-connections`.

### Common type patterns

| Pattern | Types | Flow |
|---|---|---|
| **Pipeline** | source → function → sink | Input → transform → output |
| **Stateful** | source → function → store → function | Input → process → persist → read back |
| **Fan-out** | source → fan → function → join → sink | Input → split → parallel → collect → output |
| **Gate** | source → function → gate → function | Input → prepare → wait → continue |
| **Error handling** | function → function (error: true) | Processing → catch failure → handle |

---

## Section 5: Designing Contracts

### When to use contracts

Use contracts when:
- Data flowing between types has a **specific, stable shape** — every piece of this type produces the same fields
- Output **validation matters** — a handler must produce the right shape, and wrong output is a real error, not noise
- Agents need to understand **what data flows** through a wire to build correct blueprints

lang-app uses one contract: `error-signal`. This is because most function pieces produce domain-specific output (every handler returns something different). The one stable shape is the error signal — it always has `pieceId`, `error`, `payload`, and `timestamp`.

### When NOT to use contracts

Skip contracts when:
- Data is **free-form** or varies widely between pieces (most handler outputs)
- Every piece produces a **different shape** — validation would produce false positives on normal variation
- The language is **prototyping** — add contracts later when patterns stabilize

### Field design rules

- **Required fields** for what consumers absolutely need. If a field is in the contract, it should be there every time.
- **Optional fields** for what might be present. Mark with `required: false`.
- **Values constraints** when the field has a known set of options. Example: `values: [succeeded, failed, pending]`.
- **Keep contracts small** — 3–7 fields. A contract with 15 fields suggests the type is doing too much. Split the type.

### Contract enforcement

Contracts are validated at runtime in the function processor. The enforcement pattern:

```ts
function enforceOutputContract(nodeId, piece, result, ctx) {
  const contractName = piece.output;
  if (!contractName) return;

  const contract = ctx.contracts.get(contractName);
  if (!contract) return;

  const validation = shapeChecker.validate(result, contractShape);
  if (!validation.valid) {
    throw new Error(`Handler "${handlerName}" on "${nodeId}" violated output contract "${contractName}"`);
  }
}
```

Pieces declare contracts in blueprint YAML:

```yaml
- id: run-search
  type: function
  output: search-results    # ← the contract name
```

---

## Section 6: Choosing Delivery Modes

Four modes available. The engine handles delivery — your processor just declares which mode:

| Mode | When to use | Processor returns | Engine behavior |
|---|---|---|---|
| **sequential** | Default. One target at a time. Most processing. | `{ result, targets }` | Delivers to each target in order. |
| **parallel** | Split across an array, process all simultaneously. | `{ result, targets, deliveryMode: 'parallel' }` | All targets start immediately. |
| **suspended** | Wait for external event or timeout. | `{ result, targets, deliveryMode: 'suspended', gateId, timeout }` | Registers gate, starts timer. Blocks until resumed. |
| **collected** | Accumulate N signals, emit when all arrive. | `{ result, targets, deliveryMode: 'collected', expectCount }` | Buffers signals. Emits merged result when count reached. |

Most types use sequential (the default). Only introduce other modes when the domain genuinely needs them.

### Real examples

**Sequential (source — lang-app):**

```ts
// Simple: build targets from outgoing edges and deliver
const outgoing = ctx.getOutgoing(node.id);
const targets = outgoing.map(edge => ({ edgeId: edge.id, payload }));
return { result: payload, targets };
```

**Parallel (fan — lang-app):**

```ts
// Split array into one target per item per edge
const targets = [];
for (let i = 0; i < items.length; i++) {
  for (const edge of outgoing) {
    targets.push({
      edgeId: edge.id,
      payload: { ...rest, [asName]: items[i], __fanIndex: i, __fanTotal: totalItems },
    });
  }
}
return { result: payload, targets, deliveryMode: 'parallel' };
```

**Suspended (gate — lang-app):**

```ts
// Register gate and wait — delivery happens when resumed
return {
  result: payload,
  targets: outgoing.map(edge => ({ edgeId: edge.id, payload })),
  deliveryMode: 'suspended',
  gateId: node.id,
  timeout: piece.properties?.timeout ?? undefined,
};
```

**Collected (join — lang-app):**

```ts
// Declare how many signals to collect, then pass through when merged
return {
  result: payload,
  targets: [],
  deliveryMode: 'collected',
  expectCount: explicitCount ?? fanTotal ?? incoming.length,
};
```

---

## Section 7: Implementing Processors

### Basic processor pattern

Every processor follows the same skeleton:

```ts
// processors/my-type.ts
import type { EngineNode, ProcessResult } from '@vict/engine';
import type { ProcessorContext } from '../types.js';

export async function processMyType(
  node: EngineNode,
  payload: any,
  ctx: ProcessorContext
): Promise<ProcessResult> {
  // 1. Look up piece data
  const piece = ctx.pieces.get(node.id);
  if (!piece) return { result: payload, targets: [] };

  // 2. Get configuration from piece properties
  const config = piece.properties;

  // 3. Do the work
  const result = transformPayload(payload, config);

  // 4. Build targets (where to deliver next)
  const targets = buildTargets(node.id, result, ctx);

  return { result, targets };
}
```

**Rule: always handle the missing piece case.** If `ctx.pieces.get(node.id)` returns undefined, return `{ result: payload, targets: [] }`. This handles live editing scenarios where a node exists in the engine but piece data hasn't synced yet.

### The buildTargets helper

Every processor that delivers to outgoing edges needs this pattern:

```ts
function buildTargets(
  pieceId: string,
  result: any,
  ctx: ProcessorContext
): Target[] {
  const outgoing = ctx.getOutgoing(pieceId);
  return outgoing.map(edge => ({
    edgeId: edge.id,
    payload: result,
  }));
}
```

lang-app's function processor adds branch filtering and error wire skipping:

```ts
function buildTargets(nodeId: string, result: any, ctx: ProcessorContext): Target[] {
  const outgoing = ctx.getOutgoing(nodeId);
  const targets = [];

  for (const edge of outgoing) {
    // Skip error wires for normal delivery
    if (edge.properties?.error) continue;
    // Branch filter: only deliver if condition matches
    if (edge.properties?.on && edge.properties.on !== branch) continue;
    targets.push({ edgeId: edge.id, payload: data });
  }

  return targets;
}
```

Your buildTargets can be simpler if your language doesn't use branches or error wires.

### Error handling pattern

Wrap the work in try/catch. Route errors to error wires if they exist:

```ts
try {
  const result = await doWork(payload, config);
  return { result, targets: buildTargets(node.id, result, ctx) };
} catch (err) {
  // Check for error wires
  const errorWires = ctx.getOutgoing(nodeId).filter(
    e => e.properties?.error === true || e.properties?.error === 'true'
  );

  if (errorWires.length > 0) {
    // Build error signal matching the error-signal contract
    const errorSignal = {
      pieceId: nodeId,
      error: err instanceof Error ? err.message : String(err),
      payload,
      timestamp: new Date().toISOString(),
    };
    return {
      result: errorSignal,
      targets: errorWires.map(w => ({ edgeId: w.id, payload: errorSignal })),
    };
  }

  // No error wire → flow stops
  throw err;
}
```

**Rule: error wires are declared in the blueprint with `error: true`.** They're edge properties, not type properties. The processor checks for them via `edge.properties?.error`.

### Conditional routing pattern

Gates use `edge.properties.on` to filter which branch fires after resume:

```ts
// In gate processor
return {
  result: payload,
  targets: outgoing.map(edge => ({ edgeId: edge.id, payload })),
  deliveryMode: 'suspended',
  gateId: node.id,
};

// When resumed with condition: 'responded'
// The engine only fires edges where edge.properties.on === 'responded'
```

The route behavior in lang-app does the same thing synchronously — the handler returns `{ branch: 'billing', data: {...} }` and the buildTargets function filters by `edge.properties.on`.

---

## Section 8: Wiring grammar.ts

### Class-based pattern (all existing languages)

```ts
// src/grammar.ts
import { readFileSync } from 'fs';
import { parseGrammar } from '@vict/grammar';
import type {
  GrammarDefinition, EngineNode, EngineEdge, ProcessResult,
  ErrorResult, ValidationResult, BootableGrammar, GrammarBootData,
} from '@vict/engine';
import { validateEdge, validateGraph } from '@vict/grammar';
import { processTypeA } from './processors/type-a.js';
import { processTypeB } from './processors/type-b.js';

const grammarYaml = readFileSync(new URL('../grammar.yaml', import.meta.url), 'utf-8');
const grammarData = parseGrammar(grammarYaml);

export class MyLanguageGrammar implements BootableGrammar {
  readonly id = 'my-language';
  readonly types = grammarData.types.map(t => t.name);
  readonly validConnections = grammarData.validConnections;

  // State populated during boot
  pieces = new Map<string, MyPiece>();
  flows = new Map<string, MyFlow>();
  private getOutgoingFn: (nodeId: string) => EngineEdge[] = () => [];

  // BootableGrammar lifecycle

  preBoot(data: GrammarBootData): void {
    for (const piece of (data.pieces ?? [])) {
      this.pieces.set(piece.id, piece);
    }
    for (const flow of (data.flows ?? [])) {
      this.flows.set(flow.name, flow);
    }
  }

  async boot(data: GrammarBootData, getOutgoing: (nodeId: string) => EngineEdge[]): Promise<void> {
    // Clear and reload (supports re-boot)
    this.pieces.clear();
    this.flows.clear();

    for (const piece of (data.pieces ?? [])) {
      this.pieces.set(piece.id, piece);
    }
    for (const flow of (data.flows ?? [])) {
      this.flows.set(flow.name, flow);
    }

    // Store edge lookup for processors
    this.getOutgoingFn = getOutgoing;
  }

  // GrammarDefinition implementation

  validateEdge(edge: EngineEdge, nodes: EngineNode[]): ValidationResult {
    return validateEdge(edge, nodes, (id) => this.pieces.get(id), this.validConnections);
  }

  validateGraph(nodes: EngineNode[], edges: EngineEdge[]): ValidationResult {
    return validateGraph(nodes, edges, (id) => this.pieces.get(id), this.validConnections, this.types);
  }

  async processNode(node: EngineNode, payload: any): Promise<ProcessResult> {
    const piece = this.pieces.get(node.id);
    if (!piece) {
      const outgoing = this.getOutgoingFn(node.id);
      return { result: payload, targets: outgoing.map(e => ({ edgeId: e.id, payload })) };
    }

    const ctx = {                    // ← build ctx here
      pieces: this.pieces,
      flows: this.flows,
      getOutgoing: this.getOutgoingFn,
      emitEvent: (e) => this.emitEvent(e),
    };

    switch (piece.type) {
      case 'type-a':  return processTypeA(node, payload, ctx);
      case 'type-b':  return processTypeB(node, payload, ctx);
      default:        return { result: payload, targets: this.getOutgoingFn(node.id).map(e => ({ edgeId: e.id, payload })) };
    }
  }

  async processError(node: EngineNode, error: any): Promise<ErrorResult> {
    return { action: 'stop' };
  }
}
```

### Factory function (for runtime CLI)

```ts
// At the bottom of grammar.ts (or in a separate module.ts)
import type { LanguageFactoryConfig, LanguageFactoryResult } from '@vict/grammar';

export async function createLanguage(config: LanguageFactoryConfig): Promise<LanguageFactoryResult> {
  const { parsedBlueprint } = config;

  const grammar = new MyLanguageGrammar();

  return { grammar, parsedBlueprint };
}
```

The runtime CLI calls `createLanguage()` with the parsed grammar and blueprint data. The grammar's `preBoot()` and `boot()` are called by the runtime's boot sequence (see boot.ts).

### Module discovery — how the runtime finds your language

The runtime CLI uses a convention-based resolution algorithm to find and load your `createLanguage()` function. You don't register anything — the right naming makes it work.

**Resolution algorithm** (in `runtime/src/cli.ts`):

1. Determine the package name from the `id` field in app.yaml's grammars entry. Note: this `id` is different from `grammar.yaml`'s `name` field. The `id` in app.yaml is for wiring and module discovery. The `name` in grammar.yaml is what shows up in `vict languages`. Example: `id: app` in app.yaml → `name: ara-app` in grammar.yaml → `vict languages` shows `ara-app`.
   - If `package:` is specified in the grammar entry, use that exact package name.
   - Otherwise, map `grammar.id` to `@vict/lang-{id}`.
   - Known aliases: `'ara-app'` → `@vict/lang-app`, `'pi-chat'` → `@vict/lang-ai`.
2. Try `import(packageName)` — resolves via Node.js module resolution (checks `node_modules`, `file:` links in package.json).
3. If that fails, fall back to `join(appDir, '..', pkgDirName, 'src', 'index.ts')` — resolves the source file directly relative to the app directory.

**The factory must be a named export** called `createLanguage`, not a default export:

```ts
// src/index.ts
export { createLanguage } from './grammar.js';
```

**Example resolution for a grammar with `id: supabase`:**
- Package name: `@vict/lang-supabase`
- First try: `import('@vict/lang-supabase')` → resolves via `file:../lang-supabase` link in app's `node_modules`
- Fallback: `<appDir>/../lang-supabase/src/index.ts`

### Optional dependencies

When your language integrates with an external service (database, API, SDK), the dependency may not be installed in every consumer's project. Use this pattern to handle it gracefully:

**1. Declare as optional in package.json:**

```json
{
  "peerDependencies": {
    "@supabase/supabase-js": "^2.x"
  },
  "peerDependenciesMeta": {
    "@supabase/supabase-js": { "optional": true }
  }
}
```

**2. Dynamic import with fallback:**

```ts
// src/client.ts
export async function createClient(config: ClientConfig): Promise<ClientResult> {
  // Try config first, then environment variables
  const url = config.url || process.env.SUPABASE_URL;
  const key = config.key || process.env.SUPABASE_ANON_KEY;

  if (!url || !key) {
    return { client: null, offline: true };
  }

  try {
    // @ts-expect-error — optional dependency, may not be installed
    const { createClient } = await import('@supabase/supabase-js');
    const client = createClient(url, key);
    return { client, offline: false };
  } catch {
    // Package not installed — fall back to offline
    return { client: null, offline: true };
  }
}
```

**3. Check offline mode in processors:**

```ts
// In each processor:
if (ctx.offline) {
  return { result: { data: [], count: 0, offline: true }, targets };
}
```

**Key points:**
- Use `peerDependencies` + `peerDependenciesMeta.optional: true`, not `optionalDependencies` — this makes the consumer choose whether to install it.
- Use `@ts-expect-error` on the dynamic import to suppress TypeScript errors when the package isn't installed.
- Always provide an offline fallback so the language module can be imported and tested without the real dependency.
- The `LanguageFactoryConfig.offline` flag tells your factory whether to attempt the real connection.
- Reference implementation: `lang-supabase/src/client.ts`.

**Environment variables and `.env` loading:**

The runtime CLI automatically loads `.env` files from the app directory at boot (you'll see `injected env (N) from <dir>/.env` in the server output). Language modules can use this for credentials and configuration without requiring app.yaml config:

```ts
// Priority: config (app.yaml) > environment variables > offline
const url = config.url || process.env.MY_SERVICE_URL;
const key = config.key || process.env.MY_SERVICE_KEY;
```

**Priority order for credentials:**
1. `config` — explicit values in app.yaml's `grammars[].config`
2. `process.env` — environment variables, loaded from `.env` in the app directory
3. Offline mode — return mock data, no external calls

Document the expected environment variable names in your grammar.yaml guide so agents know what to set. Example from lang-supabase:

```yaml
# In guide procedures:
steps:
  - "Set environment variables MY_SERVICE_URL and MY_SERVICE_KEY in the app directory's .env file"
  - "Or provide config in app.yaml under grammars[].config"
pitfalls:
  - "Config in app.yaml takes priority over environment variables."
  - "Never commit secrets to git. Use environment variables or .env files."
```

### Key rules

1. **Every type in grammar.yaml MUST have a case in the switch.** Missing a case means that type's pieces silently passthrough.

2. **The `id` MUST match `grammar.yaml` name field exactly.** Mismatch = type ownership errors in multi-language apps.

3. **`processError` can default to `{ action: 'stop' }`** for simple languages. Only add error routing if your types have error wires.

4. **Dependencies: only `@vict/engine` and `@vict/grammar`.** Never import `@vict/runtime` (runtime imports languages, not the reverse). Never import other language modules.

5. **Read grammar.yaml with `readFileSync(new URL('../grammar.yaml', import.meta.url))`.** This works regardless of CWD and is the pattern all existing languages use.

6. **Use `validateEdge` and `validateGraph` from `@vict/grammar`.** Don't reimplement validation — these functions check type compatibility and graph structure using your `validConnections` and `types`.

7. **The `default` case should return `{ result: payload, targets: [...] }`.** It's not an error — it handles live-edited nodes whose type the grammar hasn't seen yet.

### Boot sequence (what the runtime does)

Understanding the boot sequence prevents mistakes:

```
1. runtime calls createLanguage(config)         → your factory returns { grammar, parsedBlueprint }
2. runtime calls grammar.preBoot(data)          → populate pieces/flows for validation
3. runtime creates engine, calls engine.registerGrammar(grammar)
4. runtime calls engine.load(blueprint)         → engine validates, builds graph
5. runtime calls grammar.boot(data, getOutgoing)→ full initialization with edge access
6. AppInstance is ready                         → inject, execute, inspect, edit
```

**Critical:** `preBoot()` runs before `engine.load()`. The engine validates edges against your `validConnections`, so pieces must be populated in `preBoot()` so validation can look up node types.

**Critical:** `boot()` runs after `engine.load()`. This is when you get edge access (`getOutgoing`). Your processors call this function via `ctx.getOutgoing`.

**Critical:** The runtime passes the same `GrammarBootData` to both `preBoot()` and `boot()`. If your `boot()` method clears state first (as the example above shows with `this.pieces.clear()`), you MUST re-populate pieces and flows from the `data` parameter. Passing `pieces: []` to `boot()` wipes everything `preBoot()` set up. This is intentional — `boot()` supports re-boot scenarios where state needs to be rebuilt.

---

## Section 9: Test Patterns

### Per-processor tests (minimum)

| Test type | What it verifies | Example |
|---|---|---|
| Happy path | Valid input → expected output + targets | Source with valid payload delivers to outgoing edges |
| Error path | Bad input → error signal or thrown error | Function with missing handler throws |
| Edge case | Empty payload, missing properties, unexpected data | Fan with empty array returns empty targets |

### Test count guide

| Language complexity | Tests per type | Total (for 5 types) |
|---|---|---|
| Simple (passthrough, routing) | 3–5 | 15–25 |
| Medium (transforms, handlers) | 8–15 | 40–75 |
| Complex (state, delivery modes) | 15–25 | 75–125 |

**Existing examples:**
- lang-app: 175 tests for 8 types (avg ~22/type) — complex: handlers, behaviors, effects, contracts, stores, fan/join/gate
- lang-ai: 28 tests for 4 types (avg ~7/type) — focused: chat integration, session management
- lang-space: 52 tests for 3 types (avg ~17/type) — medium: parsing and validation

**Minimum: 5 tests per type. Target: 10–20 for production languages.**

### Test template

```ts
import { describe, it, expect } from 'vitest';
import { processMyType } from './my-type.js';

function mockCtx(overrides = {}) {
  const pieces = overrides.pieces ?? new Map();
  const edges = overrides.edges ?? [];
  const getOutgoing = (id) => edges.filter(e => e.from === id);

  return {
    pieces,
    getOutgoing,
    getIncoming: (id) => edges.filter(e => e.to === id),
    emitEvent: () => {},
    executionFlow: null,
    ...overrides,
  };
}

describe('my-type processor', () => {
  it('processes valid input and returns targets', async () => {
    const pieces = new Map([['test', { id: 'test', type: 'my-type', properties: { field: 'value' } }]]);
    const edges = [{ id: 'e1', from: 'test', to: 'next', properties: {} }];
    const ctx = mockCtx({ pieces, edges });

    const result = await processMyType(
      { id: 'test', type: 'my-type', properties: {} },
      { input: 'data' },
      ctx
    );

    expect(result.result).toBeDefined();
    expect(result.targets).toHaveLength(1);
    expect(result.targets[0].edgeId).toBe('e1');
  });

  it('handles missing piece data gracefully', async () => {
    const ctx = mockCtx({ pieces: new Map() });
    const result = await processMyType(
      { id: 'unknown', type: 'my-type', properties: {} },
      {},
      ctx
    );
    expect(result.result).toBeDefined();
    expect(result.targets).toHaveLength(0);
  });

  it('routes errors to error wires when present', async () => {
    const edges = [
      { id: 'e1', from: 'test', to: 'next', properties: {} },
      { id: 'e2', from: 'test', to: 'error-handler', properties: { error: true } },
    ];
    const ctx = mockCtx({ pieces: new Map([['test', { id: 'test', type: 'my-type' }]]), edges });

    // Assuming your processor can throw
    // Either mock a failing handler or test error routing directly
  });
});
```

### Integration test pattern

Test 2–3 connected pieces in sequence:

```ts
it('flows from source through function to sink', async () => {
  // Create the grammar with pieces
  const grammar = new MyLanguageGrammar();
  grammar.preBoot({ pieces: [...], flows: [...] });

  // Process source
  const sourceResult = await grammar.processNode(
    { id: 's1', type: 'source', properties: {} },
    { text: 'hello' }
  );

  // Verify source produces targets for function
  expect(sourceResult.targets).toHaveLength(1);

  // Process function with source's output
  const functionResult = await grammar.processNode(
    { id: 'f1', type: 'function', properties: { handler: 'my-handler' } },
    sourceResult.result
  );

  // Verify final output
  expect(functionResult.result).toMatchObject({ expected: 'shape' });
});
```

---

## Section 10: Validation Checklist

Before a language module is "done," verify every item:

### Grammar and wiring

- [ ] `grammar.yaml` parses without errors (run `parseGrammar()` on it)
- [ ] Every type in grammar.yaml has a processor file in `src/processors/`
- [ ] `src/grammar.ts` wires every type in the switch statement
- [ ] The `id` in grammar.ts matches the `name` field in grammar.yaml
- [ ] `validConnections` are derived from `grammar.yaml` type.connectsTo (not hardcoded)

### Dependencies

- [ ] `package.json` depends only on `@vict/engine` and `@vict/grammar`
- [ ] No imports from `@vict/runtime` (runtime imports languages, not the reverse)
- [ ] No imports from other language modules (sibling, not parent-child)
- [ ] `@vict/grammar` is the ONLY shared import between language modules

### Type names

- [ ] Type names don't collide with existing languages (check with `vict language-validate` or `vict languages`)
- [ ] Type names are lowercase-hyphenated (e.g., `chat-input`, not `chatInput` or `ChatInput`)

### Testing

- [ ] At least 5 tests per type pass (`npm test`)
- [ ] A simple flow through 2–3 pieces executes successfully (integration test)
- [ ] Error paths are tested (missing piece, bad input, error wires)
- [ ] Edge cases tested (empty payload, missing properties)

### Runtime

- [ ] `vict brief` shows the language's types correctly when loaded
- [ ] `vict execute` runs a flow end-to-end using the new language
- [ ] `vict language-validate` passes with no errors (`--yaml` takes inline YAML content, not a file path: `--yaml "$(cat grammar.yaml)"`)
- [ ] `POST /language/validate` endpoint accepts the grammar.yaml

### Multi-language

- [ ] If used in a multi-language app, no type name collisions with other languages
- [ ] Cross-language connections are declared in `app.yaml`, not in grammar.yaml
- [ ] The language's `preBoot()` and `boot()` work correctly with the multi-language boot sequence

---

## Section 11: Multi-Language App Configuration (app.yaml)

When your language is used alongside other languages in a multi-language app, everything is configured through `app.yaml`. This file tells the runtime which languages to load, how their types can connect, and how to wire pieces across language boundaries.

### Minimal app.yaml

```yaml
app:
  name: My Multi-Language App

grammars:
  - id: app
    file: ../lang-app/grammar.yaml
    config:
      handlers: ./handlers/*.ts
  - id: my-lang
    file: ../lang-my-lang/grammar.yaml
    # config: ← optional, passed to createLanguage() as config parameter

cross-connections:
  - from: app.source
    to: my-lang.my-type
  - from: my-lang.my-type
    to: app.sink

blueprints:
  - grammar: app
    file: blueprint.yaml
  - grammar: my-lang
    file: my-lang-blueprint.yaml
```

### Keys explained

| Key | Required | What it does |
|---|---|---|
| `app.name` | Yes | Human-readable app name |
| `grammars` | Yes | Array of language entries |
| `grammars[].id` | Yes | Identifier used for module discovery and cross-connections. This is NOT the name shown by `vict languages` — that comes from `grammar.yaml`'s `name` field. These are two different identifiers: `id` is for wiring (app.yaml), `name` is for display (grammar.yaml). |
| `grammars[].file` | Yes* | Path to the language's `grammar.yaml`. Resolved relative to the app directory. *If omitted, falls back to `../lang-{id}/grammar.yaml`. |
| `grammars[].config` | No | Arbitrary config passed to `createLanguage()` as the `config` parameter. Language-specific. |
| `grammars[].package` | No | Override the npm package name for module discovery. Default: `@vict/lang-{id}`. |
| `cross-connections` | No | Allowed type pairs between languages. Format: `{from}: grammarId.type` → `{to}: grammarId.type`. |
| `cross-flows` | No | Actual wires between specific pieces across languages. See below. |
| `blueprints` | Yes | One blueprint file per grammar. Even if empty, the file must exist. |
| `blueprints[].grammar` | Yes | The grammar `id` this blueprint belongs to (not the package name). |
| `blueprints[].file` | Yes | Path to the blueprint YAML. Resolved relative to the app directory. |

### Cross-connections

Cross-connections declare **which type pairs are valid** between languages. Without them, the engine rejects any wire between types in different languages.

```yaml
cross-connections:
  - from: app.source        # grammarId.type
    to: my-lang.query       # grammarId.type
  - from: my-lang.query
    to: app.sink
```

**You must restart the server** after adding or changing cross-connections. They're loaded at boot time.

### Cross-flows

Cross-flows define **actual wires between specific pieces** across languages. They go in `app.yaml`, not in blueprint `flows:`.

```yaml
cross-flows:
  - name: my-cross-flow         # Required. Unique name for this flow group.
    connections:
      - from: my-source          # Bare piece ID (not grammar-prefixed)
        to: my-query             # Bare piece ID
      - from: my-query
        to: my-sink
        on: INSERT               # Optional: conditional routing
      - from: my-query
        to: error-handler
        error: true              # Optional: error wire
```

**Key points:**
- Connections use **bare piece IDs** (e.g., `my-query`), not grammar-prefixed IDs (e.g., `my-lang/my-query`).
- Each cross-flow requires a unique `name` and a `connections` array.
- The `on` and `error` edge properties work the same as in blueprint flows.

### Blueprint files

Every grammar in a multi-language app needs its own blueprint file, even if it has no pieces:

```yaml
# Empty blueprint — valid, just no pieces
app:
  name: My Lang

pieces: []
flows: []
effects: []
```

If a blueprint file is missing, the server will fail to boot with "Blueprint file not found."

### Common pitfalls

- **Wrong key names:** Use `grammars:` (not `languages:`), `blueprints:` (not `modules:`), `grammar:` inside blueprints (not `language:`).
- **Missing blueprint file:** Every grammar needs one, even empty. The file must exist at the path declared in `blueprints[].file`.
- **Cross-language wire rejected:** The type pair must be in `cross-connections:`. Add it and restart.
- **Cross-flow uses prefixed IDs:** Use bare piece IDs (`from: my-piece`), not `from: lang/my-piece`.
- **Cross-flow missing name:** Every cross-flow needs a `name` field and a `connections` array.

### Real example

For a working multi-language app using lang-app + lang-supabase, see `test-lang-app/` in the Vict repository. The `app.yaml` shows 10 cross-connections between ara-app and supabase types.

---

## Section 12: Evaluation Loop

After you build a language module and pass the validation checklist above, **you are not done.** You built it, so you know how it works. A fresh consumer doesn't have your context.

The evaluation loop finds gaps the builder can't see. It works by giving a fresh agent (zero context) only the documented surface and watching where they stumble.

Full methodology: `docs/spec/12-evaluation-loop.md`

The short version:

1. **Build** the language module (you just did this)
2. **Prepare** a test environment with real data and empty blueprints
3. **Evaluate** — give a fresh agent the eval prompt. They can only read grammar.yaml, types.ts, the creation guide, and type definitions. They build from scratch and test every scenario.
4. **Triage** — classify every finding: design decision (no fix), doc gap (update grammar.yaml), bug (fix code), or framework limitation (document it)
5. **Fix** — close gaps based on triage, run all tests, verify against real data
6. **Re-evaluate** — another fresh agent with the same prompt
7. **Repeat** until a fresh evaluator passes clean with no gaps

**grammar.yaml is the contract.** If grammar.yaml says one thing and the code does another, that's a bug. If grammar.yaml doesn't say something and the evaluator guesses, that's a gap. If grammar.yaml says something the evaluator didn't like, that's a design decision.

A typical language module converges in 2–3 evaluation rounds.

---

## Section 12.5: Playbooks

After your language module passes evaluation, the next step is creating playbooks — reusable workflow patterns that help agents build apps with your types without guessing.

### What playbooks are

Playbooks are YAML data files that encode common graph patterns. Each playbook says:
- **when** to use it
- **why** each piece exists (reasoning)
- **what** the graph looks like (pieces + wires with `${variables}`)
- **what** the agent must decide (choices)
- **how** variants modify the base pattern

Agents discover playbooks via `vict playbooks` and apply them via `vict build-plan`. Without playbooks, agents build from scratch — reading grammar types, guessing piece combinations, and debugging. With playbooks, agents pick a pattern, fill in variables, and build.

### When to create playbooks

**Create playbooks if:** your language has types that commonly combine into patterns. If agents will build similar flows repeatedly, encode them.

- `lang-app` has 8 patterns (search, pipeline, store-then-read, notification, approval, parallel, error routing) — high reuse.
- `lang-ai` has 4 types in a simple pipeline — probably doesn't need playbooks.
- `lang-supabase` has query/mutation/realtime patterns that agents will repeat — high reuse.
- `lang-space` is a declarative layout language — playbooks don't apply.

### Where playbooks live

In the language module's `playbooks/` directory:

```
lang-supabase/
  playbooks/
    data-access.yaml      ← query + mutation patterns
    realtime.yaml         ← realtime event patterns
    storage.yaml          ← file operation patterns
```

The runtime scans `playbooks/*.yaml` at boot and merges all languages' playbooks into a single catalog served at `GET /playbooks`.

### How to create playbooks

Full guide: `docs/spec/13-playbook-creation.md` (coming next).

The quick version:
1. Identify recurring patterns from your evaluation reports — what flows did evaluators build repeatedly?
2. Extract the common structure into a playbook entry with `${variables}` for the variable parts
3. Add `tags` that reference the types used — agents search by tag
4. Add `variants` for common modifications (with/without error handling, with/without caching)
5. Validate by running the evaluation loop with a fresh agent who can only use `vict playbooks` + `vict build-plan`

### Evaluating playbooks

The same evaluation loop methodology (`docs/spec/12-evaluation-loop.md`) applies to playbooks:

- **Fresh agent** builds an app using only `vict playbooks`, `vict playbook <name>`, and `vict build-plan`
- **No source code access** — the playbook entry itself (when, reasoning, choices, graph) is the documentation
- **Report the same way** — what worked, what didn't, gaps discovered
- **Triage the same way** — grammar.yaml is the contract, playbook YAML is the pattern contract

If a fresh agent can build a working app using only playbooks + grammar.yaml, the playbooks are done.

---

## Section 13: Technical Exploration Map

### Core concepts

| Concept | File | What to read for |
|---|---|---|
| The shared vocabulary | `engine/src/types.ts` | All interfaces: EngineNode, EngineEdge, ProcessResult, ErrorResult, GrammarDefinition, BootableGrammar, DeliveryMode, Target |
| How delivery works | `engine/src/runtime.ts` | The 4 delivery modes: sequential, parallel, suspended, collected |
| How the engine loads blueprints | `engine/src/loader.ts` | Atomic loading: validate → build graph or clear everything |
| How the engine registers grammar | `engine/src/engine.ts` | `registerGrammar()`, `inject()`, `edit()`, `test()` |
| How live editing works | `engine/src/editor.ts` | Atomic edit batches, validation before application |
| How shape validation works | `engine/src/shape-checker.ts` | Contract enforcement logic |

### Grammar and parsing

| Concept | File | What to read for |
|---|---|---|
| How grammars parse | `grammar/src/parsing/grammar-parser.ts` | YAML → ParsedGrammar, all sections, derived connections |
| Grammar types | `grammar/src/types.ts` | LanguageModule, LanguageFactory, ParsedGrammar, Piece, Flow, Connection |
| Framework principles | `docs/spec/02-principles.md` | The root contract: engine delivers, grammar validates, language processes |

### Runtime and boot

| Concept | File | What to read for |
|---|---|---|
| How the runtime boots apps | `runtime/src/boot.ts` | Single-grammar boot: preBoot → registerGrammar → load → boot |
| How multi-language merges | `runtime/src/multi-boot.ts` | Multi-grammar boot: parse app.yaml → merge → type conflict check |
| How the HTTP surface works | `runtime/src/http.ts` | 10+ endpoints for injection, inspection, editing, testing |
| CLI convention-based boot | `runtime/src/cli.ts` | How `createLanguage()` is discovered and called |

### Language module examples (simplest to most complex)

| Concept | File | What to read for |
|---|---|---|
| Minimal language (passthrough, no delivery) | `lang-space/src/grammar.ts` | LayoutGrammar: 3 types, processNode returns empty targets |
| Simplest processor | `lang-app/src/processors/source.ts` | Entry point: resolve params, emit event, build targets |
| Complex processor (behaviors + handlers + errors) | `lang-app/src/processors/function.ts` | The works: behavior resolution, handler execution, error routing, contract enforcement, branch filtering |
| Fan processor (parallel delivery) | `lang-app/src/processors/fan.ts` | Array splitting, fan metadata annotation, deliveryMode: 'parallel' |
| Gate processor (suspended delivery) | `lang-app/src/processors/gate.ts` | Suspension: deliveryMode: 'suspended', gateId, timeout |
| Join processor (collected delivery) | `lang-app/src/processors/join.ts` | Collection: deliveryMode: 'collected', expectCount, fan metadata detection |
| Store processor (state management) | `lang-app/src/processors/store.ts` | State: write intents, reactive reads, cross-scope delivery |
| Full language module wiring | `lang-app/src/module.ts` | AppGrammar: boot lifecycle, handler discovery, schema data, sync, events |
| AI chat language module | `lang-ai/src/grammar.ts` | PiServiceGrammar: SDK integration, session management, event bridging |
| Grammar YAML format (full example) | `lang-app/grammar.yaml` | 8 types, 6 effects, 1 contract, 7 behaviors, guide with procedures |
| Focused grammar YAML | `lang-ai/grammar.yaml` | 4 types, 5 effects, no contracts, no behaviors, no guide |
| Minimal grammar YAML | `lang-space/grammar.yaml` | 3 types, no connections, no effects, no contracts |