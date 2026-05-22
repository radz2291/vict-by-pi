# @vict/agent — Communicative Competence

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
| **Grammatical** — "Is this formally possible?" | What types exist? What connects to what? | **Knowledge** |
| **Feasible** — "Can this actually be done?" | How do I talk to the system? | **Communication** |
| **Appropriate** — "Is this the RIGHT way?" | How should I think about this? | **Principles** |
| **Performed** — "How do people ACTUALLY do it?" | Show me the pattern. | **Templates** |

---

## The Package

```
@vict/agent/
  src/
    index.ts                  ← public API: buildContext(), trace()

    knowledge/
      derive.ts               ← walks live system, merges with meta.ts
      build.ts                ← assembles knowledge from all sources

    principles/
      principles.ts           ← the model, governance, layer rules

    communication/
      protocols.ts            ← API endpoints, interaction patterns
                                debugging workflows, before/after procedures

    templates/
      collect.ts              ← collects templates from each language's meta
      registry.ts             ← template library
      lang-app.ts             ← app-language specific templates
      lang-ai.ts              ← AI-language specific templates

    registers/
      registers.ts            ← named bundles: build, debug, onboard, etc.
      assemble.ts             ← assembles a register into one response

    context.ts                ← the main entry: buildContext(app, register)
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

Never depends on language modules directly. Reads their meta.ts through the running app at query time.

---

## Component 1: Knowledge — "What IS this?"

Derived from live data. Cannot go stale.

### What's derived (80% — always fresh)

```
What types exist                    → read grammar.yaml
What connects to what               → read grammar.yaml connects-to
What properties each type requires  → read grammar.yaml property definitions
What pieces exist                   → read engine.getAllNodes()
What flows exist                    → read parsed blueprints
What stores exist and their state   → read dataLayer.snapshot()
What cross-connections exist        → read app.yaml
What files exist in handlers/       → walk the directory
What packages are installed         → read package.json
What events happened                → read engine.getEventLog()
```

### What's hand-written (20% — small, stable)

From each package's `meta.ts`:

```
What each type DOES in plain language    → typeDescriptions (~1 line each)
How to extend this language              → procedures (small, step-based)
Behavioral rules that can't be derived   → rules (short, stable)
```

### How it works

```ts
// knowledge/build.ts

