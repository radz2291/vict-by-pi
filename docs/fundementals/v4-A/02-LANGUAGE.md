# @vict/lang-* — Language Modules

## What a Language Module Is

A language module owns one domain. It ships a grammar.yaml that declares types, connections, contracts, and a guide. It implements processors that give those types meaning. It enforces contracts at runtime. It manages state for its pieces.

A language module depends only on `@vict/engine`. Never on `@vict/runtime`. Never on another language module.

---

## The grammar.yaml Format

One file. Complete specification. An AI reading this knows everything it needs to build a valid app.

```yaml
id: app

types:
  source:
    description: "Entry point. Signal arrives from outside the graph."
    connects-to: [transform, sink, store, fan, gate]
    properties:
      trigger:
        type: string
        values: [form-submit, webhook, schedule, manual]
        description: "What fires this source."

  transform:
    description: "Runs a handler or behavior. The workhorse."
    connects-to: [transform, sink, store, call, fan, gate, join]
    properties:
      handler:
        type: string
        description: "Handler function name. Mutually exclusive with behavior."
      behavior:
        type: object
        description: "Declarative transform. Mutually exclusive with handler."
      params:
        type: map
        description: "Parameters merged into signal before processing. Supports {{store.field}} bindings."

  sink:
    description: "Exit point. Delivers signal out of the graph."
    connects-to: []
    properties:
      handler:
        type: string
        description: "Handler that delivers the output."

  store:
    description: "Holds state. Cross-scope readable. Written to by sinks, transforms, and behaviors."
    connects-to: [transform]
    properties:
      schema:
        type: string
        description: "Contract name for the shape of data this store holds."
      persist:
        type: string
        values: [memory, local, session]
        description: "Persistence mode. Default: memory."
    cross-scope: true

  call:
    description: "Calls an external system. API, SDK, service."
    connects-to: [transform, sink, fan, gate, join]
    properties:
      handler:
        type: string
        required: true
        description: "External handler name."
      protocol:
        type: string
        values: [http, grpc, websocket, sdk]
        description: "Communication protocol (informational)."

  gate:
    description: "Suspends until external signal or timeout."
    connects-to: [transform, sink, call]
    properties:
      timeout:
        type: number
        description: "Seconds before timeout branch fires."
    branches: [responded, timeout]

  fan:
    description: "Splits signal across an array field. One output per element."
    connects-to: [transform, call, gate]
    properties:
      over:
        type: string
        required: true
        description: "Field name containing the array to iterate."
      as:
        type: string
        required: true
        description: "Name given to each element in output signal."

  join:
    description: "Merges signals. Waits for all expected inputs before continuing."
    connects-to: [transform, sink, call, fan]

contracts:
  - name: error-signal
    fields:
      - name: pieceId
        type: string
        required: true
      - name: error
        type: string
        required: true
      - name: payload
        type: object
        required: true
      - name: timestamp
        type: string
        required: true

  # Language-specific contracts
  - name: order
    fields:
      - name: id
        type: string
        required: true
      - name: customer
        type: string
        required: true
      - name: items
        type: array
        of: order-item
        required: true
      - name: total
        type: number
        required: true

effect-types:
  loading:  { phase: wrap }
  caching:  { phase: wrap }
  auth:     { phase: pre }
  validate: { phase: pre }
  log:      { phase: post }
  error:    { phase: post }

guide:
  procedures:
    add-handler:
      steps:
        - "Create src/handlers/[name].ts"
        - "Export default async function(input, ctx)"
        - "Return value must match piece's declared output contract"
      pitfalls:
        - "Filename must match properties.handler value"
        - "Always return a value — even if just the input"
        - "Handler output is validated against declared contract at runtime"
    add-piece:
      steps:
        - "Decide type (check types above)"
        - "Add to blueprint.yaml under pieces:"
        - "Declare input/output contracts if carrying important data"
        - "Add wire in the relevant flow — ensure contract compatibility"
        - "If type needs handler, create handler file"
        - "If type needs behavior, add behavior property"
        - "POST /check to validate, or POST /edit to add live"
    add-behavior:
      steps:
        - "Choose behavior type: map, call, write, route, pick, default, template"
        - "Add behavior property to the transform piece"
        - "Behavior is mutually exclusive with handler"
        - "Test with POST /test/{pieceId}"
      pitfalls:
        - "One verb per behavior — no chaining"
        - "If you need multiple steps, use multiple pieces"
        - "call behavior: never hardcode secrets, use {{config.X}}"
    debug-flow:
      steps:
        - "GET /trace/{pieceId} — see the path"
        - "POST /test/{pieceId} — test the piece in isolation"
        - "Check if handler output matches declared contract"
        - "Check if branch filter matches wire condition"
        - "Check if flow scope is correct"
        - "GET /inspect — check store state"
        - "GET /event-log — look for errors"

  rules:
    - "Handler output is validated against declared contracts at runtime"
    - "Behaviors are pre-registered handlers — one code path, no special casing"
    - "Fan uses parallel delivery, gate uses suspended, join uses collected"
    - "store pieces are cross-scope — they feed transforms in any flow"
    - "Every piece has an implicit error output — wire it or the flow stops"
    - "The error-signal contract is built into every grammar"
```

