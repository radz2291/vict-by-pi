# Vict Framework

A graph-execution framework where you declare apps in YAML and they run.

You don't write control flow. You declare pieces, connections, and handlers — the engine walks the graph.

---

## The Three Layers

```
┌─────────────────────────────────────────────────┐
│  Layer 3 — App                                  │
│  YAML blueprints + handler code                 │
│  messenger/app.yaml, blueprint.yaml, cli.yaml   │
│  messenger/handlers/*.ts, effects/*.ts           │
├─────────────────────────────────────────────────┤
│  Layer 2 — Grammar                              │
│  Type systems that give meaning to graph nodes   │
│  @vict/app-flow   (input, function, output,     │
│                     data, external)              │
│  @vict/cli        (menu, action)                │
├─────────────────────────────────────────────────┤
│  Layer 1 — Engine                               │
│  Dumb graph: nodes, edges, delivery loop         │
│  @vict/engine                                   │
└─────────────────────────────────────────────────┘
```

**Engine** stores and routes. It has no opinions about what nodes mean.

**Grammars** give nodes meaning. Each grammar defines piece types, connection rules, and processors. Grammars implement `GrammarDefinition` from the engine and optionally `BootableGrammar` for lifecycle hooks.

**Apps** declare which grammars they use, provide blueprints (YAML), and write handler functions. The runtime boots everything from those declarations.

---

## Packages

### `engine/` — `@vict/engine`

The dumb graph executor. Zero domain knowledge.

| File | What it does |
|---|---|
| `src/types.ts` | **Start here.** The shared vocabulary — `EngineNode`, `EngineEdge`, `GrammarDefinition`, `BootableGrammar`, `RunnableApp`, `ProcessResult`, all the shapes. |
| `src/engine.ts` | `GraphEngine` — the public API facade. Registers a grammar, loads a blueprint, injects data, queries nodes/edges. |
| `src/node.ts` | Node CRUD system |
| `src/edge.ts` | Edge CRUD + outgoing/incoming lookups |
| `src/composition.ts` | Parent-child node relationships |
| `src/grammar-slot.ts` | Single-grammar plug-in slot |
| `src/loader.ts` | Validates + loads blueprints into the graph |
| `src/runtime.ts` | Delivery loop — inject at a node, process, walk edges, repeat |
| `src/index.ts` | Public API — re-exports everything consumers need |

**Key contracts:**
- `GrammarDefinition` — the interface every grammar implements (`validateEdge`, `validateGraph`, `processNode`, `processError`)
- `BootableGrammar` — optional lifecycle hooks (`preBoot`, `boot`) for multi-grammar initialization
- `RunnableApp` — minimal interface for tools that drive an app (CLI runners, test harnesses)

**73 tests** · `cd engine && npm test`

---

### `app-flow/` — `@vict/app-flow`

The app-flow grammar. Piece types: `input`, `function`, `output`, `data`, `external`.

| File | What it does |
|---|---|
| `src/types.ts` | **Start here.** Piece, flow, connection, effect, handler, data layer types. Also the YAML parser types. |
| `src/grammar.ts` | `AppGrammar` — implements `BootableGrammar`. Owns pieces, flows, effects, data layer, handler registry. Routes `processNode()` to type-specific processors. |
| `src/processors/*.ts` | One processor per piece type: `input.ts`, `function.ts`, `output.ts`, `data.ts`, `external.ts` |
| `src/data-layer.ts` | Reactive store system — `DataLayer` manages per-piece stores with write intents |
| `src/handler-registry.ts` | Registers and retrieves function/effect/external handlers by name |
| `src/effects.ts` | `EffectRunner` — pre-effects, wrap-effects, caching, error effects |
| `src/validators.ts` | Edge + graph validation against grammar connection rules |
| `src/blueprint-validators.ts` | Structural validation of parsed blueprints |
| `src/params.ts` | Parameter resolution (piece property references) |
| `src/parser.ts` | YAML parser — `parseGrammar()`, `parseBlueprint()`, `parseModule()` |
| `grammar.yaml` | The grammar definition itself (types, connection rules, effect phases) |

**105 tests** · `cd grammar && npm test`

---

### `cli/` — `@vict/cli`

The CLI grammar. Piece types: `menu`, `action`.

