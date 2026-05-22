# Vict — The Graph Application Platform

## Vision

**Vict is a platform where you describe your application as a graph in YAML, plug in language modules that give your nodes meaning, and the runtime executes it.**

You don't write control flow. You don't wire event listeners. You draw a graph on paper and the paper reads itself aloud.

The organizational principle that keeps this from becoming spaghetti as it grows is the **linguistic model** — six layers, each knowing only the layer below, never looking up, never skipping.

---

## The Model

Human language has been refined over millennia. It handles complexity we can't even imagine. It works because each layer has **blinders** — it only sees what it needs, and nothing else.

```
┌──────────────┐
│  PRAGMATICS   │  "In THIS situation, behave differently"
│              │  Caching. Auth. Loading spinners. Retry logic.
├──────────────┤
│  SEMANTICS    │  "When activated, this DOES something"
│              │  Processors. One per type. Pure transformation logic.
├──────────────┤
│  SYNTAX      │  "These words form a valid sentence"
│              │  Flows. Connection structure. Graph-level rules.
├──────────────┤
│  MORPHOLOGY  │  "These sounds form a meaningful unit"
│              │  Pieces. Properties. Composition. What a node IS.
├──────────────┤
│  PHONOLOGY   │  "Is this a real sound? Can these sounds touch?"
│              │  Types. Adjacency rules. The alphabet.
├──────────────┤
│  PHONETICS   │  "A mark on the page"
│              │  Raw nodes. Raw edges. Delivery loop.
└──────────────┘
```

**The rule: each layer only talks to the layer below it.**

Phonetics never asks "is this type real?"
Phonology never asks "what does this mean?"
Morphology never asks "is this sentence valid?"
Syntax never asks "what happens when activated?"
Semantics never asks "should I cache this?"
Pragmatics never asks "is this grammatically correct?"

Every layer has blinders. That's what keeps it clean.

---

## The Package Map

Six linguistic layers. Four package types. Some layers share a package because they always evolve together.

```
  Package              Layers              Depends on
  ─────────────────────────────────────────────────────
  @vict/engine         Phonetics           nothing
  @vict/grammar        Phonology           @vict/engine
                       Morphology
                       Syntax
                       Orthography
  @vict/lang-*         Semantics           @vict/grammar
  (language modules)   Pragmatics
  @vict/runtime        Orchestration       @vict/engine + @vict/grammar
```

**Dependency direction: always downward. Never upward. Never skipping.**

```
  @vict/runtime
    ├── @vict/lang-app ──────→ @vict/grammar ──→ @vict/engine
    ├── @vict/lang-ai  ──────→ @vict/grammar ──→ @vict/engine
    ├── @vict/lang-space ────→ @vict/grammar ──→ @vict/engine
    └── @vict/engine
```

