# Vict — The Graph Application Platform

## Vision

**Vict is a platform where you describe your application as a graph in YAML, plug in language modules that give your nodes meaning, and the runtime executes it.**

You don't write control flow. You don't wire event listeners. You draw a graph and the graph runs itself.

The organizational principle: **layers with blinders.** Each knows only the layer below. Never up. Never skipping. This is what keeps the system coherent as it grows.

---

## The Model

```
┌──────────────────┐
│   CONTEXT         │  Caching. Auth. Loading. Retry.
│                   │  "In THIS situation, behave differently"
├──────────────────┤
│   PROCESSING      │  "When activated, this DOES something"
│                   │  Processors. Contract enforcement. Behaviors.
├──────────────────┤
│   STRUCTURE       │  "These pieces form a valid graph"
│                   │  Flows. Wire rules. Graph-level validation.
├──────────────────┤
│   SHAPES          │  "This is what a piece and contract look like"
│                   │  Piece definitions. Contract definitions. Properties.
├──────────────────┤
│   TYPES           │  "These types exist. These can connect."
│                   │  Type inventory. Adjacency rules. Contract compatibility.
├──────────────────┤
│   DELIVERY        │  "A mark on the page. Data moves."
│                   │  Raw nodes. Raw edges. Delivery primitives.
└──────────────────┘
```

**The rule: each layer only talks to the layer below it.**

The model is a compass, not a prison. It bends where reality requires it. The bends are documented as honest amendments in PRINCIPLES.md.

---

## The Package Map

```
  Package              Owns                             Depends on
  ──────────────────────────────────────────────────────────────────
  @vict/engine         Delivery                         nothing
  @vict/grammar        Types, Shapes, Structure,         @vict/engine
                       Parsing
  @vict/lang-*         Processing, Context               @vict/engine, @vict/grammar
  @vict/runtime        Boot, Merge, HTTP                 @vict/engine, @vict/grammar
  @vict/agent          Briefing                          @vict/engine, @vict/grammar
```

**Dependency direction: always downward. Never upward. Never skipping.**

```
  @vict/runtime
    ├── @vict/lang-app ──────→ @vict/grammar ──→ @vict/engine
    ├── @vict/lang-ai  ──────→ @vict/grammar ──→ @vict/engine
    ├── @vict/lang-space ────→ @vict/grammar ──→ @vict/engine
    └── @vict/engine
```

Note: `@vict/gateway` is gone. HTTP routing lives inside `@vict/runtime`. It's ~100 lines of routing code — not a separate package. `@vict/agent` depends only on engine and grammar — it reads grammar.yaml directly and queries live state through the running app.

---

## Package 1: @vict/engine — Delivery

### What it does
- Stores nodes (id, type, properties, children, parent)
- Stores edges (id, from, to, properties, scope)
- Manages composition (nodes inside nodes, cycle-safe)
- Delivers data: inject → process → deliver to targets → repeat
- Provides four delivery modes: sequential, parallel, suspended, collected
- Validates contract shapes mechanically (field-level compatibility)
- Supports live editing: add/remove nodes and edges on a running graph
- Tests pieces in isolation without running the full graph
- Emits events (processed, error, flow-done)
- Records event log with timestamps

### What it does NOT do
- Does not know which types are legal
- Does not know what any type means
- Does not know what data shapes are valid beyond structural compatibility

### The three plugs

The engine has three plugs where higher layers connect:

```ts
// Plug 1: Validation (asked during loading and live editing)
interface Validator {
  validateEdge(edge, nodes): ValidationResult;
  validateGraph(nodes, edges): ValidationResult;
}

// Plug 2: Processing (asked during execution)
interface Processor {
  processNode(node, payload): Promise<ProcessResult>;
  processError(node, error): Promise<ErrorResult>;
}

// Plug 3: Editing (asked during live graph changes)
interface Editor {
  validateNodeAddition(node): ValidationResult;
  validateEdgeAddition(edge, nodes): ValidationResult;
  validateNodeRemoval(id, affectedEdges): ValidationResult;
}
```

### Delivery primitives

