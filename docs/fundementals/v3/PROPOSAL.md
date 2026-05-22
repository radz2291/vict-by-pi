# Vict — The Graph Application Platform

## Vision

**Vict is a platform where you describe your application as a graph in YAML, plug in language modules that give your nodes meaning, and the runtime executes it.**

You don't write control flow. You don't wire event listeners. You draw a graph on paper and the paper reads itself aloud.

The organizational principle that keeps this from becoming spaghetti as it grows is the **linguistic model** — layers of abstraction, each knowing only the layer below, never looking up, never skipping.

---

## The Model

```
┌──────────────────┐
│   PRAGMATICS      │  "In THIS situation, behave differently"
│                  │  Caching. Auth. Loading. Retry. Contract enforcement.
├──────────────────┤
│   SEMANTICS       │  "When activated, this DOES something"
│                  │  Processors. One per type. Pure transformation logic.
├──────────────────┤
│   SYNTAX          │  "These words form a valid sentence"
│                  │  Flows. Wire structure. Graph-level rules.
├──────────────────┤
│   MORPHOLOGY      │  "These sounds form a meaningful unit"
│                  │  Pieces. Contracts. Properties. Composition.
├──────────────────┤
│   PHONOLOGY       │  "Is this a real sound? Can these sounds touch?"
│                  │  Types. Adjacency rules. Contract compatibility.
├──────────────────┤
│   PHONETICS       │  "A mark on the page"
│                  │  Raw nodes. Raw edges. Delivery primitives.
└──────────────────┘
```

**The rule: each layer only talks to the layer below it.**

But the model is a compass, not a prison. It bends where reality requires it, and the bends are explicit. Three honest amendments are documented at the end of this proposal.

---

## The Package Map

```
  Package              Layers                Depends on
  ────────────────────────────────────────────────────────────
  @vict/engine         Phonetics             nothing
  @vict/grammar        Phonology → Syntax    @vict/engine
                       Orthography
  @vict/lang-*         Semantics             @vict/grammar
                       Pragmatics            @vict/engine
  @vict/runtime        Orchestration         @vict/engine + @vict/grammar
  @vict/agent          Communicative         @vict/engine + @vict/grammar + @vict/runtime
                         Competence
  @vict/gateway        Discourse             @vict/runtime + @vict/agent
```

**Dependency direction: always downward. Never upward. Never skipping.**

```
  @vict/runtime
    ├── @vict/lang-app ──────→ @vict/grammar ──→ @vict/engine
    ├── @vict/lang-ai  ──────→ @vict/grammar ──→ @vict/engine
    ├── @vict/lang-space ────→ @vict/grammar ──→ @vict/engine
    └── @vict/engine
```

---

## Package 1: @vict/engine — Phonetics

**"A mark on the page. Delivery loop. Delivery primitives."**

### What it does
- Stores nodes (id, type, properties, children, parent)
- Stores edges (id, from, to, properties, scope)
- Manages composition (nodes inside nodes, cycle-safe)
- Delivers data: inject → process → deliver to targets → repeat
- Provides delivery primitives: sequential, parallel, suspended, collected
- Emits events (processed, error, flow-done)
- Records event log with timestamps

### What it does NOT do
- Does not know which types are legal
- Does not know what any type means
- Does not know what data shapes are valid
- Does not validate anything beyond structural integrity

### The two plugs

The engine has two plugs where higher layers connect:

```ts
// Plug 1: Validation (asked during loading)
interface Validator {
  validateEdge(edge, nodes): ValidationResult;
  validateGraph(nodes, edges): ValidationResult;
}

// Plug 2: Processing (asked during execution)
interface Processor {
  processNode(node, payload): Promise<ProcessResult>;
  processError(node, error): Promise<ErrorResult>;
}
```

### Delivery primitives

The engine provides four delivery modes. Language modules select which mode to use by returning `ProcessResult` with mode signals:

| Mode | What it does | Used by | On failure |
|---|---|---|---|
| **Sequential** | Deliver to targets one at a time. Default. | All standard pieces | Error stops the flow. `processError()` decides: stop, retry, or skip. |
| **Parallel** | Fire N targets simultaneously, await all. | Fan (split to many) | One item fails → that item's error propagates. Other items continue. Join receives successful results + error signals. |
| **Suspended** | Pause execution, hold state, resume on external signal or timeout. | Gate (wait for event) | Timeout fires the timeout branch with `{ __timedOut: true }` payload. Explicit timeout wire in the flow. |
| **Collected** | Accumulate K of N signals, emit when complete. | Join (merge parallel) | Partial collection (some items errored) → join emits with `{ results: [...], errors: [...] }`. Both present in the output. |