No package knows about packages above it. The runtime knows about everything (it's the speaker — it puts the whole sentence together). Language modules only know about grammar. Grammar only knows about the engine. The engine knows nothing.

---

## Package 1: @vict/engine — Phonetics

**"A mark on the page."**

The engine holds raw nodes and raw edges. It stores properties it doesn't interpret. It delivers data along edges it doesn't understand. It emits events it doesn't react to.

### What it does
- Stores nodes (id, type, properties, children, parent)
- Stores edges (id, from, to, properties, scope)
- Manages composition (nodes inside nodes, cycle-safe)
- Delivers data: inject at a node → process → deliver to targets → repeat
- Emits events (processed, error, flow-done)
- Records event log with timestamps

### What it does NOT do
- Does not know which types are legal
- Does not know which connections are legal
- Does not know what any type means
- Does not validate anything beyond structural integrity

### The contract

The engine has exactly two plugs where higher layers connect:

```ts
// Plug 1: Validation (asked during loading)
// "Is this graph structurally valid?"
interface Validator {
  validateEdge(edge: EngineEdge, nodes: EngineNode[]): ValidationResult;
  validateGraph(nodes: EngineNode[], edges: EngineEdge[]): ValidationResult;
}

// Plug 2: Processing (asked during execution)
// "What do I do with this data at this node?"
interface Processor {
  processNode(node: EngineNode, payload: any): Promise<ProcessResult>;
  processError(node: EngineNode, error: any): Promise<ErrorResult>;
}
```

That's it. Two questions. The engine asks them and trusts the answer.

### File structure

```
engine/
  src/
    node.ts          NodeSystem — store and find nodes
    edge.ts          EdgeSystem — store and find edges (with incoming/outgoing indexes)
    composition.ts   CompositionSystem — nodes inside nodes
    runtime.ts       Runtime — the delivery loop
    loader.ts        Loader — reads a blueprint, builds the graph
    engine.ts        GraphEngine — the public facade
    types.ts         All type definitions
    index.ts         Public API
```

### Public API (GraphEngine)

```ts
class GraphEngine {
  // Loading
  setValidator(validator: Validator): void;
  setProcessor(processor: Processor): void;
  load(blueprint: BlueprintDefinition): LoadResult;
  check(proposed: BlueprintDefinition): LoadResult;

  // Execution
  inject(nodeId: string, payload: any): Promise<void>;

  // Query
  getNode(id: string): EngineNode | undefined;
  getEdge(id: string): EngineEdge | undefined;
  getAllNodes(filter?: { type?: string }): EngineNode[];
  getAllEdges(filter?): EngineEdge[];
  getOutgoing(nodeId: string): EngineEdge[];
  getIncoming(nodeId: string): EngineEdge[];
  getChildren(nodeId: string): EngineNode[];
  getParent(nodeId: string): EngineNode | null;
  flatten(nodeId: string): EngineNode[];

  // Events
  onEvent(listener: RuntimeEventListener): () => void;
  getEventLog(): LoggedEvent[];
  clearEventLog(): void;

  // Counts
  readonly nodeCount: number;
  readonly edgeCount: number;
}
```

Note: the engine no longer has `registerGrammar()`. It has two separate plugs: `setValidator()` and `setProcessor()`. This reflects the linguistic model — Phonology and Semantics are different layers that plug in independently.

---

## Package 2: @vict/grammar — Phonology + Morphology + Syntax + Orthography

**"The sound system, the word system, the sentence system, and the writing system."**

This is the structural backbone. It defines what types exist, how they combine, what a piece IS, what a flow IS, and how to read/write blueprints in YAML.

It has ZERO opinions about what any type MEANS or DOES.

### What it does

**Phonology (the alphabet)**
- Maintains a type inventory
- Maintains adjacency rules (which types can connect to which)
- Validates edges: "Can type A connect to type B?"
- Validates graphs: "Are all types recognized? Are all connections legal?"

**Morphology (words)**
- Defines what a piece IS (id, type, properties, composition)
- Validates piece structure (required fields, valid types)
- Validates composition (containment rules)

**Syntax (sentences)**
- Defines what a flow IS (name, connections, config)
- Validates flow structure (no orphans, valid references)
- Validates cross-grammar connections

**Orthography (the writing system)**
- Parses grammar.yaml → type inventory + adjacency rules + property schemas
- Parses blueprint.yaml → pieces + flows + effects
- Parses app.yaml → app manifest (which languages, which blueprints)
- Serializes back to YAML

### What it does NOT do
- Does not know what any type does when activated
- Does not know about caching, auth, loading
- Does not know about data stores
- Does not know about handlers

### File structure

```
grammar/
  src/
    phonology/
      phonology.ts         PhonologyEngine — type validation, adjacency checking
      types.ts             PhonologyDefinition, ValidationResult
    morphology/
      piece.ts             PieceDefinition, composition validation
      types.ts             Piece, Connection, Flow types
    syntax/
      flow.ts              FlowDefinition, flow validation
      graph-validator.ts   Full graph validation (orphan, source, structure)
    orthography/
      grammar-parser.ts    Parses grammar.yaml
      blueprint-parser.ts  Parses blueprint.yaml
      app-parser.ts        Parses app.yaml
      module-parser.ts     Parses module YAML
      yaml-utils.ts        Shared YAML loading utilities
    boot/
      boot-data.ts         BootData, ParsedBlueprint types
      phonology-merger.ts  Merges multiple phonologies for multi-language apps
    types.ts               Re-exports all types
    index.ts               Public API
```

### Key contracts

```ts
// ── Phonology ──

interface PhonologyDefinition {
  /** The language module that owns these types */
  languageId: string;
  /** Recognized type names */
  types: string[];
  /** Legal type-to-type connections */
  validConnections: [string, string][];
}

class PhonologyEngine {
  /** Register a language's phonology */
  register(phonology: PhonologyDefinition): void;

  /** Is this type recognized by any language? */
  isKnownType(type: string): boolean;

  /** Which language owns this type? */
  getOwner(type: string): string | undefined;

  /** Can type A connect to type B? (checks same-language + cross-language rules) */
  isConnectionValid(from: string, to: string): boolean;

  /** Validate an edge (for the engine's Validator plug) */
  validateEdge(edge: EngineEdge, nodes: EngineNode[]): ValidationResult;

  /** Validate a full graph (for the engine's Validator plug) */
  validateGraph(nodes: EngineEdge[], edges: EngineEdge[]): ValidationResult;
}

// ── Morphology ──

interface Piece {
  id: string;
  type: string;            // must exist in some PhonologyDefinition
  does: string;            // human-readable description
  properties: Record<string, any>;
  contains?: string[];     // child piece IDs (same-type composition)
  bin?: string;            // composition group
}

// ── Syntax ──

interface Flow {
  name: string;
  does: string;
  connections: Connection[];
  config?: Record<string, Record<string, any>>;
}

interface Connection {
  from: string;
  to: string;
  carries: string;
  on?: string;             // branch filter
}

// ── Orthography ──

interface ParsedBlueprint {
  engine: BlueprintDefinition;   // feeds directly into engine.load()
  pieces: Piece[];
  flows: Flow[];
  effects: EffectDefinition[];
  modulePaths: string[];
}

function parseGrammar(yaml: string): ParsedGrammar;
function parseBlueprint(yaml: string): ParsedBlueprint;
function parseApp(yaml: string): ParsedApp;
```

### The grammar.yaml format

Each language module ships a grammar.yaml that declares its phonology:

```yaml
# grammar.yaml — declares the alphabet for this language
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
      handler: { type: string, description: "Handler function name" }

  data:
    description: "Stores and retrieves state"
    connects-to: [function]
    properties:
      persist: { type: string, values: [memory, local, session] }

  output:
    description: "Renders to the screen"
    connects-to: []
    properties:
      format: { type: string }
      source: { type: string }

  external:
    description: "Communicates with external systems"
    connects-to: [function]
    properties:
      handler: { type: string }

effect-types:
  loading:  { phase: wrap }
  caching:  { phase: wrap }
  auth:     { phase: pre }
  error:    { phase: post }
```

From this single file, the phonology engine derives:
- `types: ['input', 'function', 'data', 'output', 'external']`
- `validConnections: [['input', 'function'], ['input', 'data'], ['function', 'function'], ...]`
- Property schemas for validation
- Effect phase definitions

No code. Just declaration.

---

## Package 3: Language Modules — Semantics + Pragmatics

**"What things MEAN and how they behave IN CONTEXT."**

A language module is a self-contained package that gives meaning to a set of types. It ships:
1. A `grammar.yaml` declaring its phonology (what types exist, what can connect)
2. Processors — one per type — that define what each type DOES
3. Effects — contextual modifiers (caching, auth, loading, streaming, retry)
4. Data stores — state management
5. Handler registries — available functions

### What it does
- Processes nodes when activated (semantics)
- Runs effects before/after processing (pragmatics)
- Manages state (data stores)
- Bridges to external systems (SDK wrappers, APIs)

### What it does NOT do
- Does not define which types exist (that's in grammar.yaml)
- Does not validate connections (that's @vict/grammar)
- Does not parse YAML (that's @vict/grammar)
- Does not boot itself (that's @vict/runtime)

### The contract

```ts
interface LanguageModule {
  /** Unique language identifier */
  id: string;

  /** Phonology — loaded from grammar.yaml, not hardcoded */
  phonology: PhonologyDefinition;

  /** Process a node. The ONLY semantics hook. */
  processNode(node: EngineNode, payload: any, context: LanguageContext): Promise<ProcessResult>;

  /** Handle an error during processing */
  processError(node: EngineNode, error: any, context: LanguageContext): Promise<ErrorResult>;

  /** Optional: pre-boot hook (populate state before engine.load()) */
  preBoot?(data: BootData): void;

  /** Optional: post-boot hook (full init with engine edge access) */
  boot?(data: BootData, context: BootContext): Promise<void>;
}

interface LanguageContext {
  /** All pieces in this blueprint */
  pieces: Map<string, Piece>;
  /** All flows in this blueprint */
  flows: Map<string, Flow>;
  /** Effect configurations */
  effects: Map<string, EffectDefinition[]>;
  /** Get outgoing edges for a node */
  getOutgoing: (nodeId: string) => EngineEdge[];
  /** Emit a language-specific event */
  emit: (event: LanguageEvent) => void;
  /** Active execution flow (for scoping) */
  activeFlow: string | null;
  /** Language-specific state (data layer, handler registry, etc.) */
  state: Record<string, any>;
}

interface LanguageEvent {
  type: string;
  pieceId: string;
  payload?: any;
  error?: string;
}
```

### Example: @vict/lang-app (App Logic Language)

```
lang-app/
  grammar.yaml              ← phonology declaration (types, connections, effects)
  src/
    index.ts                ← exports LanguageModule instance
    processors/
      input.ts              ← processInput(node, payload, ctx)
      function.ts           ← processFunction(node, payload, ctx)
      data.ts               ← processData(node, payload, ctx)
      output.ts             ← processOutput(node, payload, ctx)
      external.ts           ← processExternal(node, payload, ctx)
    effects.ts              ← EffectRunner (caching, auth, loading)
    data-layer.ts           ← DataLayer (stores)
    handler-registry.ts     ← HandlerRegistry (available functions)
    module.ts               ← assembles the LanguageModule
```

The `module.ts` is the single entry point:

```ts
export function createAppLanguage(handlerModules?: Record<string, FunctionHandler>): LanguageModule {
  return {
    id: 'app',
    phonology: parseGrammar(grammarYaml),  // reads grammar.yaml from this package
    processNode(node, payload, ctx) {
      const piece = ctx.pieces.get(node.id);
      switch (piece.type) {
        case 'input':    return processInput(node, payload, ctx);
        case 'function': return processFunction(node, payload, ctx);
        case 'data':     return processData(node, payload, ctx);
        case 'output':   return processOutput(node, payload, ctx);
        case 'external': return processExternal(node, payload, ctx);
      }
    },
    processError(node, error, ctx) { ... },
    boot(data, context) { /* init data layer, handler registry */ },
  };
}
```

### Example: @vict/lang-ai (AI Chat Language)

```
lang-ai/
  grammar.yaml              ← phonology: chat-input, agent, chat-store, session-control
  src/
    index.ts
    processors/
      chat-input.ts
      agent.ts
      chat-store.ts
      session-control.ts
    service.ts              ← Pi SDK wrapper
    chat-store.ts           ← Chat-specific data store
    module.ts
```

### Example: @vict/lang-space (Spatial Layout Language)

```
lang-space/
  grammar.yaml              ← phonology: container, area, overlay
  src/
    index.ts
    renderer.ts             ← converts parsed layout → renderable tree
    layout-engine.ts        ← interactive state (variants, collapse, tabs, overlays)
    module.ts               ← processNode is passthrough (layout has no data flow semantics)
```

Layout is special: its processNode is passthrough. The layout language contributes STRUCTURE, not BEHAVIOR. It's a language of nouns without verbs — it describes WHERE things are, not what they DO.

---

## Package 4: @vict/runtime — The Speaker

**"The person who reads the page aloud."**

The runtime is the orchestrator. It reads the app manifest, loads the language modules, merges their phonologies, builds the graph, validates everything, and starts execution.

It's the only part of the system that knows about multiple packages at once.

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
- Does not render anything (that's the app's job)

### File structure

```
runtime/
  src/
    combined-validator.ts    Wraps PhonologyEngine as an engine Validator
    combined-processor.ts    Routes processNode to the owning language module
    boot.ts                  boot() for single-language apps
    multi-boot.ts            bootMulti() for multi-language apps
    app-instance.ts          AppInstance / MultiAppInstance
    types.ts
    index.ts
```

### The boot sequence (step by step)

```
1. Read app.yaml
   "This app uses languages 'app' and 'ai', with these blueprints
    and these cross-connections."

2. Load language modules
   const langApp = createAppLanguage(handlerModules);
   const langAi  = createAiLanguage(bootConfig);

3. Register phonologies
   phonologyEngine.register(langApp.phonology);   // types: input, function, ...
   phonologyEngine.register(langAi.phonology);    // types: chat-input, agent, ...
   // Checks for type conflicts. Cross-connections are registered.

4. Parse blueprints
   const bpApp  = parseBlueprint(appBlueprintYaml);
   const bpAi   = parseBlueprint(aiBlueprintYaml);

5. Pre-boot language modules
   langApp.preBoot({ pieces: bpApp.pieces, flows: bpApp.flows });
   langAi.preBoot({ pieces: bpAi.pieces, flows: bpAi.flows });

6. Merge engine data
   mergedNodes = [...bpApp.engine.nodes, ...bpAi.engine.nodes];
   mergedEdges = [...bpApp.engine.edges, ...bpAi.engine.edges];

7. Create engine + plug in validator and processor
   engine.setValidator(phonologyEngine);      // the phonology IS the validator
   engine.setProcessor(combinedProcessor);     // routes to owning language

8. Load merged blueprint
   engine.load({ nodes: mergedNodes, edges: mergedEdges });
   // During load: engine asks validator (phonology) "is this valid?"
   // Phonology checks: are types real? are connections legal?

9. Boot language modules (post-load)
   await langApp.boot(data, { getOutgoing: engine.getOutgoing });
   await langAi.boot(data, { getOutgoing: engine.getOutgoing });

10. Return running app
    { inject, read, onEvent, inspect, ... }
```

### The combined processor

```ts
class CombinedProcessor implements Processor {
  private phonologyEngine: PhonologyEngine;
  private languages: Map<string, LanguageModule>;

  async processNode(node: EngineNode, payload: any): Promise<ProcessResult> {
    // Ask phonology: "which language owns this type?"
    const languageId = this.phonologyEngine.getOwner(node.type);
    const language = this.languages.get(languageId);

    // Build context (pieces, flows, effects, state)
    const ctx = this.buildContext(languageId);

    // Delegate to the language module
    return language.processNode(node, payload, ctx);
  }
}
```

The runtime never processes a node. It asks phonology "who owns this?" and hands it to them.

---

## The YAML Writing System (Orthography)

Users interact with Vict through three YAML files. Each has a specific job.

### app.yaml — The Manifest

Declares WHAT the app is and WHICH languages it uses:

```yaml
app:
  name: Ara Studio
  description: AI-powered development environment

languages:
  - id: app
    module: "@vict/lang-app"
  - id: ai
    module: "@vict/lang-ai"
  - id: space
    module: "@vict/lang-space"

blueprints:
  - language: app
    file: blueprint.yaml
  - language: ai
    file: ai-blueprint.yaml
  - language: space
    file: layout.yaml

cross-connections:
  - from: app.output
    to: ai.chat-input
  - from: ai.agent
    to: app.function
```

The cross-connections section is **code-switching** — defining how two languages speak to each other. Without explicit cross-connections, types from different languages cannot connect. This prevents accidental coupling.

### blueprint.yaml — The Graph

Declares the actual graph of pieces and flows:

```yaml
pieces:
  - id: search-input
    type: input
    does: "Search box for code queries"
    properties:
      goesTo: results

  - id: run-query
    type: function
    does: "Execute search query"
    properties:
      handler: searchCode

  - id: results
    type: output
    does: "Display search results"
    properties:
      format: list
      source: search-results

flows:
  - name: search-flow
    does: "Search and display results"
    connections:
      - { from: search-input, to: run-query, carries: query }
      - { from: run-query, to: results, carries: results }

effects:
  - on: run-query
    type: loading
    rule: show
  - on: run-query
    type: caching
    rule: memory
```

### grammar.yaml — The Alphabet

Ships WITH each language module. Users don't write this — language module authors do. It declares the phonology:

```yaml
# (lives inside @vict/lang-app, not in the user's app)
id: app
types:
  input:
    description: "Entry point for user actions"
    connects-to: [function, data]
    properties:
      goesTo: { type: string }
  function:
    description: "Executes logic"
    connects-to: [function, output, data, external]
  # ...
```

---

## Building an App: End to End

### 1. Install what you need

```bash
npm install @vict/runtime @vict/lang-app
```

### 2. Write your blueprint

```yaml
# blueprint.yaml
pieces:
  - id: counter-button
    type: input
    does: "Increment counter"
  - id: increment
    type: function
    does: "Add 1 to counter"
    properties:
      handler: incrementCounter
  - id: counter-display
    type: output
    does: "Show current count"
    properties:
      source: counter

flows:
  - name: counter
    does: "Count button clicks"
    connections:
      - { from: counter-button, to: increment, carries: click }
      - { from: increment, to: counter-display, carries: count }
```

### 3. Write your handlers

```ts
// handlers.ts
export async function incrementCounter(input: any, ctx: HandlerContext) {
  const store = ctx.dataLayer.getStore('counter');
  const current = store.get()[0]?.count ?? 0;
  store.set([{ count: current + 1 }]);
  return { count: current + 1 };
}
```

### 4. Boot and run

```ts
import { boot } from '@vict/runtime';
import { createAppLanguage } from '@vict/lang-app';

const language = createAppLanguage(handlerModules);
const app = await boot({
  language,
  blueprintYaml: readFileSync('blueprint.yaml', 'utf-8'),
});

// Inject data at a node → the delivery loop runs
await app.inject('counter-button', { type: 'click' });

// Read state
const count = app.read('counter');
```

---

## Creating a New Language Module: Step by Step

### 1. Create the package

```bash
mkdir lang-mything && cd lang-mything
npm init --scope=@vict
```

### 2. Write grammar.yaml

This is your alphabet. You're declaring what types exist and how they can connect:

```yaml
id: mything
types:
  sensor:
    description: "Reads data from a source"
    connects-to: [processor, actuator]
  processor:
    description: "Transforms data"
    connects-to: [processor, actuator]
  actuator:
    description: "Does something in the real world"
    connects-to: []
```

### 3. Write processors

One per type. This is what each type DOES:

```ts
// processors/sensor.ts
export async function processSensor(node, payload, ctx) {
  const piece = ctx.pieces.get(node.id);
  const data = await readFromSource(piece.properties.source);
  return buildTargets(node.id, data, ctx);
}
```

### 4. Write module.ts

Wire it together:

```ts
import grammarYaml from '../grammar.yaml';
import { parseGrammar } from '@vict/grammar';

export function createMyThingLanguage(): LanguageModule {
  return {
    id: 'mything',
    phonology: parseGrammar(grammarYaml),
    async processNode(node, payload, ctx) {
      const piece = ctx.pieces.get(node.id);
      switch (piece.type) {
        case 'sensor':    return processSensor(node, payload, ctx);
        case 'processor': return processProcessor(node, payload, ctx);
        case 'actuator':  return processActuator(node, payload, ctx);
      }
    },
    async processError(node, error, ctx) {
      return { action: 'stop' };
    },
  };
}
```

### 5. Publish

```bash
npm publish
```

Now anyone can use your language:

```yaml
# their app.yaml
languages:
  - id: mything
    module: "@vict/lang-mything"
```

---

## The Governance Test

The linguistic model isn't decoration — it's a governance mechanism. Here's how to test if code is in the right place:

### "Does this file know something from a higher layer?"

| If this file...                          | It belongs in...         |
|------------------------------------------|--------------------------|
| Checks if a type is real                 | @vict/grammar (phonology) |
| Checks if two types can connect          | @vict/grammar (phonology) |
| Defines what a piece IS                  | @vict/grammar (morphology) |
| Validates flow structure                 | @vict/grammar (syntax)    |
| Parses YAML                              | @vict/grammar (orthography) |
| Decides what happens when a node fires   | @vict/lang-* (semantics)  |
| Runs auth before processing              | @vict/lang-* (pragmatics) |
| Caches a result                          | @vict/lang-* (pragmatics) |
| Stores data between activations          | @vict/lang-* (pragmatics) |
| Bridges to an external SDK               | @vict/lang-* (pragmatics) |
| Stores a raw node with no interpretation | @vict/engine (phonetics)  |
| Delivers data along an edge              | @vict/engine (phonetics)  |

### "Can I swap one language module for another without touching anything else?"

If the answer is yes, the boundaries are correct. If you have to touch @vict/grammar or @vict/engine to add a new language, the boundaries are wrong.

---

## What's Different from v1

| v1 (current)                               | v2 (this proposal)                          |
|---------------------------------------------|----------------------------------------------|
| GrammarDefinition is one fat interface      | Engine has two plugs: Validator + Processor  |
| Every language module duplicates validators | PhonologyEngine shared from @vict/grammar    |
| Every language module duplicates parsing    | Shared parser in @vict/grammar               |
| Types and connections are hardcoded         | Declared in grammar.yaml, parsed at boot     |
| Phonology buried inside each grammar        | Phonology is a first-class concept           |
| GrammarSlot is a single slot                | Engine has Validator plug + Processor plug   |
| Boot logic scattered across packages        | Single boot sequence in @vict/runtime        |
| Cross-connections handled in CombinedGrammar| PhonologyEngine owns cross-language rules    |
| Language modules implement GrammarDefinition| Language modules implement LanguageModule     |
| No governance mechanism                     | Linguistic model is the governance test      |

---

## The Mental Model in One Sentence

**Vict is a language: the engine is the page, grammar is the dictionary and rulebook, language modules are the speakers who give words meaning, and the runtime is the person reading it all aloud.**
