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
Routes data through the graph.
Delegates all interpretation to the grammar.
Emits structural events (node processed, node errored, flow done).
Records event history.
Validates graph shape — duplicate IDs, missing node references.

**Owns:**
- Node, edge, and composition storage (`NodeSystem`, `EdgeSystem`, `CompositionSystem`)
- Graph traversal (`Runtime` — the delivery loop)
- Blueprint loading and structural validation (`Loader`)
- Contract definitions (`GrammarDefinition`, `ProcessResult`, `BootableGrammar`, `RunnableApp`, all engine types)
- Grammar registration slot (`GrammarSlot` — one grammar, replaced on re-register)
- Event recording and playback (`LoggedEvent`, `getEventLog`)
- Query methods (`describe`, `check`, `getNode`, `getOutgoing`, `flatten`)

**Never:**
- Interprets `node.type` or `node.properties`
- Imports from any grammar or app package
- Has any `dependencies` in package.json
- Contains domain knowledge of any kind
- Contains `if (node.type === ...)` or `switch(node.type)`


### Grammar

**What it is:** The decision-maker.
Gives meaning to nodes. Processes data. Enforces domain rules.

**What it does:**
Defines piece types and what they mean.
Defines which type connections are valid.
Processes each node type — transforms data, calls handlers, manages state.
Validates edges against connection rules.
Validates graphs against domain constraints.
Parses its own YAML format.
Emits semantic events (navigation requested, data written, streaming started).
Provides a boot factory that encapsulates its construction.

**Owns:**
- Type definitions and connection rules (`grammar.yaml`, parsed into `GrammarData`)
- Type-specific processors (`processors/input.ts`, `processors/function.ts`, etc.)
- Domain validators (`validators.ts`)
- YAML parser (`parser.ts`) — the grammar owns its format
- Registry mechanisms: handler lookup, effect lookup, external lookup (`HandlerRegistry`)
- Data storage mechanism (`DataLayer`, `MemoryDataStore`)
- Effect execution mechanism (`EffectRunner`)
- Processor context construction (`ProcessorContext`)
- Grammar event emission (`GrammarEvent`, `PiChatEvent`, etc.)
- Boot factory (`createAppFlowEntry`, `createPiServiceEntry`)
- Grammar boot lifecycle implementation (`preBoot`, `boot`)

