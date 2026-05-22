# Vict Architecture — The Complete Map

## The Linguistic Stack

Every concept has exactly one home.

| Linguistic Layer | What it does | Package | Owns |
|---|---|---|---|
| **Phonetics** | Raw marks exist. Delivery primitives. | `@vict/engine` | Nodes, edges, composition, delivery loop, delivery modes (sequential, parallel, suspended, collected) |
| **Phonology** | Which marks are real, which can touch, are contracts compatible | `@vict/grammar` | Type inventory, adjacency rules, contract compatibility checking |
| **Morphology** | How marks form meaningful units | `@vict/grammar` | Piece definitions, contract definitions, composition rules, properties |
| **Syntax** | How units form valid arrangements | `@vict/grammar` | Flow definitions, graph-level validation, cross-connections |
| **Orthography** | How to read and write it | `@vict/grammar` | YAML parsing (grammar.yaml, blueprint.yaml, app.yaml) |
| **Semantics** | What things DO when activated | `@vict/lang-*` | Processors, contract enforcement (handler output validation) |
| **Pragmatics** | Contextual behavior | `@vict/lang-*` | Effects (caching, auth, loading), data stores, handler registries |
| **Orchestration** | Boots and wires everything | `@vict/runtime` | Boot sequence, combined validator/processor, app instance |
| **Discourse** | Conversations with outsiders | `@vict/gateway` | HTTP API, request routing, CLI |
| **Communicative Competence** | Briefs agents | `@vict/agent` | Knowledge derivation, principles, communication protocols, templates |

---

## The Dependency Graph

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

**The rule: dependencies always point downward. Never upward. Never sideways between languages.**

---

## The Three Honest Amendments

The linguistic model is a compass, not a prison. Three places where reality required bending it:

### Amendment 1: Contracts are cross-cutting

Contracts don't fit in one layer. They span three:

```
grammar.yaml    → defines contract shapes (vocabulary — morphology)
validation      → checks contract compatibility (validation — phonology)
language module → enforces contracts at runtime (enforcement — semantics)
```

Validation checks shape compatibility ("does source output have all required fields target input expects?"). This is structural, not semantic — the engine validates shape, not meaning. But it is a broader mandate than pure adjacency.

### Amendment 2: Engine gains delivery primitives

The engine provides four delivery modes:

| Mode | What it does | Used by | On failure |
|---|---|---|---|
| **Sequential** | Deliver to targets one at a time. Default. | All standard pieces | Error stops the flow. `processError()` decides: stop, retry, or skip. |
| **Parallel** | Fire N targets simultaneously, await all. | Fan | One item fails → that item's error propagates. Other items continue. Join receives successful results + error signals. |
| **Suspended** | Pause execution, hold state, resume on signal or timeout. | Gate | Timeout fires the timeout branch with `{ __timedOut: true }` payload. Explicit timeout wire in the flow. |
| **Collected** | Accumulate K of N signals, emit when complete. | Join | Partial collection (some items errored) → join emits with `{ results: [...], errors: [...] }`. Both are present in the output. |

The engine doesn't know what fan, gate, or join ARE. It knows how to deliver in these modes. This is infrastructure, not interpretation — but the engine is slightly less dumb than "zero opinions."

Failure modes are part of the delivery primitive contract. Language modules that USE these primitives (fan, join, gate processors) know what to do with error signals. The engine just delivers them honestly.

### Amendment 3: Handler signatures are enforced

Handler output is validated against declared contracts at runtime by language module processors. Every handler call is wrapped in a contract check. If the handler returns the wrong shape, it throws.

Without enforcement, signatures are just stale documentation. With enforcement, the promise is honest and testable.

---

## Package-by-Package

### `@vict/engine` — Phonetics

```
engine/
  src/
    node.ts          NodeSystem — store and find nodes
    edge.ts          EdgeSystem — store and find edges (with indexes)
    composition.ts   CompositionSystem — nodes inside nodes (cycle-safe)
    runtime.ts       Runtime — delivery loop with primitives (sequential, parallel, suspended, collected)
    loader.ts        Loader — reads blueprint, builds graph
    engine.ts        GraphEngine — the public facade
    types.ts         All type definitions
    meta.ts          Raw self-facts for @vict/agent
    index.ts         Public API
```

Two plugs: `setValidator()` and `setProcessor()`. Higher layers fill them.

**Does NOT know:** which types are legal, what any type means, what data shapes are valid.

**Does know:** how to deliver in four modes, including failure handling for each. This is the engine's small opinion.

