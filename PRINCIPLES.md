# Vict Principles

## The Root

**The engine delivers. The grammar decides. The app declares.**

The app says what exists and how it's wired.
The grammar gives meaning to what the app declared and processes it.
The engine walks the graph and carries data from node to node.

These are three distinct responsibilities.
No two can be merged without losing something.
Merge engine and grammar — you get a monolith.
Merge grammar and app — you lose reuse.
Merge engine and app — you get spaghetti.

Every decision in this framework traces back to this split.
If you're unsure where something belongs, ask:
*who delivers this, who decides what it means, who declared it?*


## The Layer Contract

### Engine

**What it is:** The graph traversal machine.
Walks nodes, carries data, asks the grammar "what now?"

**What it does:**
Stores nodes and edges.
Routes data through the graph using four delivery modes.
Delegates all interpretation to the language module via three plugs.
Emits structural events (node processed, node errored, flow done, delivery complete).
Records event history.
Validates graph shape via the Validator plug.
Applies live edits atomically via the Editor plug.
Runs pieces in isolation (test mode) with zero side effects.
Validates contract shapes between pieces.

**Owns:**
- Node, edge, and composition storage
- Graph traversal with 4 delivery modes (`Runtime`)
- Blueprint loading and structural validation (`Loader`)
- 3-plug system: Validator, Processor, Editor (`GrammarSlot`)
- Live editing: add/remove nodes and edges atomically (`EditorSystem`)
- Contract definitions and shape checking (`ShapeChecker`)
- Event recording and playback
- Query methods (describe, check, getNode, getOutgoing, etc.)

**Never:**
- Interprets `node.type` or `node.properties`
- Imports from any grammar or app package
- Has any `dependencies` in package.json
- Contains domain knowledge of any kind
- Contains `if (node.type === ...)` or `switch(node.type)`

### Grammar (shared)

**What it is:** The shared parsing and validation layer.
One package (`@vict/grammar`) that all language modules depend on.

**What it does:**
Parses grammar.yaml into type inventories, connection rules, contracts, and behaviors.
Parses blueprint.yaml into pieces, flows, effects, and engine primitives.
Parses app.yaml into grammar references and cross-connections.
Validates edges against type-adjacency rules.
Validates wire contracts between pieces.
Validates graph structure (orphans, type coverage).

**Owns:**
- Generic validation: `validateEdge()`, `validateGraph()`, `isConnectionValid()`
- Contract wire validation: `validateWireContracts()`
- Piece and flow structure validation
- Type merging for multi-grammar boot
- Blueprint parsing (both v4-B flat format and legacy `fusion.pool`)
- App.yaml parsing

**Never:**
- Contains language-specific logic or type knowledge
- Imports from language modules or runtime
- Knows about specific piece processor implementations

### Language Module

**What it is:** The decision-maker for a specific domain.
Gives meaning to nodes. Processes data. Enforces domain rules.

**What it does:**
Defines piece types and what they mean.
Defines which type connections are valid.
Processes each node type — transforms data, calls handlers, manages state.
Validates language-specific constraints beyond generic rules.
Parses its own grammar.yaml (via `@vict/grammar`).
Emits semantic events (navigation requested, data written, streaming started).

**Owns:**
- Type definitions and connection rules (`grammar.yaml`)
- Type-specific processors (`processors/source.ts`, `processors/function.ts`, etc.)
- Language-specific validation overrides
- Registry mechanisms: handler lookup, effect lookup, external lookup
- Data storage (`DataLayer`, `ChatStore`)
- Effect execution (`EffectRunner`)
- Behavior implementations (`behaviors.ts` — lang-app)
- Grammar boot lifecycle (`preBoot`, `boot`)