| File | What it does |
|---|---|
| `src/types.ts` | **Start here.** `CliPiece`, `CliConnection`, `CliIO`, parsed blueprint types |
| `src/cli-grammar.ts` | `CliGrammar` — implements `BootableGrammar`. Processes menus (display choices, read selection) and actions (prompt, deliver payload) |
| `src/processors/menu.ts` | Menu processor — renders items, reads user choice, routes to selected node |
| `src/processors/action.ts` | Action processor — prompts for input, delivers payload to outgoing edge |
| `src/parser.ts` | `parseCliBlueprint()` — parses CLI YAML format |
| `src/run.ts` | `runCli()` — terminal interaction loop (uses `RunnableApp`, not the runtime) |
| `cli-grammar.yaml` | The grammar definition (types, connection rules) |

**26 tests** · `cd cli && npm test`

---

### `runtime/` — `@vict/runtime`

The boot layer. Parses YAML declarations, wires grammars + engine together, returns a running app.

| File | What it does |
|---|---|
| `src/types.ts` | **Start here.** `BootConfig`, `AppInstance`, `MultiBootConfig`, `MultiAppInstance` |
| `src/runtime.ts` | `boot()` — single-grammar boot (parse YAML → create grammar → create engine → load → return) |
| `src/multi-runtime.ts` | `bootMulti()` — multi-grammar boot. Parses `app.yaml`, merges all grammars into one engine via `CombinedGrammar`. Uses `BootableGrammar` protocol — no instanceof checks. |
| `src/combined-grammar.ts` | `CombinedGrammar` — dispatcher that routes `processNode`/`validateEdge` to the owning grammar based on node type |
| `src/app-parser.ts` | `parseAppYaml()` — parses the app manifest (grammars, blueprints, cross-connections) |

**32 tests** · `cd runtime && npm test`

---

### `pi-service/` — `@vict/pi-service`

Pi SDK as a Vict grammar. Wraps `@earendil-works/pi-coding-agent` into 4 piece types so you can wire AI conversations into your app's YAML blueprint. Every Pi SDK capability is accessible — streaming, session persistence, model switching, compaction, conversation trees, tools, extensions, and more.

Piece types: `chat-input`, `agent`, `chat-store`, `session-control`.

| File | What it does |
|---|---|
| `grammar.yaml` | **Start here.** Type definitions, connection rules, effect phases |
| `pi-chat.yaml` | Example blueprint — chat flow with auto-compact |
| `src/types.ts` | 16 streaming events, boot config, piece types, processor context |
| `src/service.ts` | `PiService` — wraps Pi SDK session. 35+ methods. Every SDK call goes through here. |
| `src/grammar.ts` | `PiServiceGrammar` — implements `BootableGrammar`. Routes `processNode()` to processors by type. Exposes grammar methods for imperative control. |
| `src/validators.ts` | Edge + graph validation against grammar connection rules |
| `src/processors/chat-input.ts` | Entry point. Validates payload, enriches with images/options. |
| `src/processors/agent.ts` | Calls Pi SDK `prompt()`. Streaming via grammar events (16 event types). |
| `src/processors/chat-store.ts` | Writes to data layer. Supports all write intents (append, upsert, replace-all, delete, update). |
| `src/processors/session-control.ts` | Dispatches 12 commands: compact, setModel, setThinkingLevel, abort, steer, followUp, fork, branch, newSession, switchSession, navigateTree, dispose. |
| `demos/` | 4 demos: mock, real SDK, multi-turn, session persistence |
| `docs/` | Architecture docs + backlog (multi-grammar integration) |

**28 tests** · `cd pi-service && npm test`

Two interfaces, one implementation:
- **Graph interface** — wire `session-control` with `command: compact` in YAML
- **Code interface** — call `grammar.compact()` from TypeScript

Both call the same Pi SDK method. YAML-first or code-first — your choice.

---

### `messenger/` — app (no scope)

A demo chat app. Proves the full architecture works end-to-end.

| File | What it does |
|---|---|
| `app.yaml` | **Start here.** Declares two grammars (app-flow + cli), their blueprints, and a cross-connection (cli.action → app-flow.input) |
| `blueprint.yaml` | App-flow blueprint — message input, validation, timestamp, save, display |
| `cli.yaml` | CLI blueprint — main menu, send action, exit action |
| `handlers/*.ts` | Function handlers: `send-message`, `validate`, `add-timestamp`, `save-msg` |
| `effects/*.ts` | Effect handlers: `not-empty` (validation guard) |
| `run-cli.ts` | Interactive terminal runner — boots multi-grammar app, runs CLI loop |
| `debug-cli.ts` | Debug variant of the runner |

**8 tests** (full integration — boots from YAML, runs flows, asserts results) · `cd messenger && npm test`

---

## Dependency Graph