### `@vict/grammar` — Phonology + Morphology + Syntax + Orthography

Directory names use plain English, not linguistic jargon. The linguistic model lives in documentation, not in file paths. A contributor opening the package sees immediately what each directory does.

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
      grammar-parser.ts    Parses grammar.yaml → phonology + contracts
      blueprint-parser.ts  Parses blueprint.yaml → pieces, flows, effects
      app-parser.ts        Parses app.yaml → manifest
      module-parser.ts     Parses module YAML
    boot/
      boot-data.ts         BootData, ParsedBlueprint types
      phonology-merger.ts  Merges phonologies for multi-language apps
    meta-types.ts          PackageMeta contract (used by all packages' meta.ts)
    meta.ts                Raw self-facts
    types.ts               Re-exports
    index.ts               Public API
```

**Does NOT know:** what any type does when activated, what caching means.

**Does know:** what types exist, which can connect, what contract shapes look like, whether two contracts are compatible.

### `@vict/lang-*` — Semantics + Pragmatics

```
lang-[name]/
  grammar.yaml              ← phonology + contracts
  src/
    module.ts               ← LanguageModule (entry point)
    meta.ts                 ← raw self-facts
    processors/             ← one per type (semantics + contract enforcement)
      [type].ts
    effects.ts              ← caching, auth, loading (pragmatics)
    state.ts                ← data stores (pragmatics)
    bridge.ts               ← SDK wrapper (pragmatics)
    types.ts
    index.ts
```

**Does NOT know:** how to validate connections, how to parse YAML, what other languages exist.

**Does know:** what each type does when activated, whether handler output matches declared contracts, how to manage state and effects.

**Key rule:** Language modules can only import `@vict/engine` and `@vict/grammar`. Never `@vict/runtime`. Never other language modules.

### `@vict/runtime` — Orchestration

```
runtime/
  src/
    combined-validator.ts   Wraps PhonologyEngine as engine Validator
    combined-processor.ts   Routes processNode to owning language
    boot.ts                 boot() for single-language apps
    multi-boot.ts           bootMulti() for multi-language apps
    app-instance.ts         AppInstance / MultiAppInstance
    meta.ts
    types.ts
    index.ts
```

### `@vict/agent` — Communicative Competence

```
agent/
  src/
    knowledge/
      derive.ts             Walks live system, merges with meta.ts
      static.ts             Derives from files alone (no running app needed)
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
    context.ts              buildContext(app, register) and buildStatic(dir, register)
    trace.ts                Graph tracing from a piece
    types.ts
    index.ts
```

### `@vict/gateway` — Discourse

```
gateway/
  src/
    gateway.ts              serve() function, HTTP server, routing
    types.ts                Servable interface, options
    cli.ts                  Boots from app.yaml, serves
    meta.ts
    index.ts
```

---

## The `meta.ts` Contract

Every package has one. The shared type lives in `@vict/grammar`:

```ts
interface PackageMeta {
  layer: string;
  role: string;
  typeDescriptions?: Record<string, string>;
  procedures?: Record<string, {
    steps: string[];
    files: string[];
    pitfalls?: string[];
  }>;
  rules?: string[];
}
```

80% of agent knowledge is derived from live data. `meta.ts` contains only what cannot be derived — type descriptions (~1 line each), procedures (small), rules (short).

---

## The Governance Test

**"Does this file know something from a higher layer?"**

| Concern | Correct home |
|---|---|
| Store a raw node | `@vict/engine` |
| Deliver in parallel | `@vict/engine` |
| Handle delivery failure (fan item fails, gate timeout, join partial) | `@vict/engine` |
| Collect multiple signals | `@vict/engine` |
| Check if a type is real | `@vict/grammar` |
| Check if two types can connect | `@vict/grammar` |
| Check if contracts are compatible | `@vict/grammar` |
| Define what a contract looks like | `@vict/grammar` |
| Define what a piece IS | `@vict/grammar` |
| Validate flow structure | `@vict/grammar` |
| Parse YAML | `@vict/grammar` |
| Process a node when activated | `@vict/lang-*` |
| Enforce handler output contract | `@vict/lang-*` |
| Run auth before processing | `@vict/lang-*` |
| Cache a result | `@vict/lang-*` |
| Store data between activations | `@vict/lang-*` |
| Bridge to external SDK | `@vict/lang-*` |
| Boot the app | `@vict/runtime` |
| Merge multiple languages | `@vict/runtime` |
| Derive knowledge from live data | `@vict/agent` |
| Derive knowledge from static files | `@vict/agent` |
| Assemble agent context | `@vict/agent` |
| Serve over HTTP | `@vict/gateway` |

---

## The App — The Sentence, Not The Language

The app is NOT a framework package. It's what you BUILD with the framework.

In the linguistic analogy: the framework is English. The app is a novel written in English. English is not a novel. A novel is written IN English.

```
Framework packages (the language — you install these)
  @vict/engine, @vict/grammar, @vict/lang-*, @vict/runtime, @vict/agent, @vict/gateway

Your app (the sentence — you write this)
  YAML files + handlers + components
```

### What the app contains

```
my-app/
  app.yaml                ← THE MANIFEST (always 1 file)
  blueprint.yaml          ← default language graph
  [lang]-blueprint.yaml   ← additional language graphs
  layout.yaml             ← spatial layout

  src/
    handlers/             ← business logic (for lang-app)
    components/           ← UI components
    routes/
      +page.server.ts     ← reads YAMLs from disk (auto-generated)
      +page.svelte        ← boots the app (auto-generated)
```

**Formula:** YAML files = 1 (app.yaml) + number of languages used.

### boot.ts is dead

In v1, every app wrote a boot.ts that manually created grammar entries and wired them together:

```ts
// v1 — every app, every time (DEAD)
const appEntry = createAppFlowEntry({ ... });
const aiEntry = createPiServiceEntry({ ... });
const app = await bootMulti({ grammars: { app: appEntry, ai: aiEntry } });
```

In v2, the runtime reads `app.yaml` and boots everything. No boot code. No per-language factories. One boot path for all apps:

```ts
// v2 — the runtime does it all
const app = await boot(appYaml);
```

The runtime discovers which languages are installed, parses their grammars, merges their phonologies, loads their blueprints, and runs the full lifecycle. The app just provides YAML + handlers + components.

### What you actually write

```
YAML files     → declare what you want (the graph)
handlers/      → your business logic (what things DO)
components/    → your UI (what things LOOK LIKE)
```

Everything else is framework. You never touch boot code. You never touch framework internals.

---

## The Ecosystem — Optional Companion Packages

These are NOT part of the framework core. They're optional adapters that sit beside the app, translating Vict's output to specific UI frameworks. The framework doesn't know they exist.

| Package | What it does | Used by |
|---|---|---|
| `@vict/kit-svelte` | SvelteKit wiring: `loadYamls()`, `useVictStore()`, `wireNavigation()` | Apps using SvelteKit |
| `@vict/adapter-dockview` | Translates resolved layout tree → dockview API calls | Apps using dockview for panel layout |
| `@vict/adapter-react` | Translates resolved layout tree → React components | Apps using React (future) |

The app imports these, not the other way around. They're glue between Vict's output and the UI world. Different apps can use different adapters or none at all.

```ts
// In the app — using kit-svelte utilities
import { useVictStore, wireNavigation } from '@vict/kit-svelte';
const { storeData, inject } = useVictStore(app);
wireNavigation(app, goto);
```

---

## The Boot Sequence

```
1.  Read app.yaml
2.  Load language modules
3.  Register phonologies (types + adjacency + contracts)
4.  Parse blueprints
5.  Pre-boot languages (populate state before validation)
6.  Merge engine data (nodes + edges from all blueprints)
7.  Create engine + plug in validator (phonology) and processor (combined)
8.  Load merged blueprint
      → validation checks: type existence, adjacency, contract compatibility
      → if anything fails: nothing loads (atomic)
9.  Boot languages (full init with engine access)
10. Return running app
```

One path. All apps. No per-language boot factories.

---

## The Complete Analogy Map

```
Linguistics              Vict Package              Produces
──────────────────────────────────────────────────────────────
Phonetics            →   @vict/engine             Raw nodes, edges, delivery primitives
Phonology            →   @vict/grammar            Type inventory, adjacency, contract compatibility
Morphology           →   @vict/grammar            Piece definitions, contract definitions
Syntax               →   @vict/grammar            Flow validation, graph-level rules
Orthography          →   @vict/grammar            YAML parsing
Semantics            →   @vict/lang-*             Processors, contract enforcement
Pragmatics           →   @vict/lang-*             Effects, state, handlers
Orchestration        →   @vict/runtime            Boot, merge, wire
Discourse            →   @vict/gateway            HTTP conversations
Metalanguage         →   meta.ts (each package)   Raw self-facts
Communicative        →   @vict/agent              Agent context assembly
  Competence
```

Every concept has one home. Every home has one job. Dependencies always flow downward. The model bends in three honest places — and the bends are documented above.