---

## The LanguageModule Interface

```ts
interface LanguageModule {
  /** Language identifier */
  id: string;

  /** Parsed phonology from grammar.yaml */
  phonology: ParsedPhonology;

  /** Process a node. Called by engine during delivery loop. */
  processNode(node: EngineNode, payload: any, ctx: LanguageContext): Promise<ProcessResult>;

  /** Handle processing error. Called by engine on failure. */
  processError(node: EngineNode, error: any): Promise<ErrorResult>;

  /** Validate a proposed node addition. Called by engine during live edits. */
  validateNodeAddition(node: ProposedNode): ValidationResult;

  /** Validate a proposed edge addition. Called by engine during live edits. */
  validateEdgeAddition(edge: ProposedEdge, nodes: EngineNode[]): ValidationResult;

  /** Validate a proposed node removal. Called by engine during live edits. */
  validateNodeRemoval(id: string, affectedEdges: EngineEdge[]): ValidationResult;

  /** Validate a proposed edge removal. Called by engine during live edits. */
  validateEdgeRemoval(id: string): ValidationResult;
}
```

The language module fills all six methods. The engine calls them at the right time.

---

## The LanguageContext

Passed to every processor call. Everything the processor needs, nothing it doesn't.

```ts
interface LanguageContext {
  /** All pieces from the blueprint */
  pieces: Map<string, Piece>;

  /** All flows from the blueprint */
  flows: Map<string, Flow>;

  /** All declared contracts */
  contracts: Record<string, ContractShape>;

  /** State management */
  storeLayer: StoreLayer;

  /** Handler lookup */
  handlerRegistry: HandlerRegistry;

  /** Effect execution */
  effectRunner: EffectRunner;

  /** Edge lookup from engine */
  getOutgoing: (nodeId: string) => EngineEdge[];

  /** Event emission */
  emitEvent: (event: any) => void;

  /** Current active flow */
  executionFlow: string | null;

  /** Shape checker from engine */
  shapeChecker: ShapeChecker;

  /** Config values from environment */
  config: Record<string, string>;
}
```

No globals. No reaching outside the context. The context IS the processor's world.

---

## Processors

One file per type. Each receives `(node, payload, ctx)` and returns `ProcessResult`.

### The transform processor (the workhorse)

```
1. Look up piece
2. Check for declarative behavior → execute behavior, return result
3. Check for handler reference → call handler, validate output contract
4. Neither → passthrough
5. Build targets from outgoing edges
6. Return { result, targets }
```

See `05-BEHAVIORS.md` for behavior execution details.

### Contract enforcement

Every handler call is wrapped:

```ts
const result = await handler(payload, { storeLayer: ctx.storeLayer });

// Enforce output contract if declared
if (piece.output) {
  const contract = ctx.contracts[piece.output];
  if (contract) {
    const validation = ctx.shapeChecker.validate(result, contract);
    if (!validation.valid) {
      throw new Error(
        `Handler "${piece.properties.handler}" violated output contract "${piece.output}": ` +
        validation.errors.map(e => e.message).join(', ')
      );
    }
  }
}
```

### Target building

```ts
function buildTargets(nodeId: string, result: any, ctx: LanguageContext): Target[] {
  const outgoing = ctx.getOutgoing(nodeId);
  const targets: Target[] = [];

  // Determine branch signal
  let branch: string | undefined;
  let data = result;
  if (result && typeof result === 'object' && result.branch) {
    branch = result.branch;
    data = result.data;
  }

  // Check for done signal
  if (result && typeof result === 'object' && result.done === true) {
    return []; // stop delivery
  }

  for (const edge of outgoing) {
    // Skip error wires during normal processing
    if (edge.properties?.error) continue;

    // Branch filter
    if (edge.properties?.condition && edge.properties.condition !== branch) continue;

    // Flow scope filter (except store → transform cross-flow)
    const fromPiece = ctx.pieces.get(edge.from);
    if (ctx.executionFlow && edge.scope && edge.scope !== ctx.executionFlow) {
      if (fromPiece?.type !== 'store') continue;
    }

    targets.push({ edgeId: edge.id, payload: data });
  }

  return targets;
}
```

