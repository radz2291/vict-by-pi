# @vict/runtime — Boot, Merge, HTTP

## What It Is

The orchestrator. Reads app.yaml. Discovers language modules. Merges their type systems. Boots the graph. Serves HTTP.

The runtime depends only on `@vict/engine`. It discovers language modules at boot time through app.yaml — never imports them directly. Language-agnostic. Works through the `LanguageModule` interface.

The runtime absorbs three functions that were separate packages in v1:
- **Boot orchestration** (was `@vict/runtime`)
- **HTTP serving** (was `@vict/gateway`)
- **Agent briefing** (was `@vict/agent` — now the runtime serves grammar.yaml directly)

---

## The Boot Sequence

One path. All apps. No per-language boot factories.

```
1.  Read app.yaml
2.  Discover language modules (declared in app.yaml)
3.  Load each language module (parse grammar.yaml, create LanguageModule)
4.  Merge phonologies (type inventory + adjacency + contracts)
5.  Parse blueprints (declared in app.yaml, one per language)
6.  Pre-boot languages (populate state needed for validation)
7.  Merge engine data (nodes + edges from all blueprints)
8.  Create engine + plug in validator (merged) and processor (merged)
9.  Load merged blueprint
      → validation checks: type existence, adjacency, contract compatibility
      → if anything fails: nothing loads (atomic)
10. Boot languages (full init with engine access)
11. Return running app
```

### The merged validator

Combines all language modules' validation rules into one engine validator:

```ts
class CombinedValidator implements Validator {
  constructor(
    private languages: Map<string, LanguageModule>,
    private typeOwnership: Map<string, string>,    // type → language id
    private crossConnections: CrossConnection[]
  ) {}

  validateEdge(edge, nodes) {
    // Find owning languages for from/to nodes
    // Same language → delegate to that language's validator
    // Cross-language → check cross-connections + contract compatibility
  }

  validateGraph(nodes, edges) {
    // Delegate to each language for its own subgraph
    // Merge results
  }
}
```

### The merged processor

Routes `processNode` to the owning language based on node type:

```ts
class CombinedProcessor implements Processor {
  constructor(
    private languages: Map<string, LanguageModule>,
    private typeOwnership: Map<string, string>
  ) {}

  async processNode(node, payload) {
    const langId = this.typeOwnership.get(node.type);
    const lang = this.languages.get(langId);
    if (!lang) return { result: payload, targets: [] };
    return lang.processNode(node, payload, this.buildContext());
  }
}
```

Same pattern for the merged editor. The engine sees one validator, one processor, one editor. It never knows it's running multiple languages.

---

## The app.yaml Format

```yaml
app:
  name: My App
  description: What this app does

languages:
  - id: app
    module: "@vict/lang-app"
    config:
      handlers: ./src/handlers/*.ts
      effectHandlers: ./src/effects/*.ts

  - id: ai
    module: "@vict/lang-ai"
    config:
      model: anthropic/claude-sonnet-4
      thinking: medium

blueprints:
  - language: app
    file: blueprint.yaml
  - language: ai
    file: ai-blueprint.yaml

cross-connections:
  - from: app.sink
    to: ai.source
  - from: ai.transform
    to: app.transform
```

**The naming convention:**

```
app.yaml               ← always this name (the manifest)
blueprint.yaml         ← the default/first language (always this name)
[lang]-blueprint.yaml  ← every additional language
layout.yaml            ← spatial layout (conventional name, if using lang-space)
```

**The formula:** YAML files = 1 (manifest) + number of languages used.

---

## The HTTP Surface

All endpoints served by the runtime. No separate gateway package.

