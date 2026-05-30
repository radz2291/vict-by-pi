# Vict Architecture — The Complete Map

## The Layer Stack

Every concern has exactly one home.

| Layer | What it does | Package |
|---|---|---|
| **Delivery** | Raw nodes and edges. Delivery loop. Four delivery modes. Live editing. Piece testing. | `@vict/engine` |
| **Types** | Which types exist. Which can connect. Contract compatibility. | `@vict/grammar` |
| **Shapes** | Piece definitions. Contract definitions. Composition rules. | `@vict/grammar` |
| **Structure** | Flow definitions. Graph-level validation. Cross-connections. | `@vict/grammar` |
| **Parsing** | YAML reading and writing. grammar.yaml, blueprint.yaml, app.yaml. | `@vict/grammar` |
| **Processing** | What types DO when activated. Contract enforcement. Behaviors. Error paths. | `@vict/lang-*` |
| **Context** | Effects (caching, auth, loading). Data stores. Handler registries. | `@vict/lang-*` |
| **Boot** | App lifecycle. Language merging. HTTP serving. Edit routing. | `@vict/runtime` |
| **Briefing** | Agent context. Grammar merging. Live state. Graph tracing. | `@vict/agent` |

---

## The Dependency Graph

```
@vict/engine       depends on: nothing
@vict/grammar      depends on: @vict/engine
@vict/lang-app     depends on: @vict/engine, @vict/grammar
@vict/lang-ai      depends on: @vict/engine, @vict/grammar
@vict/lang-space   depends on: @vict/engine, @vict/grammar
@vict/runtime      depends on: @vict/engine, @vict/grammar

── adapters (edge, optional) ──

@vict/agent        depends on: @vict/engine, @vict/grammar
@vict/kit-svelte   depends on: @vict/lang-space, @vict/runtime, dockview-core, svelte
```

**The rule: dependencies always point downward. Never upward. Never sideways between languages.**

---

## Package-by-Package

### `@vict/engine` — Delivery

```
engine/
  src/
    node.ts          NodeSystem — store and find nodes
    edge.ts          EdgeSystem — store and find edges (with indexes)
    composition.ts   CompositionSystem — nodes inside nodes (cycle-safe)
    runtime.ts       Runtime — delivery loop with four modes
    editor.ts        Editor — live editing with incremental validation
    loader.ts        Loader — reads blueprint, builds graph
    engine.ts        GraphEngine — the public facade
    types.ts         All type definitions
    index.ts         Public API
```

Three plugs: `setValidator()`, `setProcessor()`, `setEditor()`. Higher layers fill them.

**Does NOT know:** which types are legal, what any type means, what data shapes mean.

**Does know:** how to deliver in four modes (sequential, parallel, suspended, collected), how to add/remove nodes and edges incrementally, how to test one piece in isolation.

### `@vict/grammar` — Types + Shapes + Structure + Parsing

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
      grammar-parser.ts    Parses grammar.yaml → types + contracts + guide
      blueprint-parser.ts  Parses blueprint.yaml → pieces, flows, effects
      app-parser.ts        Parses app.yaml → manifest
    boot/
      boot-data.ts         BootData, ParsedBlueprint types
      type-merger.ts       Merges type inventories for multi-language apps
    types.ts
    index.ts
```

**Does NOT know:** what any type does when activated, what caching means.

**Does know:** what types exist, which can connect, what contract shapes look like, whether two contracts are compatible.

### `@vict/lang-app` — Processing + Context (application flows)

```
lang-app/
  grammar.yaml              ← 8 types: source, function, sink, store, external, fan, gate, join
  playbooks/                ← reusable workflow patterns (YAML)
    data-flow.yaml           ← search, store, pipeline, notification patterns
    control-flow.yaml        ← approval, parallel processing patterns
    error-handling.yaml      ← error routing patterns
  src/
    module.ts               ← LanguageModule implementation
    processors/             ← one per type
      source.ts
      function.ts           ← behavior + handler + contract enforcement + error paths
      sink.ts
      store.ts               ← state management
      external.ts            ← external system calls
      fan.ts                 ← uses parallel delivery
      gate.ts                ← uses suspended delivery
      join.ts                ← uses collected delivery
    behaviors.ts            ← 7 built-in behavior implementations
    state.ts                ← reactive store implementation
    handler-registry.ts     ← named handler lookup
    effects.ts              ← pre/wrap/post effect runner
    params.ts               ← expression resolution
    types.ts
    index.ts
