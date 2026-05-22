# @vict/agent — Communicative Competence

## Why This Exists

### The problem it solves

An AI agent arrives to work on a Vict app. To understand the app, it needs to know:

```
- What types exist and what they do
- What pieces are in the graph and how they connect
- What contracts flow through each wire
- Where handlers live and what they return
- What the current state of every store is
- How to add a new piece, fix a bug, or create a language
- What the rules are (dependency direction, layer governance)
```

Without help, the agent reads files. Many files. In the current Vict codebase:

```
Agent trying to add a notification feature:

  1. Read package.json          → "what packages exist?"
  2. Read app.yaml              → "what languages?"
  3. Read blueprint.yaml        → "what pieces?"
  4. Read grammar.yaml          → "what types?"
  5. Read a types.ts            → "what shapes?"
  6. Read another types.ts      → "different shapes..."
  7. Read a processor           → "what does function do?"
  8. Read another processor     → "what does agent do?"
  9. Read PROPOSAL.md           → "ok the architecture..."
  10. Read TEMPLATES.md          → "ok the conventions..."
  11. Read a handler file        → "how do handlers work?"
  12. Read an effect file        → "what are effects?"

  12 reads. ~30K tokens. Still guessing.
```

The agent burned its entire context window building a mental model that's already incomplete and potentially stale. It spent all its tokens understanding the system instead of acting on it.

### What @vict/agent does instead

**One query. Complete picture. Always fresh.**

```
GET /context?register=build

  Returns: framework model, installed languages, all types,
  all contracts, all pieces, all flows, all stores, all handlers,
  procedures for adding a piece, pitfalls to avoid, API endpoints,
  debugging protocols. Everything. ~4K tokens.

  Agent reads it. Agent acts. Done.
```

```
Before:  12 reads, 30K tokens, guessing, probably stale
After:   1 query,  4K tokens, certain, always fresh
```

### The "never seen Vict before" case

An agent that has zero prior knowledge of Vict:

```
  1. GET /context?register=onboard    → full competence package
  2. Start building.

  Total onboarding: 1 query. Immediately productive.
```

This works even before an app exists. Static context mode (described below) lets the agent read an installed language module's grammar.yaml + meta.ts directly — no running app needed.

---

## The Analogy

When someone arrives in a foreign country to work, three things help them:

```
1. The locals        → each knows their own area
   "I'm the baker. Here's what I sell."
   (= each package's meta.ts)

2. The front desk    → handles the handshake, schedules meetings
   "Here's the conference room. The advisor will be with you."
   (= @vict/gateway)

3. The cultural advisor → knows how to assemble local knowledge
   into actionable understanding for the newcomer.
   Knows the map. Knows the customs. Knows the common mistakes.
   Adapts the briefing to what you're there to do.
   (= @vict/agent)
```

The cultural advisor doesn't bake bread. But they know how to **explain the bakery** to someone who's never been there.

`@vict/agent` doesn't build apps. It doesn't process nodes. It knows how to **brief agents** so they can work effectively.

---

## The Linguistic Concept

Noam Chomsky said linguistic **competence** is knowing the grammar rules. Then Dell Hymes said: that's only part of it. **Knowing a language isn't just knowing the rules. It's knowing how to USE the language in real situations.**

He called this **communicative competence** — four kinds of knowledge:

| Hymes | Agent need | Component |
|---|---|---|
| **Grammatical** — "Is this formally possible?" | What types exist? What connects? What shapes flow? | **Knowledge** |
| **Feasible** — "Can this actually be done?" | How do I talk to the system? | **Communication** |
| **Appropriate** — "Is this the RIGHT way?" | How should I think about this? | **Principles** |
| **Performed** — "How do people ACTUALLY do it?" | Show me the pattern. | **Templates** |

---

## The Package

```
@vict/agent/
  src/
    index.ts                  ← public API: buildContext(), buildStatic(), trace()

    knowledge/
      derive.ts               ← walks live system, merges with meta.ts
      static.ts               ← derives from files alone (no running app)
      build.ts                ← assembles knowledge from all sources

    principles/
      principles.ts           ← the model, governance, layer rules

    communication/
      protocols.ts            ← API endpoints, interaction patterns
                                debugging workflows, before/after procedures

    templates/
      collect.ts              ← collects templates from each language's meta
      registry.ts             ← template library

    registers/
      registers.ts            ← named bundles: build, debug, onboard, etc.
      assemble.ts             ← assembles a register into one response

    context.ts                ← the main entry: buildContext() and buildStatic()
    trace.ts                  ← graph tracing from a piece

  package.json                ← depends on @vict/grammar, @vict/runtime
```

