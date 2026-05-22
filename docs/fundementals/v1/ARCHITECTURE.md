# Vict Architecture — The Complete Map

## The Linguistic Stack

Every concept has exactly one home.

| Linguistic Layer | What it does | Package | Owns |
|---|---|---|---|
| **Phonetics** | Raw marks exist | `@vict/engine` | Nodes, edges, composition, delivery loop |
| **Phonology** | Which marks are real, which can touch | `@vict/grammar` | Type inventory, adjacency rules, edge validation |
| **Morphology** | How marks form meaningful units | `@vict/grammar` | Piece definitions, composition rules, properties |
| **Syntax** | How units form valid arrangements | `@vict/grammar` | Flow definitions, graph-level validation, cross-connections |
| **Orthography** | How to read and write it | `@vict/grammar` | YAML parsing (grammar.yaml, blueprint.yaml, app.yaml) |
| **Semantics** | What things DO when activated | `@vict/lang-*` | Processors — one per type |
| **Pragmatics** | Contextual behavior | `@vict/lang-*` | Effects (caching, auth, loading), data stores, handler registries |
| **Orchestration** | Boots and wires everything | `@vict/runtime` | Boot sequence, combined validator/processor, app instance |
| **Discourse** | Conversations with outsiders | `@vict/gateway` | HTTP API, request routing, CLI |
| **Communicative Competence** | Briefs agents | `@vict/agent` | Knowledge derivation, principles, communication protocols, templates |

---

## The Dependency Graph

```
ara-studio (the app)
  │
  ├── @vict/gateway ──────────→ @vict/agent ────────→ @vict/runtime
  │                               │                      │
  │                               ├── @vict/grammar      ├── @vict/engine
  │                               └── @vict/engine       │
  │                                                      └── reads lang-*
  │
  ├── @vict/lang-app ──────→ @vict/grammar ──→ @vict/engine
  ├── @vict/lang-ai  ──────→ @vict/grammar ──→ @vict/engine
  ├── @vict/lang-space ────→ @vict/grammar ──→ @vict/engine
  └── @vict/runtime ───────→ @vict/engine + @vict/grammar
```

**The rule: dependencies always point downward. Never upward. Never sideways between languages.**

Expanded:

```
@vict/engine       depends on: nothing
@vict/grammar      depends on: @vict/engine
@vict/lang-app     depends on: @vict/engine, @vict/grammar
@vict/lang-ai      depends on: @vict/engine, @vict/grammar
@vict/lang-space   depends on: @vict/engine, @vict/grammar
@vict/runtime      depends on: @vict/engine, @vict/grammar
@vict/agent        depends on: @vict/engine, @vict/grammar, @vict/runtime
@vict/gateway      depends on: @vict/runtime, @vict/agent
```

---

## Package-by-Package

### `@vict/engine` — Phonetics

**"A mark on the page."**

Stores raw nodes and edges. Delivers data along edges it doesn't understand. Emits events it doesn't react to.

```
engine/
  src/
    node.ts          NodeSystem — store and find nodes
    edge.ts          EdgeSystem — store and find edges (with incoming/outgoing indexes)
    composition.ts   CompositionSystem — nodes inside nodes (cycle-safe)
    runtime.ts       Runtime — the delivery loop (inject → process → deliver → repeat)
    loader.ts        Loader — reads blueprint, builds graph, validates
    engine.ts        GraphEngine — the public facade
    types.ts         All type definitions
    meta.ts          Raw self-facts for @vict/agent
    index.ts         Public API
```

**Key rule:** The engine has two plugs — `setValidator()` and `setProcessor()`. Higher layers fill them. The engine asks questions and trusts the answers.

**Does NOT know:** which types are legal, what any type means, which connections are valid.

### `@vict/grammar` — Phonology + Morphology + Syntax + Orthography

**"The dictionary and rulebook."**