---

## State Management

Language modules that have stateful pieces (like `store`) manage their own state layer.

```ts
interface StoreLayer {
  init(pieces: Piece[]): void;
  read(storeId: string): any[];
  write(storeId: string, data: any): void;
  remove(storeId: string, id: string): void;
  clear(storeId: string): void;
  setAll(storeId: string, items: any[]): void;
  snapshot(): Record<string, any[]>;
}
```

Stores are created for each piece of type `store`. They survive across flow activations and across live edits (the engine never clears them).

---

## Handler Registry

```ts
interface HandlerRegistry {
  getHandler(name: string): FunctionHandler | undefined;
  getEffectHandler(name: string): EffectHandler | undefined;
  getExternal(name: string): ExternalHandler | undefined;
}

type FunctionHandler = (input: any, context: HandlerContext) => Promise<any>;
type EffectHandler = (input: any) => Promise<EffectResult>;
```

Handlers are passed in during app construction (via app.yaml config, typically auto-discovered from `src/handlers/*.ts`). The language module never constructs handlers — it only looks them up.

---

## Parsing grammar.yaml

Each language module parses its own grammar.yaml. The parser lives in the language module package.

```ts
interface ParsedPhonology {
  id: string;
  types: string[];
  validConnections: [string, string][];
  typeDefinitions: TypeDefinition[];
  contracts: ContractDefinition[];
  effectTypes: Record<string, { phase: string }>;
  guide?: GuideSection;
}
```

---

## File Structure

```
lang-[name]/
  grammar.yaml              ← types, connections, contracts, guide
  src/
    module.ts               ← creates LanguageModule, parses grammar.yaml
    processors/
      source.ts             ← source processor
      transform.ts          ← transform processor + contract enforcement + behavior dispatch
      sink.ts               ← sink processor
      store.ts              ← store processor
      call.ts               ← call processor
      gate.ts               ← gate processor (uses suspended delivery)
      fan.ts                ← fan processor (uses parallel delivery)
      join.ts               ← join processor (uses collected delivery)
    behaviors.ts             ← 7 built-in behavior handlers
    effects.ts               ← effect runner (pre/wrap/post)
    state.ts                 ← StoreLayer implementation
    parser.ts                ← grammar.yaml parser
    types.ts                 ← language-specific types
    index.ts                 ← public API
```

### Minimal language module: 5 files

```
grammar.yaml
src/module.ts
src/processors/              (minimum 1)
src/types.ts
src/index.ts
```

---

## What a Language Module Does NOT Do

- Does not know about other language modules
- Does not validate connections across languages (runtime does this)
- Does not boot the app (runtime does this)
- Does not serve HTTP (runtime does this)
- Does not depend on `@vict/runtime`

---

## Building a Language Module

### Step 1: Write grammar.yaml

Declare types, connections, contracts, and guide. This IS the specification.

### Step 2: Implement processors

One file per type. Each receives `(node, payload, ctx)` and returns `ProcessResult`.

### Step 3: Implement the module

`module.ts` parses grammar.yaml, creates the LanguageModule, wires processors.

```ts
// module.ts — minimal skeleton

import { readFileSync } from 'fs';
import { parseGrammar } from './parser.js';
import { processSource } from './processors/source.js';
import { processTransform } from './processors/transform.js';
// ... etc

const grammarYaml = readFileSync(new URL('../grammar.yaml', import.meta.url), 'utf-8');
const phonology = parseGrammar(grammarYaml);

export function createMyLanguage(config?: any): LanguageModule {
  return {
    id: phonology.id,
    phonology,

    async processNode(node, payload, ctx) {
      switch (node.type) {
        case 'source':   return processSource(node, payload, ctx);
        case 'transform': return processTransform(node, payload, ctx);
        // ... etc
        default: return { result: payload, targets: [] };
      }
    },

    async processError(node, error) {
      return { action: 'stop' };
    },

    validateNodeAddition(node) { /* delegate to phonology rules */ },
    validateEdgeAddition(edge, nodes) { /* check type pair + contract */ },
    validateNodeRemoval(id, affectedEdges) { /* check for orphaned wires */ },
    validateEdgeRemoval(id) { /* warn about orphans */ },
  };
}
```

### Step 4: Add to app.yaml

```yaml
languages:
  - id: mything
    module: "@vict/lang-mything"
    config:
      handlers: ./src/handlers/*.ts
```

No boot code. The runtime discovers and wires it.