### Dependencies

```json
{
  "dependencies": {
    "@vict/engine": "file:../engine",
    "@vict/grammar": "file:../grammar",
    "@vict/runtime": "file:../runtime"
  }
}
```

Never depends on language modules directly. Reads their meta.ts through the running app at query time, or from disk in static mode.

---

## Two Modes: Live and Static

### The chicken-and-egg problem

The agent derives 80% of its knowledge from a running app. `buildContext()` takes a `RunningApp`. The gateway serves context from a running app.

But the first time an AI encounters Vict, there IS no running app. The AI needs context to build the app, but the context comes from the running app.

**Solution: two modes.**

```
Live mode    → buildContext(app, register)    → from running app, includes live state
Static mode  → buildStatic(dir, register)     → from files on disk, no app needed
```

Both share the same derivation logic. Static mode reads files directly. Live mode reads from the running engine. Same brain, two input sources.

### Live mode — for working on existing apps

```ts
// context.ts

buildContext(app: RunningApp, register: string = 'full'): AgentContext {
  const components = REGISTERS[register] ?? REGISTERS['full'];
  const result: AgentContext = {};

  if (components.includes('knowledge')) {
    result.knowledge = buildKnowledge(app);  // from live engine + meta.ts
  }
  if (components.includes('principles')) {
    result.principles = principles;
  }
  if (components.includes('communication')) {
    result.communication = communication;
  }
  if (components.includes('templates')) {
    result.templates = collectTemplates(app);
  }

  return result;
}
```

Gateway serves it:

```
GET /context                          → live mode, full register
GET /context?register=build           → live mode, build register
GET /context/trace/[pieceId]          → live trace from engine
```

### Static mode — before the app exists

```ts
// knowledge/static.ts

function buildStatic(rootDir: string, register: string = 'full'): AgentContext {
  const components = REGISTERS[register] ?? REGISTERS['full'];
  const result: AgentContext = {};

  if (components.includes('knowledge')) {
    result.knowledge = buildStaticKnowledge(rootDir);  // from files, no engine
  }
  if (components.includes('principles')) {
    result.principles = principles;  // principles don't need a running app
  }
  if (components.includes('communication')) {
    result.communication = communication;  // API surface is static
  }
  if (components.includes('templates')) {
    result.templates = collectStaticTemplates(rootDir);  // from meta.ts files
  }

  return result;
}

function buildStaticKnowledge(rootDir: string): Knowledge {
  const languages = [];

  // Discover language modules from node_modules/@vict/lang-* or app directory
  const langDirs = discoverLanguageDirs(rootDir);

  for (const dir of langDirs) {
    // Read grammar.yaml directly from disk
    const grammarYaml = readFileSync(join(dir, 'grammar.yaml'), 'utf-8');
    const phonology = parseGrammar(grammarYaml);

    // Read meta.ts if it exists
    const meta = loadMeta(join(dir, 'src/meta.ts'));

    // Build type info — SAME derivation logic as live mode
    const types = buildTypesFromPhonology(phonology, meta.typeDescriptions);
    const contracts = buildContractsFromPhonology(phonology);

    languages.push({
      id: phonology.id,
      types,
      contracts,
      procedures: meta.procedures,
      rules: meta.rules,
    });
  }

  // Walk handlers directory if it exists
  const handlers = walkHandlersDir(rootDir);

  return {
    framework: buildFrameworkKnowledge(),
    languages,
    handlers,
    // No live pieces, flows, or stores — those only exist after boot
  };
}
```

Gateway serves it:

```
GET /context/static?root=./my-app              → static context from app directory
GET /context/static?package=@vict/lang-app      → static context from installed module
```

### What static mode includes vs live mode

