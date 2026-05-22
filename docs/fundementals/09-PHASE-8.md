# Phase 8 — Runtime Merge + HTTP

## Files to REWRITE (not edit)

This is the biggest structural phase. Most files here are new, but two existing files get full rewrites:

- **`runtime/src/runtime.ts`** → rewrite as `runtime/src/boot.ts`. The current boot() takes a pre-built GrammarDefinition + parsed blueprint. The new boot() reads app.yaml and discovers language modules. Different signature, different flow, different config. Write fresh.
- **`runtime/src/multi-runtime.ts`** → rewrite as `runtime/src/multi-boot.ts`. Same reasoning — the multi-boot flow changes from accepting factory-built entries to discovering language modules from app.yaml.
- **`runtime/src/combined-grammar.ts`** → split into three files: `combined-validator.ts`, `combined-processor.ts`, `combined-editor.ts`. Each is a dispatcher matching one engine plug. Do not patch the combined grammar — write three clean dispatchers.
- **`runtime/src/types.ts`** — rewrite. Merge gateway types (Servable, GatewayOptions) into runtime types. Replace BootConfig with app.yaml-based config. Add AppInstance with full v4-B API.
- **`gateway/src/gateway.ts`** → move and rewrite as `runtime/src/http.ts`. Add new v4-B endpoints (/grammar, /state, /graph, /edit, /test/:id, /trace/:id). The current gateway has 6 routes. The new one has 10.

## Before you start

1. READ the v4-B runtime spec:
   `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/01-PROPOSAL.md` (section "Package 4: @vict/runtime")

2. READ the HTTP surface spec:
   `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/05-GATEWAY.md`

3. READ the v4-B architecture for boot + merge:
   `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/03-ARCHITECTURE.md` (sections "The Boot Sequence" and "Package-by-Package")

4. READ the current runtime:
   `/Users/YBRJ/Desktop/RZ/Vict/runtime/src/runtime.ts`
   `/Users/YBRJ/Desktop/RZ/Vict/runtime/src/multi-runtime.ts`
   `/Users/YBRJ/Desktop/RZ/Vict/runtime/src/combined-grammar.ts`
   `/Users/YBRJ/Desktop/RZ/Vict/runtime/src/app-parser.ts`
   `/Users/YBRJ/Desktop/RZ/Vict/runtime/src/types.ts`

5. READ the current gateway:
   `/Users/YBRJ/Desktop/RZ/Vict/gateway/src/gateway.ts`
   `/Users/YBRJ/Desktop/RZ/Vict/gateway/src/types.ts`
   `/Users/YBRJ/Desktop/RZ/Vict/gateway/src/cli.ts`

6. Run existing tests:
   ```bash
   cd /Users/YBRJ/Desktop/RZ/Vict/runtime && npm test    # 40
   cd /Users/YBRJ/Desktop/RZ/Vict/gateway && npm test    # 9
   ```
   Record test counts. All must pass.

## What to build

### Part A: New file structure

Restructure `/Users/YBRJ/Desktop/RZ/Vict/runtime/` to:

```
runtime/src/
  boot.ts                 ← boot(appYaml) — single entry, reads app.yaml
  multi-boot.ts           ← bootMulti(config) — multi-language variant
  combined-validator.ts   ← wraps grammar validation as engine Validator plug
  combined-processor.ts   ← routes processNode to owning language module
  combined-editor.ts      ← routes edit validation to grammar
  app-instance.ts         ← AppInstance / MultiAppInstance with full API
  http.ts                 ← HTTP server (absorbed from gateway)
  cli.ts                  ← CLI: npx vict ./my-app --port 4321
  types.ts                ← all runtime types
  index.ts                ← public API
```

### Part B: Boot from app.yaml

The old pattern (DEAD):
```ts
const appEntry = createAppFlowEntry({ handlers: {...}, grammarYaml, blueprintYaml });
const app = await bootMulti({ grammars: { app: appEntry } });
```

The new pattern:
```ts
const appYaml = readFileSync(resolve(appDir, 'app.yaml'), 'utf-8');
const app = await boot(appYaml);
```