| Mode | What it does | Used by | On failure |
|---|---|---|---|
| **Sequential** | Deliver to targets one at a time. Default. | All standard pieces | Error flows to error-output wire. No wire = flow stops. |
| **Parallel** | Fire N targets simultaneously, await all. | Fan | Failed item's error flows to fan's error wire. Other items continue. |
| **Suspended** | Pause execution, hold state, resume on external signal or timeout. | Gate | Timeout fires the timeout branch. |
| **Collected** | Accumulate K of N signals, emit when complete. | Join | Partial collection → join emits with `{ results: [...], errors: [...] }`. |

The engine doesn't know what fan, gate, or join ARE. It knows how to deliver in these modes. Language modules define the piece types that USE these modes.

### Live editing

The engine supports incremental modification without full reload:

```ts
// Add to a running graph
engine.addNode(id, type, properties): EngineNode
engine.addEdge(from, to, properties): EngineEdge

// Remove from a running graph
engine.removeNode(id): void         // refuses if wires connected
engine.removeEdge(id): void         // warns if piece orphaned

// Test one piece in isolation
engine.test(nodeId, payload): TestResult
```

Each operation validates only the affected region. The rest of the graph is untouched. Stores keep their state. Gates keep their pending signals. Joins keep their partial collections.

### File structure

```
engine/
  src/
    node.ts          NodeSystem — store and find nodes
    edge.ts          EdgeSystem — store and find edges (with indexes)
    composition.ts   CompositionSystem — nodes inside nodes
    runtime.ts       Runtime — delivery loop with four modes
    editor.ts        Editor — live editing with incremental validation
    loader.ts        Loader — reads blueprint, builds graph
    engine.ts        GraphEngine — the public facade
    shape-checker.ts Contract shape validation (field-level compatibility)
    types.ts         All type definitions
    index.ts         Public API
```

---

## Package 2: @vict/grammar — Types + Shapes + Structure + Parsing

### What it does

**Types (the alphabet)**
- Maintains type inventory
- Maintains adjacency rules (which types can connect)
- Validates edges: "Can type A connect to type B?"
- Checks contract compatibility: "Are these shapes structurally compatible?"

**Shapes (the words)**
- Defines what a piece IS (id, type, properties, contracts)
- Defines what a contract IS (named, typed data shapes)
- Validates piece structure and contract declarations

**Structure (the sentences)**
- Defines what a flow IS (name, connections, config)
- Validates flow structure (no orphans, valid references)
- Validates cross-language connections

**Parsing (the reading)**
- Parses grammar.yaml → type inventory + adjacency + contracts + guide
- Parses blueprint.yaml → pieces + flows + effects
- Parses app.yaml → app manifest