| Data point | Live mode | Static mode |
|---|---|---|
| Types and connections | ✅ from grammar.yaml via engine | ✅ from grammar.yaml via filesystem |
| Contract shapes | ✅ from grammar.yaml via engine | ✅ from grammar.yaml via filesystem |
| Type descriptions | ✅ from meta.ts | ✅ from meta.ts |
| Procedures and rules | ✅ from meta.ts | ✅ from meta.ts |
| Principles | ✅ | ✅ |
| Communication | ✅ | ✅ |
| Templates | ✅ from meta.ts + generic | ✅ from meta.ts + generic |
| Live pieces | ✅ from engine | ❌ no engine |
| Live stores | ✅ from data layer | ❌ no data layer |
| Live events | ✅ from event log | ❌ no runtime |
| Handler file list | ✅ from engine context | ✅ from filesystem walk |

**Static mode gives you everything structural. Live mode adds runtime state.**

### The onboarding flow now

```
Agent has never seen Vict:

  1. GET /context/static?package=@vict/lang-app&register=onboard
     → gets the full competence package: model, types, contracts,
       procedures, templates, principles, communication
  2. Starts building.
  3. After first boot: GET /context?register=build
     → gets live state (pieces, stores, events) on top of the structural knowledge

  1 query to start. 2 queries to be fully operational.
```

```
Agent working on existing app:

  1. GET /context?register=build
     → full structural knowledge + live state in one shot
  2. Acts immediately.

  1 query. Always.
```

---

## Component 1: Knowledge — "What IS this?"

Derived from live data or static files. Cannot go stale.

### What's derived (80% — always fresh)

```
What types exist                    → read grammar.yaml
What connects to what               → read grammar.yaml connects-to
What properties each type requires  → read grammar.yaml property definitions
What contracts exist                 → read grammar.yaml contracts section
What shape each contract defines     → read grammar.yaml contract fields
What pieces exist                   → read engine.getAllNodes() (live only)
What flows exist                    → read parsed blueprints (live only)
What stores exist and their state   → read dataLayer.snapshot() (live only)
What cross-connections exist        → read app.yaml
What files exist in handlers/       → walk the directory
What packages are installed         → read package.json
What events happened                → read engine.getEventLog() (live only)
```

### What's hand-written (20% — small, stable)

From each package's `meta.ts`:

```
What each type DOES in plain language    → typeDescriptions (~1 line each)
How to extend this language              → procedures (small, step-based)
Behavioral rules that can't be derived   → rules (short, stable)
```

### How it works (live mode)

```ts
// knowledge/build.ts

function buildKnowledge(app: RunningApp): Knowledge {
  const languages = app.languages.map(lang => {
    const grammar = lang.phonology;

    // DERIVED: build type info from grammar.yaml
    const types = {};
    for (const typeName of grammar.types) {
      types[typeName] = {
        connectsTo: grammar.validConnections
          .filter(([from]) => from === typeName)
          .map(([, to]) => to),

        requiredProperties: grammar.typeDefinitions
          ?.find(t => t.name === typeName)
          ?.properties?.filter(p => p.required)
          ?.map(p => p.name) ?? [],

        // DERIVED: contracts this type declares
        inputContract: grammar.typeDefinitions
          ?.find(t => t.name === typeName)?.input ?? null,
        outputContract: grammar.typeDefinitions
          ?.find(t => t.name === typeName)?.output ?? null,

        example: generateExample(typeName, grammar),

        // HAND-WRITTEN: from the language's meta.ts
        description: lang.meta.typeDescriptions?.[typeName] ?? 'No description.',
      };
    }

    // DERIVED: build contract info from grammar.yaml
    const contracts = {};
    for (const contract of grammar.contracts ?? []) {
      contracts[contract.name] = {
        fields: contract.fields.map(f => ({
          name: f.name,
          type: f.type,
          required: f.required ?? false,
          values: f.values ?? null,
        })),
        extends: contract.extends ?? null,
      };
    }

    // DERIVED: walk handlers directory
    const handlers = fs.readdirSync('src/handlers/')
      .filter(f => f.endsWith('.ts'))
      .map(f => path.basename(f, '.ts'));

    // DERIVED: live pieces from engine
    const pieces = app.engine.getAllNodes()
      .filter(n => grammar.types.includes(n.type));

    // DERIVED: live stores
    const stores = {};
    for (const piece of pieces.filter(p => p.type === 'data')) {
      stores[piece.id] = {
        count: app.dataLayer.read(piece.id).length,
        items: app.dataLayer.read(piece.id),
      };
    }

    return {
      id: lang.id,
      types,
      contracts,
      handlers,
      pieces,
      stores,
      procedures: lang.meta.procedures,
      rules: lang.meta.rules,
    };
  });

  return {
    framework: buildFrameworkKnowledge(app),
    languages,
    app: buildAppState(app),
  };
}
```