**Never:**
- Depends on another language module's logic or imports from another language module
- Controls graph traversal (that's the engine)
- Knows about other language modules or cross-grammar connections
- Orchestrates its own boot sequence (that's the runtime)
- Contains app-specific handler code (that's the app)
- Imports from runtime (upward dependency violation)

### App

**What it is:** The declaration.
Chooses which pieces exist, how they're wired, what code runs.

**What it does:**
Declares pieces in YAML (blueprint.yaml).
Writes handler functions, effect functions, external handlers.
Chooses which grammars to compose (app.yaml).
Declares cross-grammar connections.

**Owns:**
- Blueprint YAML files (`blueprint.yaml`)
- Multi-grammar declaration (`app.yaml`)
- Handler code (`handlers/*.ts`)
- Effect handler code (`effects/*.ts`)
- App-specific configuration

**Never:**
- Implements graph logic or traversal
- Validates connection rules (that's the grammar)
- Orchestrates boot (that's the runtime)
- Knows about other apps


## The Rules

### Dependency

**1. Dependencies flow downward. App → Language Module → Grammar → Engine. Nothing depends upward.**
> `engine/package.json` has zero dependencies. `grammar` depends on `engine` + `js-yaml`. Language modules depend on `engine` + `grammar`. Runtime depends on `engine` + `grammar`. The dependency graph is a DAG with engine at the bottom.

**2. Knowledge flows downward. The engine knows nothing. The language module knows its domain. The app knows everything.**
> Engine stores `edge.scope` as an opaque string. Language module interprets scope as flow boundary and filters by it. App declares which flow each connection belongs to.

### Engine

**3. The engine has zero opinions. No `if (node.type === ...)`. No domain knowledge.**
> `runtime.ts` passes every node to the Processor plug without inspecting its type. The Validator plug delegates all validation. There is no type-checking logic anywhere in the engine's source files.

**4. The engine defines contracts. Everything else implements them.**
> `GrammarDefinition`, `ProcessResult`, `BootableGrammar`, `Validator`, `Processor`, `Editor` — all defined in `engine/src/types.ts`. Language modules implement these. Changing these interfaces is seismic.

**5. Loading is atomic. A failed load leaves nothing behind.**
> `loader.ts` clears everything on validation failure. `check()` builds temporary systems that are discarded after validation. No partial state. No half-built graphs.

**6. The engine has three plugs. Validator, Processor, Editor. Each is independently swappable.**
> `GraphEngine` holds three plug slots. `setValidator()`, `setProcessor()`, `setEditor()` can be called independently. The old `registerGrammar()` still works as a convenience (sets validator + processor from the grammar). Grammar delegation (validateEdge, validateGraph, processNode, processError) lives directly on `GraphEngine` — no separate GrammarSlot class.

### Grammar (shared)

**7. Grammar owns parsing. Language modules import parsers, never write their own.**
> `parseGrammar()`, `parseBlueprint()`, `parseAppYaml()` live in `@vict/grammar`. Language modules call these. The only exception is `lang-space` which has a unique YAML format and keeps its own parser.

**8. Grammar owns generic validation. Language modules add language-specific checks.**
> `validateEdge()` and `validateGraph()` are generic — they work with any types and connections. Language modules can override `validateGraph()` for domain rules (e.g., session-control requires `command`).

### Language Module

**9. Language modules don't know about each other. Cross-grammar connections are declared by the app, routed by the runtime.**
> `app.yaml` declares cross-connections. `CombinedGrammar` validates and routes. No language module imports another.

**10. Processors receive context, never reach for globals.**
> All processors take a `ctx` parameter and use only what it provides. None import from their grammar class. None access global state. The context is their world.

**11. Behaviors are pre-registered handlers. One verb per behavior. No DSL.**
> `BEHAVIOR_HANDLERS` maps behavior names to handler functions. `properties.behavior: map` → `BEHAVIOR_HANDLERS.get('map')`. Unknown behaviors throw. No nesting, no chaining.

**12. Delivery modes are opt-in on ProcessResult. Default is sequential.**
> Processors return `{ mode: 'parallel', ... }` when needed. Engine doesn't know piece types — it knows delivery modes. Language modules use the modes.

### App

**13. Declaration is data. Behavior is code. They never mix.**
> `blueprint.yaml` declares pieces, connections, and flows. `handlers/send-message.ts` implements behavior. No code embedded in YAML. No structure hardcoded in TypeScript.

**14. Handlers are just functions.**
> Function processor calls `ctx.handlerRegistry.getHandler(handlerName)` and invokes the result as `(payload, context)`. The handler is a plain `async (input, ctx) => result`. The grammar never inspects handler internals.

### Structure

**15. The same mechanism repeats at every scale.**
> `grammar.yaml` defines a type graph — types connecting to types. `blueprint.yaml` defines an instance graph — pieces connecting to pieces. `app.yaml` defines a grammar graph — grammars connecting to grammars. All produce the same shapes. The engine walks them all the same way.

**16. The engine runs one grammar. Multi-grammar is a runtime pattern.**
> The 3-plug system is per-engine. `buildCombinedGrammar()` (in multi-boot.ts) creates a `GrammarDefinition` that routes to sub-language modules. The engine never knows it's running multiple languages.

**17. Boot is a fixed lifecycle: preBoot → load → boot. Populate state, validate, activate. Always in that order.**
> `boot.ts` calls `preBoot()` to populate pieces for validation, then `engine.load()` to validate and build the graph, then `boot()` to activate with edge access. Same sequence in `multi-boot.ts`.

**18. Events flow upward. Data flows down, results flow up.**
> Language module emits events via `emitEvent()` → listeners. Runtime collects via `onGrammarEvent()`. HTTP exposes to consumers. No language module ever knows who's listening.

**19. Live editing is atomic and validation-first.**
> `EditorSystem` validates ALL changes before applying ANY. If any change fails validation, nothing is applied. State (stores, gates, joins, event log) survives edits.

**20. Error wires are per-piece. Each piece can have its own error handler.**
> Error wires bypass normal connection validation. Target must be `function`, `sink`, or `external`. `node-error` events always fire, even when error wires exist. Error signals are just data — the handler processes them normally.

**21. Timeout is a normal branch, not an error.**
> Gate timeouts fire with `{ __timedOut: true }`. They don't trigger error wires. Timeout is a design choice, not a failure.