```
grammar/
  src/
    phonology/
      phonology.ts         PhonologyEngine — type validation, adjacency checking
      types.ts             PhonologyDefinition
    morphology/
      piece.ts             Piece definitions, composition validation
      types.ts             Piece, Connection, Flow types
    syntax/
      flow.ts              Flow definitions, flow validation
      graph-validator.ts   Full graph validation (orphans, sources, structure)
    orthography/
      grammar-parser.ts    Parses grammar.yaml → phonology data
      blueprint-parser.ts  Parses blueprint.yaml → pieces, flows, effects
      app-parser.ts        Parses app.yaml → manifest
      module-parser.ts     Parses module YAML
      yaml-utils.ts        Shared YAML loading
    boot/
      boot-data.ts         BootData, ParsedBlueprint types
      phonology-merger.ts  Merges phonologies for multi-language apps
    meta-types.ts          PackageMeta contract (used by all packages' meta.ts)
    meta.ts                Raw self-facts for @vict/agent
    types.ts               Re-exports
    index.ts               Public API
```

**Key rule:** Grammar defines what types exist and how they connect. It does NOT know what any type does when activated.

**Does NOT know:** what happens when a node is processed, what caching means, what a handler is.

### `@vict/lang-*` — Semantics + Pragmatics

**"What things mean and how they behave in context."**

Each language module follows the same template:

```
lang-[name]/
  grammar.yaml              ← phonology declaration (types, connections, effects)
  src/
    module.ts               ← LanguageModule implementation (the entry point)
    meta.ts                 ← raw self-facts for @vict/agent
    processors/             ← one file per type (semantics)
      [type-a].ts
      [type-b].ts
    effects.ts              ← caching, auth, loading (pragmatics) — optional
    state.ts                ← data stores (pragmatics) — optional
    bridge.ts               ← external SDK wrapper (pragmatics) — optional
    types.ts                ← language-specific type definitions
    index.ts                ← public API
```

**Key rule:** Language modules can only import `@vict/engine` and `@vict/grammar`. Never `@vict/runtime`. Never other language modules.

**Current languages:**
- `@vict/lang-app` — app logic (input, function, data, output, external)
- `@vict/lang-ai` — AI chat via Pi SDK (chat-input, agent, chat-store, session-control)
- `@vict/lang-space` — spatial layout (container, area, overlay)

### `@vict/runtime` — Orchestration

**"The speaker."**

Boots the app from `app.yaml`. Merges languages. Wires everything together.

```
runtime/
  src/
    combined-validator.ts   Wraps PhonologyEngine as engine Validator
    combined-processor.ts   Routes processNode to owning language
    boot.ts                 boot() for single-language apps
    multi-boot.ts           bootMulti() for multi-language apps
    app-instance.ts         AppInstance / MultiAppInstance
    meta.ts                 Raw self-facts for @vict/agent
    types.ts
    index.ts
```

**Key rule:** Runtime knows about all packages above it. It's the only package that does. But it has no opinions about what any type means.

### `@vict/agent` — Communicative Competence

**"The cultural advisor."**

Assembles facts from all packages into agent-ready context. Knows the model, the principles, the patterns.

```
agent/
  src/
    knowledge/
      derive.ts             Walks live system, merges with meta.ts
      build.ts              Assembles knowledge section
    principles/
      principles.ts         The model, governance, layer rules
    communication/
      protocols.ts          API surface, interaction patterns
    templates/
      collect.ts            Collects templates from each language
      registry.ts           Template library
    registers/
      registers.ts          Named bundles (build, debug, orient, onboard)
      assemble.ts           Assembles a register into one response
    context.ts              buildContext(app, register) — the main entry
    trace.ts                Graph tracing from a piece
    types.ts
    index.ts
```

**Key rule:** Agent doesn't build apps. It briefs agents. It reads `meta.ts` from all packages, derives knowledge from live data, and assembles configurable context bundles.

### `@vict/gateway` — Discourse

**"The pipe."**

Serves the running app over HTTP. Routes requests. Delivers responses.

```
gateway/
  src/
    gateway.ts              serve() function, HTTP server, routing
    types.ts                Servable interface, options
    cli.ts                  Boots app from app.yaml, serves it
    meta.ts                 Raw self-facts
    index.ts                Public API
```

**Key rule:** Gateway has zero intelligence. It routes. It calls `@vict/agent` for context. It calls the `Servable` app for execution. It delivers JSON.

---

## The `meta.ts` Contract

Every package has one. The one shared type lives in `@vict/grammar`:

```ts
interface PackageMeta {
  layer: string;                              // which linguistic layer
  role: string;                               // what this package does
  typeDescriptions?: Record<string, string>;  // what each type does (language modules only)
  procedures?: Record<string, {               // how to extend this package
    steps: string[];
    files: string[];
    pitfalls?: string[];
  }>;
  rules?: string[];                           // what's NOT allowed
}
```

**80% of agent knowledge is derived from live data.** The `meta.ts` only contains what cannot be derived — type descriptions (~1 line each), procedures (small), and rules (short).

---

## The Governance Test

**"Does this file know something from a higher layer?"**

If yes, it's in the wrong package.

| Concern | Correct home |
|---|---|
| Store a raw node | `@vict/engine` |
| Check if a type is real | `@vict/grammar` |
| Check if two types can connect | `@vict/grammar` |
| Define what a piece IS | `@vict/grammar` |
| Validate flow structure | `@vict/grammar` |
| Parse YAML | `@vict/grammar` |
| Process a node when activated | `@vict/lang-*` |
| Cache a result | `@vict/lang-*` |
| Run auth check | `@vict/lang-*` |
| Store data between activations | `@vict/lang-*` |
| Bridge to external SDK | `@vict/lang-*` |
| Boot the app | `@vict/runtime` |
| Merge multiple languages | `@vict/runtime` |
| Serve over HTTP | `@vict/gateway` |
| Assemble agent context | `@vict/agent` |
| Derive knowledge from live data | `@vict/agent` |

---

## The App (Not a Framework Package)

The app is what you BUILD with the framework. It's the sentence, not the language.

```
my-app/
  app.yaml                ← THE MANIFEST (always 1 file)
  blueprint.yaml          ← default language graph
  [lang]-blueprint.yaml   ← additional language graphs
  layout.yaml             ← spatial layout (if using lang-space)

  src/
    handlers/             ← business logic (for lang-app)
    components/           ← UI components
    routes/
      +page.server.ts     ← reads YAMLs from disk (auto-generated)
      +page.svelte        ← boots the app (auto-generated)
    app.html
    app.css
```

**Formula:** YAML files = 1 (app.yaml) + number of languages used.

**boot.ts is dead.** The runtime reads `app.yaml` and boots everything. The app just provides YAML + handlers + components.

---

## The Boot Sequence

```
1. Read app.yaml
   "This app uses languages 'app', 'ai', 'space' with these blueprints."

2. Load language modules
   createAppLanguage(), createAiLanguage(), createSpaceLanguage()

3. Register phonologies
   phonologyEngine.register(lang.phonology) for each language
   Checks for type conflicts. Registers cross-connections.

4. Parse blueprints
   parseBlueprint() for each blueprint file listed in app.yaml

5. Pre-boot languages
   lang.preBoot({ pieces, flows }) — populate state before validation

6. Merge engine data
   mergedNodes = [...all blueprint nodes]
   mergedEdges = [...all blueprint edges]

7. Create engine + plug in validator and processor
   engine.setValidator(phonologyEngine)
   engine.setProcessor(combinedProcessor)

8. Load merged blueprint
   engine.load({ nodes: merged, edges: merged })
   During load: phonology validates every edge and the full graph

9. Boot languages (post-load)
   lang.boot(data, { getOutgoing }) — full init with engine access

10. Return running app
    { inject, read, onEvent, inspect, execute, ... }
```

---

## The Complete Analogy Map

```
Linguistics              Vict Package              Produces
──────────────────────────────────────────────────────────────
Phonetics            →   @vict/engine             Raw nodes, edges, delivery
Phonology            →   @vict/grammar            Type inventory, adjacency
Morphology           →   @vict/grammar            Piece definitions
Syntax               →   @vict/grammar            Flow validation
Orthography          →   @vict/grammar            YAML parsing
Semantics            →   @vict/lang-*             Processors (what things do)
Pragmatics           →   @vict/lang-*             Effects, state, handlers
Orchestration        →   @vict/runtime            Boot, merge, wire
Discourse            →   @vict/gateway            HTTP conversations
Metalanguage         →   meta.ts (each package)   Raw self-facts
Communicative        →   @vict/agent              Agent context assembly
  Competence
```

Every concept has one home. Every home has one job. Dependencies always flow downward.