### The stale-proof edge

| Data point | Static docs | Derived meta |
|---|---|---|
| Types list | Hand-maintained | **Read from grammar.yaml** |
| Connections | Hand-maintained | **Read from grammar.yaml** |
| Required properties | Hand-maintained | **Read from grammar.yaml** |
| Contract shapes | Hand-maintained | **Read from grammar.yaml** |
| File locations | Hand-maintained map | **Walked from filesystem** |
| Pieces | N/A | **Live from engine** |
| Store state | N/A | **Live from data layer** |
| Type descriptions | Hand-maintained | Hand-written (~1 line each, rarely changes) |
| Procedures | Hand-maintained | Hand-written (small, rarely changes) |

---

## Component 2: Communication — "How do I TALK to it?"

Owned by `@vict/agent`. Not derived — this is procedural knowledge about how to interact with the system.

### What's in it

```ts
// communication/protocols.ts

export const communication = {
  api: {
    base: "http://localhost:{port}",
    endpoints: [
      { method: "GET",  path: "/context",              purpose: "Load agent context (live mode)" },
      { method: "GET",  path: "/context/static",        purpose: "Load agent context (static mode — no running app needed)" },
      { method: "GET",  path: "/context?register=X",   purpose: "Load specific register: build, debug, orient, onboard" },
      { method: "GET",  path: "/context/trace/:id",    purpose: "Trace graph from a specific piece" },
      { method: "POST", path: "/execute",              purpose: "Inject data at a piece and run the delivery loop" },
      { method: "GET",  path: "/inspect",              purpose: "Full live state: pieces, stores, events" },
      { method: "POST", path: "/check",                purpose: "Validate a proposed blueprint without loading" },
      { method: "GET",  path: "/describe",             purpose: "Grammar schema: types, connections, contracts" },
      { method: "GET",  path: "/event-log",            purpose: "Recorded events with timestamps" },
      { method: "DELETE", path: "/event-log",          purpose: "Clear the event log" },
    ],
  },

  protocols: {
    "before-changing-code": [
      "1. GET /context?register=build — load build context",
      "2. GET /context/trace/[affected-piece] — understand the path",
      "3. Make your change",
      "4. POST /check — validate the graph is still healthy",
    ],
    "after-changing-code": [
      "1. POST /execute { nodeId, payload } — test the change",
      "2. GET /inspect — verify state is correct",
      "3. GET /event-log — check for errors",
    ],
    "debugging": [
      "1. GET /context/trace/[broken-piece] — trace from the problem",
      "2. GET /inspect — check store state",
      "3. GET /event-log — look for errors near the problem",
      "4. Read the handler file the trace pointed to",
      "5. Fix. POST /execute to verify.",
    ],
    "onboarding": [
      "1. GET /context/static?package=@vict/lang-app&register=onboard — load everything",
      "2. Read the principles section — understand the model",
      "3. Read the knowledge section — understand the types and contracts",
      "4. Read the templates section — see how to build",
      "5. Start working.",
    ],
  },
};
```

### Why this is separate from knowledge

Knowledge is "what IS it." Communication is "what do I DO with it."

An agent can know every type and every connection and still not know:
- Check before you change
- Trace after you change
- What order to investigate a bug

That's interaction knowledge. It lives here.

---

## Component 3: Principles — "How should I THINK about this?"

The governing model. The philosophy. What makes a Vict app Vict-y.

### What's in it