**Never:**
- Depends on another grammar's logic or imports from another grammar package
- Controls graph traversal (that's the engine)
- Knows about other grammars or cross-grammar connections
- Orchestrates its own boot sequence (that's the runtime)
- Contains app-specific handler code (that's the app)


### App

**What it is:** The declaration.
Chooses which pieces exist, how they're wired, what code runs.

**What it does:**
Declares pieces in YAML (blueprint.yaml, cli.yaml, pi-chat.yaml).
Writes handler functions, effect functions, external handlers.
Chooses which grammars to compose (app.yaml).
Declares cross-grammar connections.
Provides handler code at boot time via boot factory config.

**Owns:**
- Blueprint YAML files (`blueprint.yaml`, `cli.yaml`)
- Multi-grammar declaration (`app.yaml`)
- Handler code (`handlers/*.ts`)
- Effect handler code (`effects/*.ts`)
- External handler code (`externals/*.ts`)
- App-specific configuration (persistence, endpoints, environment)

**Never:**
- Implements graph logic or traversal
- Validates connection rules (that's the grammar)
- Orchestrates boot (that's the runtime)
- Imports from the engine directly
- Knows about other apps


## The Rules

### Dependency

**1. Dependencies flow downward. App → Grammar → Engine. Nothing depends upward.**
> `engine/package.json` has zero dependencies. `app-flow` depends only on `@vict/engine`. `gateway` depends only on `@vict/runtime`. The dependency graph is a DAG with engine at the bottom.

**2. Knowledge flows downward. The engine knows nothing. The grammar knows its domain. The app knows everything.**
> Engine stores `edge.scope` as an opaque string. Grammar interprets scope as flow boundary and filters by it. App declares which flow each connection belongs to.

### Engine

**3. The engine has zero opinions. No `if (node.type === ...)`. No domain knowledge.**
> `runtime.ts` passes every node to `grammar.processNode()` without inspecting its type. `grammar-slot.ts` delegates all validation and processing. There is no type-checking logic anywhere in the engine's 9 source files.

**4. The engine defines contracts. Everything else implements them.**
> `GrammarDefinition`, `ProcessResult`, `BootableGrammar`, `RunnableApp` — all defined in `engine/src/types.ts`. `AppGrammar`, `CliGrammar`, `PiServiceGrammar` all implement `GrammarDefinition`. Changing these interfaces is seismic.

**5. Loading is atomic. A failed load leaves nothing behind.**
> `loader.ts` calls `nodeSystem.clear()` and `edgeSystem.clear()` on every validation failure. `check()` builds temporary systems that are discarded after validation. No partial state. No half-built graphs.

### Grammar

**6. The grammar owns its YAML format. Parsing lives in the grammar package.**
> `js-yaml` is a dependency of `@vict/app-flow`, not `@vict/engine`. `parseBlueprint()` and `parseGrammar()` live in `app-flow/src/parser.ts`. The engine receives pre-parsed data objects, never raw YAML.

**7. The grammar owns the mechanism. The app provides the content.**
> `HandlerRegistry` is grammar code — it knows how to look up functions by name. Handler functions are app code — they're passed in via `createAppFlowEntry({ handlers: {...} })`. The grammar's function processor calls `registry.getHandler(handlerName)`. It knows how to look up, not what it finds.

**8. Grammars don't know about each other. Cross-grammar connections are declared by the app, routed by the runtime.**
> `messenger/app.yaml` declares `from: cli.action → to: app-flow.input`. `CombinedGrammar` validates and routes. Neither `@vict/app-flow` nor `@vict/cli` imports the other.

**9. Processors receive context, never reach for globals.**
> All 11 processors across all 3 grammars take a `ctx` parameter and use only what it provides. None import from their grammar class. None access global state. The context is their world.

**10. The runtime is grammar-agnostic. It operates through contracts, not grammar-specific code.**
> `runtime.ts` and `multi-runtime.ts` have zero grammar-specific imports. They operate entirely through `GrammarDefinition`, `BootableGrammar`, and `BootConfig`. A new grammar boots without runtime changes.

### App

**11. Declaration is data. Behavior is code. They never mix.**
> `blueprint.yaml` declares pieces, connections, and flows. `handlers/send-message.ts` implements behavior. No code embedded in YAML. No structure hardcoded in TypeScript.

**12. Handlers are just functions.**
> `function.ts` calls `ctx.handlerRegistry.getHandler(handlerName)` and invokes the result as `(payload, context)`. The handler is a plain `async (input, ctx) => result`. The grammar never inspects handler internals.

### Structure

**13. The same mechanism repeats at every scale.**
> `grammar.yaml` defines a type graph — types connecting to types. `blueprint.yaml` defines an instance graph — pieces connecting to pieces. `app.yaml` defines a grammar graph — grammars connecting to grammars. All produce the same shapes. The engine walks them all the same way.

**14. The engine runs one grammar. Multi-grammar is a runtime pattern.**
> `GrammarSlot.register()` replaces the previous grammar — one slot, one grammar. `CombinedGrammar` is a dispatcher that routes to sub-grammars and registers itself as that single grammar. The engine never knows it's running multiple grammars.

**15. Boot is a fixed lifecycle: preBoot → load → boot. Populate state, validate, activate. Always in that order.**
> `runtime.ts` calls `preBoot()` to populate pieces for validation, then `engine.load()` to validate and build the graph, then `boot()` to activate with edge access. Same sequence in `multi-runtime.ts`. Same hooks in all three grammars.

**16. Every grammar provides a boot factory. The runtime never constructs a grammar directly.**
> `createAppFlowEntry()` parses YAML, builds the grammar, wires the registry, and returns `{ grammar, parsedBlueprint }`. `createPiServiceEntry()` does the same. The runtime receives these entries without knowing how they were built.

**17. Events flow upward. Data flows down, results flow up.**
> Grammar emits events via `emitEvent()` → listeners. Runtime collects via `onGrammarEvent()`. Gateway exposes to consumers. No grammar ever knows who's listening or calls a consumer's methods.


## The Known Gaps

What we believe but haven't achieved yet.

### 1. pi-service depends on app-flow for shared infrastructure

**Should:** Shared grammar-level infrastructure (`DataLayer`, `parseBlueprint`) available without coupling to a specific grammar package.

**Today:** `pi-service/src/grammar.ts` imports `DataLayer` from `@vict/app-flow`. `pi-service/src/boot-factory.ts` imports `parseBlueprint` from `@vict/app-flow`. This is one grammar reaching into another grammar's package.

**Fix options:** Extract to shared `@vict/infra` package, or accept that the first grammar to implement infrastructure becomes the de facto shared package.

### 2. Boot sequence is convention, not enforcement

**Should:** Impossible to get the preBoot → load → boot order wrong.

**Today:** Correct in `runtime.ts` and `multi-runtime.ts`. Nothing prevents a consumer from calling `engine.load()` before `preBoot()`, which would validate against empty grammar state and pass invalid blueprints.

### 3. "What is a running app" has three interfaces

**Should:** One canonical interface, extended per layer.

**Today:** `RunnableApp` (engine) — `engine`, `inject`, `read`, `onEvent`. `AppInstance` (runtime) — adds `execute`, `inspect`, `check`, `onGrammarEvent`, `setFlow`. `Servable` (gateway) — `engine`, `execute`, `inspect`, `check`. Three overlapping interfaces across three packages.

### 4. Cross-grammar events have no type safety

**Should:** The runtime can type-check events from any grammar.

**Today:** `onGrammarEvent()` in `AppInstance` uses `any`. Grammar event types are hardcoded per grammar (`GrammarEventType` in app-flow, `PiChatEventType` in pi-service). A consumer listening to both needs to import both and cast manually.

### 5. Runtime lists @vict/app-flow as dependency but doesn't use it in code

**Should:** Runtime has no grammar dependencies.

**Today:** `@vict/app-flow` appears in `runtime/package.json` but is never imported by `runtime.ts` or `multi-runtime.ts`. Likely leftover from an earlier iteration.