function buildKnowledge(app: RunningApp): Knowledge {
  // DERIVED: walk grammar.yaml from each loaded language
  const languages = app.languages.map(lang => {
    const grammar = lang.phonology; // live, already parsed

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

        example: generateExample(typeName, grammar),

        // HAND-WRITTEN: from the language's meta.ts
        description: lang.meta.typeDescriptions?.[typeName] ?? 'No description.',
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
      types,              // derived from grammar.yaml + meta.ts descriptions
      handlers,           // derived from filesystem
      pieces,             // derived from live engine
      stores,             // derived from live data layer
      procedures: lang.meta.procedures,   // hand-written from meta.ts
      rules: lang.meta.rules,             // hand-written from meta.ts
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
      { method: "GET",  path: "/context",              purpose: "Load agent context (you are here)" },
      { method: "GET",  path: "/context?register=X",   purpose: "Load specific register: build, debug, orient, onboard" },
      { method: "GET",  path: "/context/trace/:id",    purpose: "Trace graph from a specific piece" },
      { method: "POST", path: "/execute",              purpose: "Inject data at a piece and run the delivery loop" },
      { method: "GET",  path: "/inspect",              purpose: "Full live state: pieces, stores, events" },
      { method: "POST", path: "/check",                purpose: "Validate a proposed blueprint without loading" },
      { method: "GET",  path: "/describe",             purpose: "Grammar schema: types and connections" },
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
      "1. GET /context?register=onboard — load everything",
      "2. Read the principles section — understand the model",
      "3. Read the knowledge section — understand the types",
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
  model: "Linguistic. Six layers. Each knows only the layer below.",

  layers: [
    { name: "Phonetics",     package: "@vict/engine",   rule: "Stores marks. No opinions. No interpretation." },
    { name: "Phonology",     package: "@vict/grammar",  rule: "Validates shapes and adjacency. No meaning." },
    { name: "Morphology",    package: "@vict/grammar",  rule: "Defines pieces and composition. No behavior." },
    { name: "Syntax",        package: "@vict/grammar",  rule: "Validates flow structure. No execution." },
    { name: "Orthography",   package: "@vict/grammar",  rule: "Reads and writes YAML. No semantics." },
    { name: "Semantics",     package: "@vict/lang-*",   rule: "Processes nodes. What things DO." },
    { name: "Pragmatics",    package: "@vict/lang-*",   rule: "Effects, state, context. How things BEHAVE." },
    { name: "Orchestration", package: "@vict/runtime",  rule: "Boots and wires. The speaker." },
    { name: "Discourse",     package: "@vict/gateway",  rule: "HTTP transport. The pipe." },
    { name: "Communicative", package: "@vict/agent",    rule: "Briefs agents. The cultural advisor." },
  ],

  governance: [
    "Each layer only knows the layer below. Never up. Never skipping.",
    "If unsure where code belongs, ask: what linguistic layer is this concern?",
    "Engine doesn't interpret. Grammar doesn't execute. Languages don't validate.",
    "Language modules can only import @vict/engine and @vict/grammar.",
    "If a change requires modifying two layers, you're probably doing it wrong.",
  ],

  dependencyRule: "Always downward. lang-* → grammar → engine. Never the reverse.",

  stalePrevention: "If you build it, you describe it. If you change it, update meta.ts. Same commit.",

  fileOwnership: [
    "grammar.yaml     → the alphabet. Ships with the language module. Users never edit.",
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
      "Defines what a piece IS                 → @vict/grammar (morphology)",
      "Validates flow structure                → @vict/grammar (syntax)",
      "Parses YAML                             → @vict/grammar (orthography)",
      "Decides what happens when a node fires  → @vict/lang-* (semantics)",
      "Runs auth before processing             → @vict/lang-* (pragmatics)",
      "Caches a result                         → @vict/lang-* (pragmatics)",
      "Stores data between activations          → @vict/lang-* (pragmatics)",
      "Bridges to an external SDK              → @vict/lang-* (pragmatics)",
      "Stores a raw node with no interpretation → @vict/engine (phonetics)",
      "Delivers data along an edge             → @vict/engine (phonetics)",
      "Serves context over HTTP                → @vict/gateway (discourse)",
      "Assembles agent-ready context           → @vict/agent (communicative competence)",
    ],
  },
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
      "2. Add piece to the relevant blueprint.yaml under pieces:",
      "3. Add connection in the relevant flow under flows:",
      "4. If type needs a handler, create src/handlers/[name].ts",
      "5. If effects needed, add under effects:",
      "6. POST /check to validate",
    ],
    files: {
      "blueprint.yaml": "add piece definition + flow connection",
      "src/handlers/[name].ts": "create if type requires a handler",
    },
  },

  "add-flow": {
    trigger: "When creating a new data flow",
    steps: [
      "1. Define the flow name and description",
      "2. List connections: from → to with carries label",
      "3. Ensure all referenced pieces exist in pieces:",
      "4. Add to the relevant blueprint.yaml under flows:",
      "5. POST /check to validate",
    ],
    files: {
      "[lang]-blueprint.yaml": "add flow definition",
    },
  },

  "debug-flow": {
    trigger: "When data isn't reaching a piece",
    steps: [
      "1. GET /context/trace/[pieceId] — see what feeds into it",
      "2. Check if upstream handler returns data",
      "3. Check if branch filter matches (edge.properties.on)",
      "4. Check if flow scope is correct (edge.scope)",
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
      "4. Create X-blueprint.yaml with pieces, flows, effects",
      "5. If cross-connections needed, add to app.yaml",
    ],
    files: {
      "app.yaml": "add language + blueprint entries",
      "X-blueprint.yaml": "create new file",
    },
    pitfalls: [
      "Cross-connections must use languageId.type format",
      "Type conflicts between languages will fail at boot",
    ],
  },
};
```

### Language-specific templates

Each language can contribute templates through `meta.ts`:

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
  return input;
}`,
      },
    ],
    pitfalls: [
      "Filename must match properties.handler value in blueprint.yaml",
      "Always return a value — even if just the input",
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

GET /context
  → Defaults to 'full'
```

---

## The Assembler

One function. Takes running app + register name. Returns the full context.

```ts
// context.ts

export function buildContext(app: RunningApp, register: string = 'full'): AgentContext {
  const components = REGISTERS[register] ?? REGISTERS['full'];
  const result: AgentContext = {};

  if (components.includes('knowledge')) {
    result.knowledge = buildKnowledge(app);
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

---

## Graph Tracing

The trace function — follows the live graph from a piece and returns the full path.

```ts
// trace.ts

export function trace(app: RunningApp, pieceId: string): TraceResult {
  const node = app.engine.getNode(pieceId);
  if (!node) return { error: `Piece not found: ${pieceId}` };

  return {
    piece: node,
    receivesFrom: app.engine.getIncoming(pieceId).map(e => ({
      edge: e.id,
      source: e.from,
      sourceNode: app.engine.getNode(e.from),
      scope: e.scope,
    })),
    flowsTo: app.engine.getOutgoing(pieceId).map(e => ({
      edge: e.id,
      target: e.to,
      targetNode: app.engine.getNode(e.to),
      scope: e.scope,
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
      "model": "Linguistic. Six layers.",
      "packages": [
        { "name": "@vict/engine", "layer": "Phonetics", "role": "Raw graph" },
        { "name": "@vict/grammar", "layer": "Phonology → Syntax", "role": "Type system" },
        { "name": "@vict/runtime", "layer": "Orchestration", "role": "Boots from app.yaml" },
        { "name": "@vict/agent", "layer": "Communicative Competence", "role": "Agent briefing" },
        { "name": "@vict/gateway", "layer": "Discourse", "role": "HTTP transport" }
      ]
    },
    "languages": [
      {
        "id": "app",
        "types": {
          "input": {
            "connectsTo": ["function", "data"],
            "requiredProperties": [],
            "description": "Entry point for user actions.",
            "example": "pieces:\n  - id: my-btn\n    type: input\n    does: \"Button click\""
          },
          "function": {
            "connectsTo": ["function", "output", "data", "external"],
            "requiredProperties": ["handler"],
            "description": "Executes a handler function.",
            "example": "pieces:\n  - id: search\n    type: function\n    does: \"Search\"\n    properties:\n      handler: searchCode"
          }
        },
        "handlers": ["searchCode", "incrementCounter"],
        "pieces": [
          { "id": "search-input", "type": "input" },
          { "id": "run-query", "type": "function", "properties": { "handler": "searchCode" } }
        ],
        "flows": [
          { "name": "search-flow", "connections": [{ "from": "search-input", "to": "run-query" }] }
        ],
        "stores": { "search-results": { "count": 3 } },
        "procedures": { "add-handler": { "steps": [...], "pitfalls": [...] } },
        "rules": ["Handler filename = handler name"]
      }
    ],
    "app": {
      "name": "Ara Studio",
      "pieces": [...],
      "stores": {...}
    }
  },
  "templates": {
    "add-piece": { "trigger": "...", "steps": [...], "files": [...] },
    "add-handler": { "trigger": "...", "files": [...], "pitfalls": [...] }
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
meta.ts (each package)   → raw facts
@vict/agent              → assembles facts into understanding
@vict/gateway            → delivers understanding over HTTP

Agent owns:
  - Derivation logic (walks live data + merges with meta.ts)
  - Principles (the model, governance, placement test)
  - Communication (API surface, interaction protocols)
  - Template collection (generic + language-specific)
  - Register assembly (mix and match per task)
  - Graph tracing (follow live graph from a piece)

Gateway owns:
  - HTTP routing
  - Calls agent.buildContext() or agent.trace()
  - Serves the response
  - Nothing else
```