Boot sequence (from v4-B architecture):
1. Read app.yaml
2. Load language modules (declared in app.yaml — discover by module name)
3. Register type inventories (from each language's grammar.yaml)
4. Parse blueprints (one per language)
5. Pre-boot languages (populate state for validation)
6. Merge engine data (nodes + edges from all blueprints)
7. Create engine + plug in combined validator, processor, editor
8. Load merged blueprint (validates types, adjacency, contracts)
9. Boot languages (full init with engine access)
10. Return AppInstance

### Part C: Combined validator

`combined-validator.ts` wraps grammar validation as the engine's Validator plug.

```ts
class CombinedValidator implements Validator {
  validateEdge(edge, nodes) {
    // Find owning language for from/to nodes
    // Same language → delegate to grammar validation
    // Cross-language → check cross-connections + contract compatibility
  }
  validateGraph(nodes, edges) {
    // Delegate to each language for its own subgraph
    // Merge results
  }
}
```

### Part D: Combined processor

`combined-processor.ts` routes processNode to the owning language:

```ts
class CombinedProcessor implements Processor {
  processNode(node, payload) {
    const langId = typeOwnership.get(node.type);
    const lang = languages.get(langId);
    return lang.processNode(node, payload, buildContext());
  }
}
```

### Part E: AppInstance with full API

`app-instance.ts` implements the AppInstance interface from the v4-B spec:

```ts
interface AppInstance {
  engine: GraphEngine;
  inject(pieceId, payload): Promise<void>;
  read(languageId, storeId): any[];
  onEvent(listener): () => void;
  onLanguageEvent(listener): () => void;
  setFlow(flowName): void;
  describe(): GrammarSchema;
  inspect(): InspectionResult;
  check(blueprintYaml): LoadResult;
  execute(nodeId, payload): Promise<ExecutionResult>;
  edit(batch): EditBatchResult;
  test(pieceId, payload): TestResult;
  trace(pieceId): TraceResult;
  getEventLog(): LoggedEvent[];
  clearEventLog(): void;
  getGraph(): string;
}
```

### Part F: HTTP server

Port gateway's HTTP routing into `runtime/src/http.ts`. ~100 lines of `createServer` + URL routing + JSON serialization.

All endpoints from the v4-B gateway spec:

| Method | Path | Purpose |
|---|---|---|
| GET | /grammar | Merged grammar from all languages |
| GET | /graph | Current live graph as YAML |
| GET | /state | Pieces, stores, events |
| POST | /edit | Incremental graph changes |
| POST | /test/:id | Test one piece in isolation |
| POST | /execute | Inject data, run delivery loop |
| POST | /check | Validate without loading |
| GET | /trace/:id | Follow graph from piece |
| GET | /event-log | Events with timestamps |
| DELETE | /event-log | Clear log |

### Part G: CLI

`runtime/src/cli.ts`:

```ts
const appDir = resolve(process.argv[2] || '.');
const port = parseInt(process.argv.find(a => a.startsWith('--port'))?.split('=')[1] || '4321');
const appYaml = readFileSync(resolve(appDir, 'app.yaml'), 'utf-8');
const app = await boot(appYaml);
const server = serve(app, { port });
console.log(`Vict on ${server.url}`);
```

Usage: `npx tsx runtime/src/cli.ts ./my-app --port=4321`

### Part H: Gateway package is deprecated

After this phase, gateway code lives in runtime. DO NOT delete the gateway package yet. Just stop importing from it.

## Write tests FIRST

Runtime tests:
- Boot single-language app from app.yaml
- Boot multi-language app from app.yaml
- Combined validator: same-language edge → delegates correctly
- Combined validator: cross-language edge → checks cross-connections
- Combined processor: routes to correct language module
- AppInstance.inject → triggers delivery loop
- AppInstance.execute → returns structured result with events
- AppInstance.edit → applies valid batch, rejects invalid
- AppInstance.test → runs in isolation, no side effects
- AppInstance.inspect → returns pieces, stores, events
- AppInstance.getGraph → returns round-trippable YAML

HTTP tests (port from gateway):
- All existing gateway tests pass under new routing
- /grammar returns merged grammar
- /state returns live state
- /edit accepts valid batch, rejects invalid
- /test/:id runs in isolation
- /execute returns structured result
- /trace/:id follows graph

## How to verify

```bash
cd /Users/YBRJ/Desktop/RZ/Vict/runtime && npm test     # rewritten tests + HTTP tests
cd /Users/YBRJ/Desktop/RZ/Vict/engine && npm test       # unchanged
cd /Users/YBRJ/Desktop/RZ/Vict/app-flow && npm test     # unchanged
```

All existing engine and app-flow tests must pass.

Write results in `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/phase8-results.md`