### What it does NOT do
- Does not know what any type DOES when activated
- Does not enforce contracts at runtime (that's the language module)
- Does not know about caching, auth, loading

### The grammar.yaml format

```yaml
id: app

types:
  source:
    description: "Entry point. Signal arrives from outside the graph."
    connects-to: [function, store, sink, fan, gate]
    properties:
      trigger: { type: string, values: [form-submit, webhook, schedule, manual] }

  function:
    description: "Runs a handler or a built-in behavior. Output validated against contract."
    connects-to: [function, sink, store, external, fan, gate, join]
    properties:
      handler: { type: string, description: "Handler function name" }
      behavior: { type: object, description: "Built-in behavior (map, call, write, route, pick, default, template)" }
      params: { type: map, description: "Additional parameters merged into signal" }

  sink:
    description: "Exit point. Delivers signal out of the graph."
    connects-to: []

  store:
    description: "Holds state. Cross-flow readable. Written to by sinks and functions."
    connects-to: [function]
    cross-scope: true
    properties:
      persist: { type: string, values: [memory, local, session] }

  external:
    description: "Calls an external system."
    connects-to: [function, sink, join]

  fan:
    description: "Splits signal across an array field. One output per element."
    connects-to: [function, external]
    properties:
      over: { type: string, required: true, description: "Array field to iterate" }
      as: { type: string, required: true, description: "Name for each element" }

  join:
    description: "Waits for all expected inputs, merges."
    connects-to: [function, sink, external]

  gate:
    description: "Suspends until external event or timeout."
    connects-to: [function, sink, external]
    properties:
      timeout: { type: number, description: "Seconds before timeout branch" }

contracts:
  - name: search-query
    fields:
      - name: text
        type: string
        required: true
      - name: source
        type: string
        values: [user, api]
        required: false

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

behaviors:
  map:      { description: "Transform fields from input to output" }
  call:     { description: "HTTP request to an external service" }
  write:    { description: "Write to a store" }
  route:    { description: "Branch on a field value" }
  pick:     { description: "Select specific fields" }
  default:  { description: "Fill in missing fields with defaults" }
  template: { description: "Produce a string from a template" }

effect-types:
  loading: { phase: wrap }
  caching: { phase: wrap }
  auth:    { phase: pre }
  error:   { phase: post }

guide:
  procedures:
    add-handler:
      steps:
        - "Create src/handlers/[name].ts"
        - "Export default async function(input, ctx)"
        - "Return value must match the piece's output contract"
      pitfalls:
        - "Filename must match properties.handler value"
        - "Always return a value — even if just the input"
        - "Output is validated against declared contract at runtime"
    add-piece:
      steps:
        - "Decide type (check types above)"
        - "Declare input/output contracts if the piece transforms data"
        - "Add to blueprint.yaml under pieces:"
        - "Add wire in the relevant flow — contract must be compatible"
        - "If type needs a handler, create handler file"
        - "If common operation, use behavior property instead of handler"
    add-error-path:
      steps:
        - "Add a wire with error: true from the piece to an error handler"
        - "Error handler can be a function with a behavior (call Slack, write log)"
        - "The error-signal contract is built-in: {pieceId, error, payload, timestamp}"
  rules:
    - "Handler output is validated against declared contracts at runtime"
    - "Fan uses parallel delivery, gate uses suspended, join uses collected"
    - "One verb per behavior. If you need multiple steps or state, write a handler"
    - "Error paths are optional. No error wire = flow stops on failure"
```

Note: `data` is now `store`. `input` is now `source`. `output` is now `sink`. These renames eliminate the name collisions flagged across all previous designs.

### File structure

```
grammar/
  src/
    validation/
      types.ts             Type validation, adjacency rules, contract compatibility
      graph.ts             Full graph validation
    structure/
      piece.ts             Piece + contract definitions
    flows/
      flow.ts              Flow definitions, validation
    parsing/
      grammar-parser.ts    Parses grammar.yaml
      blueprint-parser.ts  Parses blueprint.yaml
      app-parser.ts        Parses app.yaml
    boot/
      boot-data.ts         Boot types
      type-merger.ts       Merges type inventories for multi-language
    types.ts
    index.ts
```

---

## Package 3: Language Modules — Processing + Context

### What it does
- Processes nodes when activated (processing layer)
- Enforces contracts at runtime — validates handler output against declared shapes (processing layer)
- Runs built-in behaviors for common operations (processing layer)
- Runs effects before/after processing (context layer)
- Manages state (context layer)
- Bridges to external systems (context layer)

### What it does NOT do
- Does not define which types exist (grammar.yaml)
- Does not validate connections (grammar types layer)
- Does not parse YAML (grammar parsing layer)

### Built-in behaviors

Seven pre-registered handlers that ship with every language module. No TypeScript needed.

| Behavior | What it does | Example |
|---|---|---|
| **map** | Transform fields | `{display: "{{text}} — {{sender}}"}` |
| **call** | HTTP request | `{url: "https://api.stripe.com/charge", method: POST}` |
| **write** | Write to a store | `{store: messages, intent: append}` |
| **route** | Branch on a field | `{field: category, branches: {billing: finance, tech: engineering}}` |
| **pick** | Select fields | `{fields: [id, status, customer]}` |
| **default** | Fill missing fields | `{values: {page: 1, limit: 20}}` |
| **template** | Produce a string | `{template: "Order {{id}}: {{status}}"}` |

**Architecture: no DSL.** The function processor checks for `behavior`. If present, use the built-in handler. If absent, look up the named handler. Same code path. Behaviors are pre-registered handlers.

**Boundary rule: one verb per behavior.** If you need multiple steps, composition, or state — write a handler.

### Contract enforcement

The language module's processor wraps every handler call:

```ts
async processFunction(node, payload, ctx) {
  const piece = ctx.pieces.get(node.id);
  let result;

  // 1. Check for built-in behavior
  if (piece.properties.behavior) {
    result = await executeBehavior(piece.properties.behavior, payload, ctx);
  }
  // 2. Fall back to handler code
  else if (piece.properties.handler) {
    const handler = ctx.handlerRegistry.getHandler(piece.properties.handler);
    result = await handler(payload, { dataLayer: ctx.dataLayer });
  }
  // 3. Passthrough
  else {
    result = payload;
  }

  // Enforce output contract (if declared)
  if (piece.output) {
    const contract = ctx.contracts[piece.output];
    const validation = validateContract(result, contract);
    if (!validation.valid) {
      throw new Error(
        `Handler "${piece.properties.handler}" violated output contract "${piece.output}": ` +
        validation.errors.map(e => e.message).join(', ')
      );
    }
  }

  return buildTargets(node.id, result, ctx);
}
```

### Error paths

Every piece has an implicit error output. The processor catches errors and:

1. Checks for error-output wires (wires with `error: true`)
2. If found: constructs an `error-signal` and delivers to those wires
3. If not found: re-throws, flow stops

```ts
// In the processor wrapper:
catch (err) {
  const errorWires = ctx.getOutgoing(node.id).filter(e => e.properties?.error);
  if (errorWires.length > 0) {
    const errorSignal = {
      pieceId: node.id,
      error: err instanceof Error ? err.message : String(err),
      payload: payload,
      timestamp: new Date().toISOString(),
    };
    return { result: errorSignal, targets: errorWires.map(w => ({ edgeId: w.id, payload: errorSignal })) };
  }
  throw err; // no error wire → flow stops
}
```

### File structure

```
lang-app/
  grammar.yaml              ← types, connections, contracts, behaviors, guide
  src/
    module.ts               ← LanguageModule implementation
    processors/
      source.ts             ← standard processing
      function.ts           ← behavior + handler + contract enforcement + error paths
      store.ts              ← state management
      sink.ts               ← exit processing
      external.ts           ← external system calls
      fan.ts                ← uses parallel delivery
      join.ts               ← uses collected delivery
      gate.ts               ← uses suspended delivery
    behaviors.ts            ← 7 built-in behavior implementations
    handler-registry.ts     ← Named handler lookup
    effects.ts              ← pre/wrap/post effect runner
    params.ts               ← Expression resolution
    state.ts                ← data stores
    types.ts
    index.ts
```

---

## Package 4: @vict/runtime — Boot + Merge + HTTP

### What it does
- Reads app.yaml (the app manifest)
- Loads each declared language module
- Merges their type inventories into a unified system
- Creates combined validator, processor, and editor
- Parses blueprints, merges nodes/edges
- Runs the boot lifecycle (preBoot → engine.load → boot)
- Provides the public App API (inject, read, edit, test, events, inspect)
- Serves everything over HTTP

### What it does NOT do
- Does not know what any type means (delegates to language modules)
- Does not validate types (delegates to grammar)
- Does not parse YAML (delegates to grammar)

### The boot sequence

```
1.  Read app.yaml
2.  Load language modules (declared in app.yaml)
3.  Register type inventories (types + adjacency + contracts)
4.  Parse blueprints (declared in app.yaml)
5.  Pre-boot languages (populate state before validation)
6.  Merge engine data (nodes + edges from all blueprints)
7.  Create engine + plug in validator, processor, editor
8.  Load merged blueprint (validation checks types + contracts)
9.  Boot languages (full init with engine access)
10. Start HTTP server
11. Return running app
```

One path. All apps. No per-language boot factories.

### HTTP endpoints

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/grammar` | All language grammars merged. Types, contracts, behaviors, guide. |
| `GET` | `/graph` | Current live graph as editable YAML. |
| `GET` | `/state` | Live pieces, stores, events. |
| `POST` | `/edit` | Incremental graph changes. Add/remove pieces and wires. |
| `POST` | `/test/{id}` | Test one piece in isolation. No side effects. |
| `POST` | `/execute` | Inject data, run the full delivery loop. |
| `POST` | `/check` | Validate a proposed blueprint without loading. |
| `GET` | `/trace/{id}` | Follow graph from a piece. Include contracts. |
| `GET` | `/event-log` | Recorded events with timestamps. |
| `DELETE` | `/event-log` | Clear the event log. |
| `GET` | `/playbooks` | Playbook catalog, discoverable by tags. |
| `GET` | `/playbooks/:name` | Full playbook entry with graph, choices, variants. |

### The CLI

```bash
npx vict ./my-app --port 4321
```

Reads app.yaml. Boots everything. Serves HTTP. One command.

---

## Package 5: @vict/agent — Briefing + Operator + CLI

### What it does
- Merges grammar.yaml from all active languages into one response
- Serves live state from the running engine
- Traces the graph from any piece, including contracts
- Provides interaction protocols (how to debug, how to build, what to check first)
- Provides a typed HTTP client (Operator) for agents to interact with a running app
- Provides a CLI (`vict`) for agents to interact with a running app from the shell
- Provides playbook catalog for reusable workflow patterns, discoverable by tags

### What it does NOT do
- Does not derive knowledge (grammar.yaml IS the knowledge)
- Does not maintain meta.ts files (grammar.yaml IS the metadata)
- Does not have registers or modes (one query returns everything structural)

### Two sources, one response

The agent reads from two places:
1. **grammar.yaml** — from each language module. Types, connections, contracts, behaviors, guide. Always fresh because it's the file the system reads.
2. **Live state** — from the running engine. Pieces, stores, events. Always fresh because it's derived at query time.

There's no derivation engine. There's no static/live mode split. The grammar.yaml is always readable from disk. The live state comes from the running app. The agent merges them.

### File structure

```
agent/
  src/
    briefing.ts        ← merges grammar + live state into one response
    trace.ts           ← follows graph from a piece, includes contracts
    protocols.ts       ← interaction patterns: how to debug, build, review
    operator.ts        ← typed HTTP client for every Vict endpoint
    cli.ts             ← CLI shell over the operator (19 commands)
    types.ts           ← Briefing, TraceResult, Operator, Playbook types
    index.ts
```

Agent has two faces: a library (briefing, trace, protocols) used by the runtime at boot time, and a client (operator, CLI) used by agents to interact with a running app over HTTP.

---

## What's Different from v1

| v1 (current code) | v2 (this proposal) |
|---|---|
| No data contracts | Contracts declared in grammar.yaml, enforced at runtime |
| Parallel/suspend/collect hidden in handlers | Engine delivery primitives, visible as fan/join/gate types |
| Handler return values are opaque | Handler output contracts enforced |
| GrammarDefinition is one fat interface | Engine has three plugs: Validator + Processor + Editor |
| Every language duplicates validators | Shared validation in @vict/grammar |
| No metalanguage | grammar.yaml guide section: procedures, pitfalls, rules |
| boot.ts in every app | Runtime boots from app.yaml, no boot code |
| 5 piece types | 8 types: source, function, sink, store, external, fan, join, gate |
| `data` type name | `store` — eliminates collision with "data" the concept |
| `input`/`output` type names | `source`/`sink` — clearer intent |
| No error paths in the graph | Error wires with `error: true`. Graph shows both paths. |
| No built-in behaviors | 7 behaviors for common operations. No handler code needed. |
| Full reload on every change | Live editing. Incremental modification. State preserved. |
| Test by running the full graph | Piece isolation. Test any piece in 5ms. No side effects. |
| @vict/gateway as separate package | HTTP routing in @vict/runtime. Not a package. |
| @vict/agent with derivation engine | @vict/agent reads grammar.yaml directly. No derivation. |
| meta.ts per package | grammar.yaml IS the metadata. One source of truth. |

---

## The Mental Model in One Sentence

**Vict is a graph: the engine carries data through it, the grammar defines what's valid, language modules give pieces meaning and keep their promises, the runtime boots it all from one YAML file and serves it over HTTP, and the agent briefs newcomers by showing them the rules and the live state in one call.**