```ts
// principles/principles.ts

export const principles = {
  model: "Linguistic. Layers with blinders. Each knows only the layer below.",

  layers: [
    { name: "Phonetics",     package: "@vict/engine",   rule: "Stores marks. Delivers signal. Provides delivery primitives. No interpretation." },
    { name: "Phonology",     package: "@vict/grammar",  rule: "Validates shapes and adjacency. No meaning." },
    { name: "Morphology",    package: "@vict/grammar",  rule: "Defines pieces and composition. No behavior." },
    { name: "Syntax",        package: "@vict/grammar",  rule: "Validates flow structure. No execution." },
    { name: "Orthography",   package: "@vict/grammar",  rule: "Reads and writes YAML. No semantics." },
    { name: "Semantics",     package: "@vict/lang-*",   rule: "Processes nodes. Enforces contracts. What things DO." },
    { name: "Pragmatics",    package: "@vict/lang-*",   rule: "Effects, state, context. How things BEHAVE." },
    { name: "Orchestration", package: "@vict/runtime",  rule: "Boots and wires. The speaker." },
    { name: "Discourse",     package: "@vict/gateway",  rule: "HTTP transport. The pipe." },
    { name: "Communicative", package: "@vict/agent",    rule: "Briefs agents. The cultural advisor." },
  ],

  governance: [
    "Each layer only knows the layer below. Never up. Never skipping.",
    "If unsure where code belongs, ask: what linguistic layer is this concern?",
    "Engine doesn't interpret types. Grammar doesn't execute. Languages don't validate adjacency.",
    "Language modules can only import @vict/engine and @vict/grammar.",
    "If a change requires modifying two layers, you're probably doing it wrong.",
  ],

  dependencyRule: "Always downward. lang-* → grammar → engine. Never the reverse.",

  stalePrevention: "If you build it, you describe it. If you change it, update meta.ts. Same commit.",

  fileOwnership: [
    "grammar.yaml     → the alphabet + contracts. Ships with the language module. Users never edit.",
    "app.yaml         → the manifest. Users write this.",
    "blueprint.yaml   → the graph for the default language. Users write this.",
    "[lang]-blueprint → the graph for each additional language. Users write this.",
    "meta.ts          → raw self-facts. Lives in each package. Maintained by the package author.",
    "handlers/        → user business logic. Lives in the app.",
    "components/      → user UI. Lives in the app.",
  ],

  placementTest: {
    question: "Does this file know something from a higher layer?",
    rules: [
      "Checks if a type is real               → @vict/grammar (phonology)",
      "Checks if two types can connect         → @vict/grammar (phonology)",
      "Checks if a wire's contract is compatible → @vict/grammar (phonology + morphology)",
      "Defines what a piece IS                 → @vict/grammar (morphology)",
      "Declares what contract a piece uses      → @vict/grammar (morphology)",
      "Validates flow structure                → @vict/grammar (syntax)",
      "Parses YAML                             → @vict/grammar (orthography)",
      "Enforces handler output matches contract → @vict/lang-* (semantics)",
      "Processes a node when activated         → @vict/lang-* (semantics)",
      "Runs auth before processing             → @vict/lang-* (pragmatics)",
      "Caches a result                         → @vict/lang-* (pragmatics)",
      "Stores data between activations          → @vict/lang-* (pragmatics)",
      "Provides parallel/suspend/collect delivery → @vict/engine (phonetics)",
      "Serves context over HTTP                → @vict/gateway (discourse)",
      "Assembles agent-ready context           → @vict/agent (communicative competence)",
    ],
  },

  // ── Honest amendments ──
  // The model is a compass, not a prison. These are where it bends,
  // acknowledged explicitly.

  amendments: [
    {
      what: "Data contracts",
      tension: "Contracts validate shape, which is structural. But shapes carry meaning " +
               "({text: string, customer: string} means something specific). " +
               "This is phonology checking adjacency at the field level instead of the type level. " +
               "The engine validates shape, not meaning. A small impurity, contained and honest.",
      where: "Definitions in grammar.yaml (morphology). Compatibility checking in phonology. " +
             "Enforcement in language modules (semantics).",
    },
    {
      what: "Delivery primitives",
      tension: "The engine gains parallel, suspend, and collect delivery modes. " +
               "It knows HOW to deliver in multiple modes. It doesn't know WHAT it's " +
               "delivering or WHY. Still phonetics — just richer phonetics.",
      where: "Engine provides delivery primitives. Language modules define the types " +
             "(fan, join, gate) that USE those primitives.",
    },
    {
      what: "Contract enforcement",
      tension: "If contracts are declared, they must be enforced at runtime. " +
               "Unenforced contracts are stale documentation — the exact problem " +
               "derived knowledge was designed to prevent.",
      where: "Language modules wrap handler calls and validate output against " +
             "declared contracts. Enforcement lives in semantics. The cost is a " +
             "shape check per handler call.",
    },
  ],
};
```