The engine doesn't know what fan, gate, or join ARE. It knows how to deliver in these four modes. Language modules define the piece types that USE these modes.

Failure modes are part of the delivery primitive contract. Language modules that USE these primitives (fan, join, gate processors) know what to do with error signals. The engine just delivers them honestly.

### File structure

```
engine/
  src/
    node.ts          NodeSystem — store and find nodes
    edge.ts          EdgeSystem — store and find edges (with indexes)
    composition.ts   CompositionSystem — nodes inside nodes
    runtime.ts       Runtime — the delivery loop with primitives
    loader.ts        Loader — reads blueprint, builds graph
    engine.ts        GraphEngine — the public facade
    types.ts         All type definitions
    meta.ts          Raw self-facts for @vict/agent
    index.ts         Public API
```

---

## Package 2: @vict/grammar — Phonology + Morphology + Syntax + Orthography

**"The sound system, the word system, the sentence system, the writing system, and the contract vocabulary."**

### What it does

**Phonology (the alphabet)**
- Maintains type inventory
- Maintains adjacency rules (which types can connect)
- Validates edges: "Can type A connect to type B?"
- Checks contract compatibility: "Are the source and target contracts shape-compatible?"

**Morphology (words)**
- Defines what a piece IS (id, type, properties, contracts)
- Defines what a contract IS (named, typed data shapes)
- Validates piece structure and contract declarations

**Syntax (sentences)**
- Defines what a flow IS (name, connections, config)
- Validates flow structure (no orphans, valid references)
- Validates cross-language connections

**Orthography (the writing system)**
- Parses grammar.yaml → type inventory + adjacency + contracts
- Parses blueprint.yaml → pieces + flows + effects
- Parses app.yaml → app manifest