```

**Does NOT know:** how to validate connections, how to parse YAML, what other languages exist.

**Does know:** what each type does when activated, whether handler output matches declared contracts, how to manage state and effects, how to run built-in behaviors.

**Key rule:** Language modules can only import `@vict/engine` and `@vict/grammar`. Never `@vict/runtime`. Never other language modules.

### `@vict/runtime` — Boot + Merge + HTTP

```
runtime/
  src/
    combined-validator.ts   Wraps grammar validation as engine Validator
    combined-processor.ts   Routes processNode to owning language
    combined-editor.ts      Routes edit validation to grammar
    combined-grammar.ts     GrammarDefinition dispatcher for multi-boot
    boot.ts                 boot() for single-language apps
    multi-boot.ts           bootMulti() for multi-language apps
    multi-runtime.ts        Multi-runtime orchestration
    runtime.ts              Runtime single-language orchestration
    app-instance.ts         AppInstance / MultiAppInstance
    playbook-loader.ts      Scans language dirs, loads playbooks/*.yaml
    http.ts                 HTTP server, routing, JSON serialization
    cli.ts                  CLI: boots from app.yaml, serves
    types.ts
    index.ts
```

**Does NOT know:** what any type means, how to validate types, how to process nodes.

**Does know:** how to read app.yaml, discover language modules, merge their type systems, run the boot lifecycle, load playbooks, serve HTTP, route edit/test/execute/playbook requests.

### `@vict/agent` — Briefing + Operator + CLI

```
agent/
  src/
    briefing.ts             Merges grammar.yaml + live state into one response
    trace.ts                Follows live graph from a piece, includes contracts
    protocols.ts            Interaction patterns: build, debug, iterate, onboard, playbook, heal
    operator.ts              Typed HTTP client for every Vict endpoint + playbook methods
    healer.ts                Diagnose broken pieces + apply safe fixes
    cli.ts                   CLI shell over the operator (21 commands)
    types.ts                 Briefing, TraceResult, Operator, Playbook, Healer types
    index.ts
```

**Does NOT know:** how to process nodes, how to validate, how to boot.

**Does know:** how to read grammar.yaml from any language module, how to query live state from the running engine, how to trace the graph from any piece, how to assemble interaction protocols, how to call every HTTP endpoint via the Operator, how to browse and apply playbooks, how to run CLI commands.

---

## The Boot Sequence

```
1.  Read app.yaml
2.  Load language modules (declared in app.yaml)
3.  Register type inventories (types + adjacency + contracts)
4.  Parse blueprints (declared in app.yaml)
5.  Pre-boot languages (populate state before validation)
6.  Merge engine data (nodes + edges from all blueprints)
7.  Create engine + plug in validator, processor, editor
8.  Load merged blueprint
      → validation checks: type existence, adjacency, contract compatibility
      → if anything fails: nothing loads (atomic)
9.  Boot languages (full init with engine access)
10. Start HTTP server
11. Return running app
```

One path. All apps. No per-language boot factories.

---

## The Live Editing Flow

```
Agent sends POST /edit
    │
    ▼
Runtime receives the edit batch
    │
    ▼
For each addition:
    │
    ├── piece: ask grammar (via Editor plug) "is this piece valid?"
    │   → type exists? required properties? contracts declared?
    │
    ├── wire: ask grammar "is this wire valid?"
    │   → type pair allowed? contract compatible? no cycles?
    │
    ▼
For each removal:
    │
    ├── wire: warn if piece orphaned
    ├── piece: refuse if wires still connected
    │
    ▼
If all valid → apply all changes atomically
    │
    ├── engine.addNode / engine.addEdge / engine.removeNode / engine.removeEdge
    ├── stores preserved
    ├── gates preserved
    ├── join partial collections preserved
    │
    ▼
Return { applied: true, changes: [...], state: { preserved: true } }
```

If anything fails: `{ applied: false, errors: [...] }`. Running graph untouched.

---

## The Piece Test Flow

```
Agent sends POST /test/validate-order { payload: {...} }
    │
    ▼
Runtime looks up the piece
    │
    ▼
Calls the owning language's processor
    │   → passes the payload
    │   → no graph traversal
    │   → no state mutation
    │   → no event emission
    │
    ▼
Returns:
    │
    { output: {...},                    ← what the piece produced
      targets: [...],                   ← where signal would flow
      contract: { valid: true/false },  ← did output match declared contract?
      sideEffects: false,               ← guaranteed
      duration: 3 }                     ← milliseconds
```

Pure evaluation. Safe to call anytime. No side effects.

---

## The Error Path Flow

```
A handler throws during POST /execute
    │
    ▼
Language processor catches the error
    │
    ▼
Checks for error-output wires (wires with error: true)
    │
    ├── Error wires found:
    │   ├── Constructs error-signal { pieceId, error, payload, timestamp }
    │   ├── Returns targets pointing to error wires
    │   └── Error handler processes the error-signal (can be a behavior: call Slack, write log)
    │
    └── No error wires:
        └── Re-throws. Flow stops. Error appears in event log.
```

---

## The App — The Sentence, Not The Language

The app is NOT a framework package. It's what you BUILD with the framework.

```
my-app/
  app.yaml                ← THE MANIFEST (always 1 file)
  blueprint.yaml          ← default language graph
  [lang]-blueprint.yaml   ← additional language graphs
  layout.yaml             ← spatial layout

  src/
    handlers/             ← business logic
    components/           ← UI components
    routes/
      +page.server.ts     ← reads YAMLs from disk (auto-generated)
      +page.svelte        ← boots the app (auto-generated)
```

**Formula:** YAML files = 1 (app.yaml) + number of languages used.

### boot.ts is dead

```ts
// v1 — every app, every time (DEAD)
const appEntry = createAppFlowEntry({ ... });
const aiEntry = createPiServiceEntry({ ... });
const app = await bootMulti({ grammars: { app: appEntry, ai: aiEntry } });

// v2 — the runtime does it all
const app = await boot(appYaml);
```

### What you actually write

```
YAML files     → declare what you want (the graph)
handlers/      → your business logic (only for novel operations)
components/    → your UI (what things look like)
```

Everything else is framework. You never touch boot code. You never touch framework internals.

---

## The Ecosystem — Adapters

Adapters consume framework output and translate it for a specific audience. They are not part of the execution path. The core doesn't know they exist. They depend on core packages; core never depends on them.

### `@vict/agent` — AI Agent Adapter

Translates framework output for AI agents. Briefing, trace, operator, CLI, healer, protocols.

```
agent/
  src/
    briefing.ts             Merges grammar.yaml + live state into one response
    trace.ts                Follows live graph from a piece, includes contracts
    protocols.ts            Interaction patterns: build, debug, iterate, onboard, playbook, heal
    operator.ts             Typed HTTP client for every Vict endpoint + playbook methods
    healer.ts               Diagnose broken pieces + apply safe fixes
    cli.ts                  CLI shell over the operator (21 commands)
    scaffold.ts             Bootstraps new app directories from language setup declarations
    types.ts                Briefing, TraceResult, Operator, Playbook, Healer types
    index.ts
```

**Depends on:** `@vict/engine`, `@vict/grammar`

**Does NOT know:** how to process nodes, how to validate, how to boot.

**Does know:** how to read grammar.yaml, query live state, trace the graph, assemble interaction protocols, call every HTTP endpoint, browse and apply playbooks, run CLI commands.

### `@vict/kit-svelte` — Svelte UI Adapter

Translates framework output for human-facing SvelteKit apps. Layout rendering via dockview, panel components, store subscription, boot helper.

```
kit-svelte/
  adapter.yaml            Static metadata for scaffold + agent discovery
  templates/              Files scaffold copies into new apps
    svelte.config.js
    vite.config.ts
    app.html
    app.css
    +page.server.ts
    +page.svelte
  src/
    adapter.ts              ResolvedTree → dockview grid JSON
    panel-renderer.ts       dockview panel factory + callback registry
    item-renderer.ts        Shared RenderableItem → Svelte rendering
    panels/
      ItemPanel.svelte      Vertical scrollable items, optional collapse + input
      TabbedPanel.svelte    Tab bar + tab content
      BarPanel.svelte       Horizontal strip (top/bottom bar)
      Overlay.svelte        Overlay content with anchor positioning
      OverlayHost.svelte    Overlay stacking + positioning manager
    boot.ts                 SvelteKit boot helper (bootVict)
    index.ts                Public exports
```

**Depends on:** `@vict/lang-space`, `@vict/runtime`, `dockview-core`, `svelte`

**Does NOT know:** how to process nodes, how to validate types, what any grammar type means internally.

**Does know:** how to resolve a Screen into a ResolvedTree, how to translate ResolvedTree into dockview layout JSON, how to render RenderableItems as Svelte components, how to subscribe to store change events, how to boot a multi-language app.

**Declarares its surface via `adapter.yaml`:** a static metadata file read by scaffold (for project generation with `--adapter`) and agents (for discovery). Contains: identity, dependencies, scaffold condition (when to activate), template files, and usage guide. Not enforced at runtime — adapters don't plug into the engine.

**Panel routing is property-driven, not name-driven:**

| Area has... | Panel component |
|---|---|
| `tab-bar` items | `TabbedPanel` |
| `sticky: 'top'` or `sticky: 'bottom'` or fixed `height` | `BarPanel` |
| Otherwise | `ItemPanel` |

The app imports adapters, not the other way around. Different apps can use different adapters or none. A plain Svelte app without dockview doesn't need kit-svelte. A React app would need a different adapter.