### Why this is separate

An agent can know every type and every API endpoint and still produce code that violates the dependency direction, puts validation in a processor, or mixes phonology with semantics.

Principles prevent that. It's the **worldview** that keeps the system coherent as it grows.

---

## Component 4: Templates — "Show me what GOOD looks like"

Actual patterns. Starter code. What a real implementation looks like. Concrete, not abstract.

### What's in it

Templates come from two sources:
1. **Generic templates** — owned by `@vict/agent` (things every language needs)
2. **Language-specific templates** — contributed by each language module's `meta.ts`

```ts
// templates/registry.ts

export const genericTemplates = {
  "add-piece": {
    trigger: "When adding a new piece to the app",
    steps: [
      "1. Decide the type (check knowledge.types for what's available)",
      "2. Check the type's input/output contracts (what it accepts and produces)",
      "3. Add piece to the relevant blueprint.yaml under pieces:",
      "4. Add a wire in the relevant flow — ensure contract compatibility",
      "5. If type needs a handler, create src/handlers/[name].ts",
      "6. If effects needed, add under effects:",
      "7. POST /check to validate",
    ],
    files: {
      "blueprint.yaml": "add piece definition + flow wire",
      "src/handlers/[name].ts": "create if type requires a handler",
    },
    pitfalls: [
      "The handler's return value must match the piece's declared output contract",
      "Wires are rejected if source output doesn't match target input",
    ],
  },

  "add-flow": {
    trigger: "When creating a new data flow",
    steps: [
      "1. Define the flow name and description",
      "2. List wires: from → to with contract and optional condition",
      "3. Ensure all referenced pieces exist in pieces:",
      "4. Ensure every wire's contract is compatible (source output → target input)",
      "5. Add to the relevant blueprint.yaml under flows:",
      "6. POST /check to validate",
    ],
    files: {
      "[lang]-blueprint.yaml": "add flow definition",
    },
  },

  "debug-flow": {
    trigger: "When data isn't reaching a piece",
    steps: [
      "1. GET /context/trace/[pieceId] — see what feeds into it",
      "2. Check if upstream handler returns data matching its output contract",
      "3. Check if branch filter matches (wire.condition matches handler's branch signal)",
      "4. Check if flow scope is correct (wire.scope matches active flow)",
      "5. Check if pre-effect (auth) is rejecting",
      "6. GET /event-log — look for errors",
    ],
  },

  "add-language": {
    trigger: "When adding a new language module to an existing app",
    steps: [
      "1. npm install @vict/lang-X",
      "2. Add language entry to app.yaml under languages:",
      "3. Add blueprint entry to app.yaml under blueprints:",
      "4. Create X-blueprint.yaml with pieces, wires, flows, effects",
      "5. If cross-connections needed, add to app.yaml",
    ],
    files: {
      "app.yaml": "add language + blueprint entries",
      "X-blueprint.yaml": "create new file",
    },
    pitfalls: [
      "Cross-connections must use languageId.type format",
      "Type conflicts between languages will fail at boot",
      "Cross-grammar wires may need bridge transforms if contracts don't match",
    ],
  },

  "add-bridge-transform": {
    trigger: "When connecting pieces across languages and contracts don't match",
    steps: [
      "1. Check source piece's output contract and target piece's input contract",
      "2. Identify mismatched or missing fields",
      "3. Add a transform piece that accepts the source output and produces the target input",
      "4. Write a handler that maps fields between the two shapes",
      "5. Wire: source → bridge → target",
    ],
    files: {
      "blueprint.yaml": "add bridge piece + two wires",
      "src/handlers/[bridge-name].ts": "field mapping handler",
    },
    pitfalls: [
      "Bridge transforms are visible in the graph — they're a feature, not a workaround",
      "They make cross-domain data transformation explicit",
    ],
  },
};
```

### Language-specific templates

Each language contributes templates through `meta.ts`:

```ts
// lang-app meta.ts contributes:

templates: {
  "add-handler": {
    trigger: "When a function piece needs a handler",
    files: [
      {
        path: "src/handlers/[handlerName].ts",
        action: "create",
        content: `export default async function handlerName(input: any, ctx: HandlerContext) {
  // Your logic here
  // ctx.dataLayer.read/write for stores
  // Return value MUST match the piece's declared output contract
  return input;
}`,
      },
    ],
    pitfalls: [
      "Filename must match properties.handler value in blueprint.yaml",
      "Always return a value — even if just the input",
      "The return value is validated against the piece's output contract at runtime",
    ],
  },

  "add-effect": {
    trigger: "When adding caching, auth, or loading to a piece",
    yaml: `effects:
  - on: {{pieceId}}
    type: {{effectType}}
    rule: {{rule}}`,
    files: {
      "blueprint.yaml": "add under effects:",
    },
  },
}
```

`@vict/agent` collects these at query time and merges with generic templates.

---

## Registers — Mix and Match

Different tasks need different context. Registers are named bundles.

```ts
// registers/registers.ts

const REGISTERS: Record<string, Component[]> = {
  // I just showed up. Who are you?
  orient:       ['knowledge'],

  // I need to build something
  build:        ['knowledge', 'templates', 'communication'],

  // Something is broken
  debug:        ['knowledge', 'communication'],

  // I'm reviewing code
  review:       ['knowledge', 'principles'],

  // I'm creating a new language module
  'create-language': ['knowledge', 'principles', 'templates'],

  // I've never seen Vict before
  onboard:      ['knowledge', 'principles', 'communication', 'templates'],

  // Everything
  full:         ['knowledge', 'principles', 'communication', 'templates'],
};
```

### Usage

```
GET /context?register=build
  → Returns knowledge + templates + communication
  → No principles (agent already knows the model)
  → Targeted payload for the task

GET /context?register=debug
  → Returns knowledge + communication
  → Debugging protocols (what to check first)
  → No templates (not building)

GET /context?register=onboard
  → Returns EVERYTHING
  → The agent has never seen Vict before
  → Full competence package

GET /context/static?package=@vict/lang-app&register=onboard
  → Returns EVERYTHING from static mode
  → No running app needed
  → For first encounter before any app exists

GET /context
  → Defaults to 'full'
```

---

## Graph Tracing

The trace function — follows the live graph from a piece and returns the full path.

```ts
// trace.ts

export function trace(app: RunningApp, pieceId: string): TraceResult {
  const node = app.engine.getNode(pieceId);
  if (!node) return { error: `Piece not found: ${pieceId}` };

  const lang = app.languages.find(l => l.phonology.types.includes(node.type));

  return {
    piece: node,
    type: node.type,
    language: lang?.id ?? 'unknown',
    inputContract: lang?.getInputContract(node.type) ?? null,
    outputContract: lang?.getOutputContract(node.type) ?? null,
    receivesFrom: app.engine.getIncoming(pieceId).map(e => ({
      edge: e.id,
      source: e.from,
      sourceNode: app.engine.getNode(e.from),
      scope: e.scope,
      condition: e.properties?.on ?? null,
    })),
    flowsTo: app.engine.getOutgoing(pieceId).map(e => ({
      edge: e.id,
      target: e.to,
      targetNode: app.engine.getNode(e.to),
      scope: e.scope,
      condition: e.properties?.on ?? null,
    })),
    containedBy: app.engine.getParent(pieceId),
    contains: app.engine.getChildren(pieceId),
    storeState: getStoreState(app, pieceId),
  };
}
```

---

## What the Agent Actually Sees

One call. `GET /context?register=build`. Returns:

```json
{
  "knowledge": {
    "framework": {
      "model": "Linguistic. Layers with blinders.",
      "packages": [
        { "name": "@vict/engine",   "layer": "Phonetics",     "rule": "Raw marks, delivery loop, delivery primitives" },
        { "name": "@vict/grammar",  "layer": "Phonology→Syntax", "rule": "Type system, contracts, YAML parsing" },
        { "name": "@vict/runtime",  "layer": "Orchestration", "rule": "Boots from app.yaml" },
        { "name": "@vict/agent",    "layer": "Communicative", "rule": "Agent briefing" },
        { "name": "@vict/gateway",  "layer": "Discourse",     "rule": "HTTP transport" }
      ]
    },
    "languages": [
      {
        "id": "app",
        "types": {
          "input": {
            "connectsTo": ["function", "data"],
            "requiredProperties": [],
            "inputContract": null,
            "outputContract": "declared-output",
            "description": "Entry point for user actions.",
            "example": "pieces:\n  - id: my-btn\n    type: input\n    does: \"Button click\""
          },
          "function": {
            "connectsTo": ["function", "output", "data", "external"],
            "requiredProperties": ["handler"],
            "inputContract": "declared-input",
            "outputContract": "declared-output",
            "description": "Executes a handler. Output validated against declared contract.",
            "example": "pieces:\n  - id: search\n    type: function\n    does: \"Search\"\n    input: search-query\n    output: search-result\n    properties:\n      handler: searchCode"
          }
        },
        "contracts": {
          "search-query": {
            "fields": [
              { "name": "text", "type": "string", "required": true }
            ],
            "extends": null
          },
          "search-result": {
            "fields": [
              { "name": "items", "type": "array", "required": true },
              { "name": "count", "type": "number", "required": true }
            ],
            "extends": null
          }
        },
        "handlers": ["searchCode", "incrementCounter"],
        "pieces": [
          { "id": "search-input", "type": "input", "output": "search-query" },
          { "id": "run-query", "type": "function", "input": "search-query", "output": "search-result" }
        ],
        "flows": [
          { "name": "search-flow", "wires": [{ "from": "search-input", "to": "run-query", "carries": "search-query" }] }
        ],
        "stores": { "search-results": { "count": 3 } },
        "procedures": { "add-handler": { "steps": [...], "pitfalls": [...] } },
        "rules": ["Handler filename = handler name", "Handler output validated against declared contract"]
      }
    ],
    "app": {
      "name": "Ara Studio",
      "pieces": [...],
      "stores": {...}
    }
  },
  "templates": {
    "add-piece": { "trigger": "...", "steps": [...], "files": [...], "pitfalls": [...] },
    "add-handler": { "trigger": "...", "files": [...], "pitfalls": [...] },
    "add-bridge-transform": { "trigger": "...", "steps": [...] }
  },
  "communication": {
    "api": { "endpoints": [...] },
    "protocols": { "before-changing-code": [...], "debugging": [...] }
  }
}
```

**One call. Complete competence. The agent can act immediately.**

---

## The Stale Analysis

| Component | Source | Stale risk |
|---|---|---|
| **Knowledge** — types, connections, properties | Derived from grammar.yaml | **None. Live.** |
| **Knowledge** — contracts, fields | Derived from grammar.yaml | **None. Live.** |
| **Knowledge** — pieces, flows, stores | Derived from engine | **None. Live.** |
| **Knowledge** — handlers | Walked from filesystem | **None. Live.** |
| **Knowledge** — type descriptions | Hand-written in meta.ts (~1 line each) | Low. Rarely changes. |
| **Knowledge** — procedures, rules | Hand-written in meta.ts | Low. Changes with major features only. |
| **Principles** | Hand-written in agent | Very low. The model is stable. |
| **Communication** — API endpoints | Hand-written in agent | Low. API surface changes rarely. |
| **Communication** — protocols | Hand-written in agent | Medium. New patterns emerge. |
| **Templates** — generic | Hand-written in agent | Medium. New patterns emerge. |
| **Templates** — language-specific | Hand-written in lang-* meta.ts | Medium. Changes with language features. |

**80% derived (zero stale risk). 20% hand-written (small, stable, lives next to the code).**

---

## Summary

```
meta.ts (each package)   → raw facts (what I am, what my types do, what contracts I use)
@vict/agent              → assembles facts into understanding
@vict/gateway            → delivers understanding over HTTP

Agent owns:
  - Derivation logic (walks live data + merges with meta.ts)
  - Static derivation (reads files from disk, no running app needed)
  - Principles (the model, governance, placement test, honest amendments)
  - Communication (API surface, interaction protocols)
  - Template collection (generic + language-specific)
  - Register assembly (mix and match per task)
  - Graph tracing (follow live graph from a piece, include contracts)

Gateway owns:
  - HTTP routing
  - Calls agent.buildContext() or agent.buildStatic() or agent.trace()
  - Serves the response
  - Nothing else
```