### Endpoints

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/grammar` | Merged grammar from all active languages. Types, connections, contracts, guide. |
| `GET` | `/graph` | Current graph state in editable YAML format. |
| `POST` | `/edit` | Apply incremental changes to running graph. |
| `POST` | `/test/{id}` | Test one piece in isolation. No side effects. |
| `POST` | `/execute` | Inject signal at a piece, run the delivery loop. |
| `POST` | `/check` | Validate a proposed blueprint without loading. |
| `GET` | `/inspect` | Full live state: pieces, stores, events. |
| `GET` | `/trace/{id}` | Follow graph from a piece. Include contracts. |
| `GET` | `/event-log` | Recorded events with timestamps. |
| `DELETE` | `/event-log` | Clear the event log. |

### `/grammar`

Returns the merged grammar.yaml from all active language modules. This is the AI's briefing — one call, everything it needs.

```json
{
  "languages": [
    {
      "id": "app",
      "types": { "source": {...}, "transform": {...}, ... },
      "contracts": { "order": {...}, "error-signal": {...} },
      "guide": { "procedures": {...}, "rules": [...] }
    },
    {
      "id": "ai",
      "types": { "source": {...}, "transform": {...}, ... },
      "contracts": { "prompt": {...}, "response": {...} },
      "guide": { "procedures": {...}, "rules": [...] }
    }
  ],
  "crossConnections": [
    { "from": "app.sink", "to": "ai.source" }
  ]
}
```

### `/graph`

Returns the current graph serialized as the same YAML format the agent writes. Round-trippable.

### `/edit`

```json
POST /edit
{
  "add": [
    { "piece": { "id": "...", "type": "...", "does": "...", ... } },
    { "wire": { "from": "...", "to": "...", "carries": "...", "flow": "..." } }
  ],
  "remove": [
    { "type": "wire", "from": "...", "to": "..." }
  ]
}
```

Response:

```json
{
  "applied": true,
  "changes": { "added": [...], "removed": [...] },
  "validation": { "valid": true, "warnings": [] },
  "state": { "storesPreserved": true, "activeGatesPreserved": true }
}
```

Atomic: if anything fails, nothing applies.

### `/test/{id}`

```json
POST /test/validate-order
{
  "payload": { "items": [], "customer": "alice" }
}
```

Response:

```json
{
  "pieceId": "validate-order",
  "input": { "items": [], "customer": "alice" },
  "output": { "branch": "empty", "items": [], "customer": "alice" },
  "targets": [{ "edgeId": "...", "condition": "empty", "payload": {...} }],
  "contract": { "declared": "validated-order", "valid": true },
  "sideEffects": false,
  "duration": 3
}
```

Guaranteed no side effects: no store writes, no events, no downstream processing.

### `/trace/{id}`

Returns the full path through the graph from a piece, including contracts on each wire:

```json
{
  "piece": { "id": "charge-customer", "type": "transform", ... },
  "inputContract": "validated-order",
  "outputContract": "charge-result",
  "receivesFrom": [
    { "edge": "...", "source": "validate-order", "contract": "validated-order", "condition": "valid" }
  ],
  "flowsTo": [
    { "edge": "...", "target": "send-receipt", "contract": "charge-result" },
    { "edge": "...", "target": "alert-support", "contract": "error-signal", "error": true }
  ],
  "storeState": null
}
```

---

## The AppInstance

What boot returns. The public API for driving the app.

```ts
interface AppInstance {
  /** The running engine */
  readonly engine: GraphEngine;

  /** Inject signal at a piece */
  inject(pieceId: string, payload: any): Promise<void>;

  /** Read from a language module's store */
  read(languageId: string, storeId: string): any[];

  /** Listen to engine events */
  onEvent(listener: RuntimeEventListener): () => void;

  /** Listen to language module events */
  onLanguageEvent(listener: (event: any) => void): () => void;

  /** Set the active execution flow */
  setFlow(flowName: string): void;

  /** Describe the merged grammar */
  describe(): GrammarSchema;

  /** Full inspection */
  inspect(): InspectionResult;

  /** Validate a proposed blueprint */
  check(blueprintYaml: string): LoadResult;

  /** Execute and return structured result */
  execute(nodeId: string, payload: any): Promise<ExecutionResult>;

  /** Get the event log */
  getEventLog(): LoggedEvent[];

  /** Clear the event log */
  clearEventLog(): void;

  /** Live editing */
  edit(batch: EditBatch): EditBatchResult;

  /** Test a piece in isolation */
  test(pieceId: string, payload: any): TestResult;

  /** Trace the graph from a piece */
  trace(pieceId: string): TraceResult;

  /** Get the current graph as editable YAML */
  getGraph(): string;
}
```

---

## The CLI

```bash
# Boot any Vict app from its app.yaml
npx vict ./my-app --port 4321
```

The CLI reads app.yaml, boots the app generically, serves HTTP. No language-specific imports.

```ts
// cli.ts
const appYaml = readFileSync(resolve(appDir, 'app.yaml'), 'utf-8');
const app = await boot(appYaml);
const server = serve(app, { port });
console.log(`Vict on ${server.url}`);
```

---

## File Structure

```
runtime/
  src/
    boot.ts               ← boot(appYaml) — single entry point
    merged-validator.ts   ← Combines language validators
    merged-processor.ts   ← Routes to owning language
    merged-editor.ts      ← Routes edit validation to owning language
    app-instance.ts       ← AppInstance implementation
    http.ts               ← HTTP server + routing (absorbs gateway)
    cli.ts                ← CLI: boots from app.yaml, serves
    types.ts              ← BootConfig, AppInstance, endpoint types
    index.ts              ← Public API
```

---

## What the Runtime Does NOT Do

- Does not know what any type means (delegates to language modules)
- Does not define types or connections (reads from grammar.yaml)
- Does not parse grammar.yaml (language modules parse their own)
- Does not process nodes (delegates to language modules)
- Does not manage state (language modules manage their own stores)

It reads, discovers, merges, boots, and serves. That's all.