```
@vict/engine        ← leaf, zero deps
@vict/app-flow      ← depends on engine
@vict/cli           ← depends on engine
@vict/pi-service    ← depends on engine + app-flow (DataLayer reuse) + pi-coding-agent
@vict/runtime       ← depends on engine + app-flow

apps:
  messenger/        ← depends on runtime + cli
```

**Rules:**
- Engine never depends on anything above it
- Grammars never depend on each other
- Grammars never depend on the runtime
- The runtime knows about app-flow (it bootstraps AppGrammar instances from YAML)
- Adding a new grammar requires zero changes to the runtime — just implement `BootableGrammar`

---

## Contracts

### GrammarDefinition (engine → grammars)

Every grammar implements this:

```typescript
interface GrammarDefinition {
  id: string;
  types: string[];
  validateEdge(edge, nodes): ValidationResult;
  validateGraph(nodes, edges): ValidationResult;
  processNode(node, payload): Promise<ProcessResult>;
  processError(node, error): Promise<ErrorResult>;
}
```

### BootableGrammar (engine → grammars, optional)

For grammars that need initialization during multi-grammar boot:

```typescript
interface BootableGrammar extends GrammarDefinition {
  preBoot?(data: GrammarBootData): void;    // before engine.load()
  boot?(data: GrammarBootData, getOutgoing): void;  // after engine.load()
}
```

### RunnableApp (engine → tools)

Minimal interface for CLI runners, test harnesses, etc:

```typescript
interface RunnableApp {
  readonly engine: GraphEngine;
  inject(pieceId, payload): Promise<void>;
  read(grammarId, storeId): any[];
  onEvent(listener): () => void;
}
```

### Type uniqueness rule

Grammar type names must be globally unique across all grammars in a single app. Two grammars cannot both define a type called `input`. The runtime enforces this at boot time.

---

## How to Explore

**Top-down (understand the architecture):**
1. `engine/src/types.ts` — the shared vocabulary
2. `engine/src/engine.ts` — the public API
3. `app-flow/src/types.ts` → `app-flow/src/grammar.ts` — how a grammar works
4. `runtime/src/multi-runtime.ts` — how everything boots together
5. `messenger/app.yaml` → `messenger/blueprint.yaml` → `messenger/handlers/` — a real app

**Bottom-up (understand the execution):**
1. `messenger/tests/messenger.test.ts` — see a full app boot and run
2. `messenger/handlers/send-message.ts` — see a handler
3. `grammar/src/processors/function.ts` — see how handlers get called
4. `engine/src/runtime.ts` — see the delivery loop

**Add a new grammar:**
1. Create a new package (e.g., `screen/`)
2. Implement `BootableGrammar` from `@vict/engine`
3. Write a YAML parser for your blueprint format
4. Write processors for your piece types
5. Add it to an app's `app.yaml` — the runtime will boot it via `preBoot()`/`boot()`

**Add an AI-powered feature:**
1. Add `@vict/pi-service` as a dependency
2. Add `pi-chat` grammar entry to your `app.yaml`
3. Write a pi-chat blueprint (chat-input → agent → chat-store → session-control)
4. Pass `PiServiceGrammar` as `grammarInstances` to `bootMulti()`
5. Subscribe to grammar events for streaming

---

## Tests

272 tests total, all green:

```
engine/      73 tests  — node, edge, composition, grammar-slot, loader, runtime, integration
app-flow/   105 tests  — grammar, parser, validators, data-layer, effects, handlers, full-stack
cli/         26 tests  — cli-grammar, parser, menu processor, action processor
pi-service/  28 tests  — validators, all 4 processors, grammar class, full flow (mock + real SDK E2E)
runtime/     32 tests  — runtime, multi-runtime, combined-grammar, app-parser
messenger/    8 tests  — full integration (boots from YAML, runs flows)
```

Run all: `for pkg in engine app-flow cli pi-service runtime messenger; do cd $pkg && npm test && cd ..; done`

---

## Design Docs

```
docs/
├── layer1-concept.md    ← engine concept
├── layer1-spec.md       ← engine spec
├── layer2-concept.md    ← app-flow grammar concept
├── layer2-spec.md       ← app-flow grammar spec
├── layer3-concept.md    ← runtime concept
├── layer3-spec.md       ← runtime spec
├── parser-concept.md    ← YAML parser concept
├── parser-spec.md       ← YAML parser spec
├── cli-grammar-concept.md
├── cli-grammar-spec.md
├── multi-grammar-concept.md
├── multi-grammar-spec.md
├── backlog/
│   └── rebranding-proposal.md   ← @ara → @vict rename record
└── archieved-01/               ← earlier iterations
```