### What it does NOT do
- Does not know what any type DOES when activated
- Does not enforce contracts at runtime (that's the language module)
- Does not know about caching, auth, loading

### Contracts — the honest placement

Contracts are a cross-cutting concern. Their DEFINITIONS live in grammar.yaml alongside type definitions — that's their home in the shared vocabulary. But their enforcement spans layers:

```
grammar.yaml    → declares contract shapes (vocabulary)
phonology       → checks contract compatibility during validation (shape check)
language module → enforces contracts at runtime (handler output validation)
```

The phonology engine validates contract COMPATIBILITY — "does the source output have all required fields the target input expects?" This is structural, not semantic. The engine doesn't know what `text` IS. It knows it's a required field of type string. That's adjacency at the field level.

### The grammar.yaml format

```yaml
id: app

types:
  input:
    description: "Entry point for user actions"
    connects-to: [function, data]
    properties:
      goesTo: { type: string, description: "Navigation target" }

  function:
    description: "Executes logic"
    connects-to: [function, output, data, external]
    properties:
      handler: { type: string, required: true }

  output:
    description: "Renders to the screen"
    connects-to: []

  data:
    description: "Stores and retrieves state"
    connects-to: [function]
    properties:
      persist: { type: string, values: [memory, local, session] }

  external:
    description: "Communicates with external systems"
    connects-to: [function]

  # Optional hard-pattern types
  fan:
    description: "Splits signal across an array field"
    connects-to: [function, call]
    properties:
      over: { type: string, required: true, description: "Array field to iterate" }
      as: { type: string, required: true, description: "Name for each element" }

  join:
    description: "Waits for all expected inputs, merges"
    connects-to: [function, sink, call]

  gate:
    description: "Suspends until external event or timeout"
    connects-to: [function, sink, call]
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

effect-types:
  loading: { phase: wrap }
  caching: { phase: wrap }
  auth:    { phase: pre }
  error:   { phase: post }
```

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
      phonology-merger.ts  Merges phonologies for multi-language
    meta-types.ts          PackageMeta contract (for all packages' meta.ts)
    meta.ts
    types.ts
    index.ts
```

Directory names use plain English, not linguistic jargon. The linguistic model (phonology, morphology, syntax, orthography) lives in documentation, not in file paths. A contributor opening the package sees `validation/`, `structure/`, `flows/`, `parsing/` — immediately understandable.

---

## Package 3: Language Modules — Semantics + Pragmatics

**"What things MEAN, how they behave IN CONTEXT, and enforcing the promises we made."**

### What it does
- Processes nodes when activated (semantics)
- Enforces contracts at runtime — validates handler output against declared shapes (semantics)
- Runs effects before/after processing (pragmatics)
- Manages state (pragmatics)
- Bridges to external systems (pragmatics)

### What it does NOT do
- Does not define which types exist (grammar.yaml)
- Does not validate connections (phonology)
- Does not parse YAML (orthography)

### Contract enforcement — where it lives

The language module's processor wraps every handler call:

```ts
async processFunction(node, payload, ctx) {
  const piece = ctx.pieces.get(node.id);
  const handler = ctx.handlerRegistry.getHandler(piece.properties.handler);

  // Run effects, handler, etc.
  const result = await handler(payload, { dataLayer: ctx.dataLayer });

  // ENFORCE: does the handler output match its declared contract?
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

This is semantics — "does this processing result match what we promised?" The language module is the right owner because it's the one calling handlers and can reject bad output.

### Hard pattern processors

Fan, join, and gate processors USE the engine's delivery primitives:

```ts
// Fan processor — uses parallel delivery
async processFan(node, payload, ctx) {
  const piece = ctx.pieces.get(node.id);
  const arrayField = piece.properties.over;
  const items = payload[arrayField] ?? [];

  // Return N targets with parallel mode signal
  const targets = items.map((item, i) => ({
    edgeId: outgoingEdges[i].id,
    payload: { [piece.properties.as]: item },
  }));

  return { result: payload, targets, deliveryMode: 'parallel' };
}

// Gate processor — uses suspended delivery
async processGate(node, payload, ctx) {
  const piece = ctx.pieces.get(node.id);
  return { result: payload, targets: [], deliveryMode: 'suspended', gateId: node.id, timeout: piece.properties.timeout };
}

// Join processor — uses collected delivery
async processJoin(node, payload, ctx) {
  const expectedCount = ctx.getIncoming(node.id).length;
  return { result: payload, targets: [], deliveryMode: 'collected', expectCount: expectedCount };
}
```

The processor tells the engine HOW to deliver. The engine does the delivering. Separation preserved.

### File structure

```
lang-app/
  grammar.yaml              ← phonology + contracts declaration
  src/
    module.ts               ← LanguageModule implementation
    meta.ts                 ← raw self-facts
    processors/
      input.ts              ← standard processing
      function.ts           ← standard processing + contract enforcement
      data.ts
      output.ts
      external.ts
      fan.ts                ← uses parallel delivery primitive
      join.ts               ← uses collected delivery primitive
      gate.ts               ← uses suspended delivery primitive
    effects.ts
    state.ts
    types.ts
    index.ts
```

---

## Package 4: @vict/runtime — The Speaker

**"Reads the page aloud. Boots, merges, wires."**

### What it does
- Reads app.yaml (the app manifest)
- Loads each declared language module
- Merges their phonologies into a unified type system
- Creates a combined validator (for the engine's Validator plug)
- Creates a combined processor (for the engine's Processor plug)
- Parses blueprints, merges nodes/edges
- Runs the boot lifecycle (preBoot → engine.load → boot)
- Provides the public App API (inject, read, events, inspect)

### What it does NOT do
- Does not know what any type means (delegates to language modules)
- Does not validate types (delegates to phonology engine)
- Does not parse YAML (delegates to @vict/grammar)

### The boot sequence

One path. All apps. No per-language boot factories.

In v1, every app wrote a `boot.ts` that manually called `createAppFlowEntry()`, `createPiServiceEntry()`, etc. Each language had its own factory function. The runtime couldn't boot an app without knowing which languages it used.

In v2, the runtime reads `app.yaml` and boots whatever is declared. No boot code in the app. No per-language factories. One generic path:

```
1. Read app.yaml
2. Load language modules (declared in app.yaml)
3. Register phonologies (type inventory + adjacency + contracts)
4. Parse blueprints (declared in app.yaml)
5. Pre-boot languages
6. Merge engine data
7. Create engine + plug in validator and processor
8. Load merged blueprint (validation checks types + contract compatibility)
9. Boot languages (post-load)
10. Return running app
```

---

## Package 5: @vict/agent — Communicative Competence

**"The cultural advisor. Briefs agents so they can work effectively."**

See [AGENT.md](AGENT.md) for full specification.

### The four components
1. **Knowledge** — derived from live data + meta.ts from each package
2. **Principles** — the linguistic model, governance, layer rules
3. **Communication** — API surface, interaction protocols
4. **Templates** — patterns, starter code, procedures

### Registers — configurable bundles per task
- `orient` — "who are you?" (knowledge only)
- `build` — "I need to build something" (knowledge + templates + communication)
- `debug` — "something's broken" (knowledge + communication)
- `onboard` — "I've never seen Vict" (everything)
- `full` — default (everything)

---

## Package 6: @vict/gateway — Discourse

**"The pipe. Serves what the agent produces over HTTP."**

See [GATEWAY.md](GATEWAY.md) for full specification.

Gateway owns HTTP transport and routing. It calls `@vict/agent` for context and the `Servable` app for execution. No intelligence. Just delivery.

---

## The Honest Amendments

The linguistic model is a compass, not a prison. Three places where absorbing Conduit's ideas required bending the model:

### Amendment 1: Contracts are cross-cutting

Contracts don't fit neatly in one layer. Their definitions live in grammar.yaml (vocabulary). Their compatibility is checked by phonology (validation). Their enforcement happens in language modules (semantics).

This bends the model slightly — phonology validates shape compatibility, not just type adjacency. But the check is structural ("does source output have all required fields target input expects?"), not semantic ("what does this field mean?"). The engine validates shape, not meaning.

### Amendment 2: Engine gains delivery primitives

The engine provides parallel, suspended, and collected delivery modes. This makes the engine slightly less dumb — it has opinions about HOW to deliver, not WHAT it delivers.

This is honest and contained. The engine doesn't know what fan, gate, or join are. It knows "sometimes delivery needs to be parallel, suspended, or collected." These are delivery mechanics, not type interpretation.

### Amendment 3: Handler signatures are enforced

Handler signatures declared in grammar.yaml are enforced at runtime by language module processors. Every handler call is wrapped in a contract validator that checks the return shape against the declared output.

Without enforcement, signatures are just documentation that goes stale. With enforcement, the promise is honest and testable.

---

## The Governance Test

**"Does this file know something from a higher layer?"**

If yes, it's in the wrong package.

| Concern | Correct home |
|---|---|
| Store a raw node | `@vict/engine` |
| Check if a type is real | `@vict/grammar` |
| Check if two types can connect | `@vict/grammar` |
| Check if contracts are compatible | `@vict/grammar` |
| Define what a piece IS | `@vict/grammar` |
| Define what a contract looks like | `@vict/grammar` |
| Validate flow structure | `@vict/grammar` |
| Parse YAML | `@vict/grammar` |
| Process a node when activated | `@vict/lang-*` |
| Enforce handler output contracts | `@vict/lang-*` |
| Run auth before processing | `@vict/lang-*` |
| Cache a result | `@vict/lang-*` |
| Execute parallel/suspended/collected delivery | `@vict/engine` |
| Boot the app | `@vict/runtime` |
| Assemble agent context | `@vict/agent` |
| Serve over HTTP | `@vict/gateway` |

---

## What's Different from v1

| v1 (current) | v2 (this proposal) |
|---|---|
| No data contracts | Contracts declared in grammar.yaml, enforced at runtime |
| Parallel/suspend/collect hidden in handlers | Engine delivery primitives, visible in graph as fan/join/gate types |
| Handler return values are opaque | Handler signatures declared, output contracts enforced |
| GrammarDefinition is one fat interface | Engine has two separate plugs: Validator + Processor |
| Every language duplicates validators | PhonologyEngine shared from @vict/grammar |
| Types and connections hardcoded | Declared in grammar.yaml, parsed at boot |
| No metalanguage | @vict/agent with registers and derived knowledge |
| boot.ts in every app | Runtime boots from app.yaml, no boot code needed |
| 5 piece types | 5 standard + 3 hard-pattern types (fan, join, gate) |

---

## The Mental Model in One Sentence

**Vict is a language: the engine is the page, grammar is the dictionary and contract vocabulary, language modules are the speakers who give words meaning and keep their promises, the runtime is the person reading it all aloud, the agent is the cultural advisor who briefs newcomers, and the gateway is the phone line that lets anyone call in.**
