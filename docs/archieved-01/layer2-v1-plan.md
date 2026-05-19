# Layer 2 Build Plan
## Building the App Grammar That Plugs Into the Engine

---

## CONTEXT

- Layer 1 engine: `../engine/` (built, 73 tests passing)
- Layer 2 concept: `layer2-concept.md`
- Layer 2 spec: `layer2-spec.md`
- Reference code (existing mixed engine): `../../05-ara-v6/src/lib/engine/`

Layer 2 is a separate package that imports Layer 1 and implements the `GrammarDefinition` interface. It provides all the intelligence: five piece types, seven connection rules, processing behavior, effects, params, data stores, flow scoping.

---

## REPO STRUCTURE

```
grammar/
  src/
    grammar.ts              ← GrammarDefinition implementation (registers into engine)
    validators.ts           ← Connection rules + graph validation
    processors/
      input.ts              ← Input piece processor
      function.ts           ← Function piece processor
      output.ts             ← Output piece processor
      data.ts               ← Data piece processor
      external.ts           ← External piece processor
    effects.ts              ← Effect system (pre/post/wrap effect execution)
    params.ts               ← Param resolution ({{data}} references, flow config)
    data-layer.ts           ← Data store management ( IDataStore factory, write intents)
    handler-registry.ts     ← Maps handler names to implementations
    types.ts                ← Grammar-specific types (Piece, Connection, Flow, etc.)
  tests/
    validators.test.ts
    processors/
      input.test.ts
      function.test.ts
      output.test.ts
      data.test.ts
      external.test.ts
    effects.test.ts
    params.test.ts
    data-layer.test.ts
    handler-registry.test.ts
    grammar.test.ts         ← Full grammar registration + integration
  package.json
  tsconfig.json
```

Depends on: `@ara/engine` (Layer 1).

---

## BUILD ORDER

---

### Step 1: Types

The grammar's own type vocabulary. Extends Layer 1 types with grammar-specific shapes.

```typescript
// types.ts

// The five valid piece types
export type AppPieceType = 'input' | 'function' | 'data' | 'output' | 'external';

// A blueprint piece (grammar-specific view of an EngineNode)
export interface AppPiece {
  id: string;
  type: AppPieceType;
  does: string;

  // Input
  kind?: string;         // tap, text, toggle, submit, swipe, select, file, voice
  field?: string;
  goesTo?: string;

  // Function
  handler?: string;
  server?: string;
  contains?: string[];
  logic?: string;

  // Output
  format?: string;       // list, grid, single, chart, badge, notification
  component?: string;
  source?: string;
  display?: string;

  // Data
  structure?: string;
  persist?: string;

  // External
  protocol?: string;
  endpoint?: string;
  config?: Record<string, any>;

  // Universal
  params?: Record<string, any>;
  bin?: string;
}

// A connection in the grammar's format
export interface AppConnection {
  from: string;
  to: string;
  carries: string;
  on?: string;            // branch label
  scope?: string;         // flow name
}

// A flow
export interface AppFlow {
  name: string;
  does: string;
  connections: AppConnection[];
  config?: Record<string, Record<string, any>>;
}

// An effect configuration
export interface AppEffect {
  on: string;             // target piece ID
  type: string;           // auth, loading, error, validation, caching, logging
  handler: string;        // handler module name
  rule: string;           // plain English description
}

// Blueprint structure
export interface AppBlueprint {
  app: { name: string; description: string };
  pieces: AppPiece[];
  flows: AppFlow[];
  effects: AppEffect[];
}

// Write intents
export type WriteIntent =
  | { intent: 'replace-all'; items: any[] }
  | { intent: 'delete'; id: string }
  | { intent: 'update'; id: string; changes: Record<string, any> }
  | { intent: 'upsert'; data: any }
  | { intent: 'append'; data: any };

// Handler types
export type FunctionHandler = (input: any, context: HandlerContext) => Promise<any>;
export type EffectHandler = (input: any) => Promise<{ pass: boolean; error?: string }>;

export interface ExternalHandler {
  request?: (operation: string, payload: any) => Promise<any>;
  subscribe?: (channel: string, callback: (data: any) => void) => void;
  unsubscribe?: (channel: string) => void;
}

export interface HandlerContext {
  dataLayer: any; // DataLayer reference
}
```

**Reference:** Your existing `types.ts` in `05-ara-v6/src/lib/`.

**Tests:** Types compile. Quick smoke test that the five type names exist as a set.

---

### Step 2: Handler Registry

Maps handler names to implementations. Loaded from app modules or registered manually.

```typescript
// handler-registry.ts

export class HandlerRegistry {
  registerHandler(name: string, handler: FunctionHandler): void
  registerEffectHandler(name: string, handler: EffectHandler): void
  registerExternal(name: string, handler: ExternalHandler): void

  getHandler(name: string): FunctionHandler | undefined
  getEffectHandler(name: string): EffectHandler | undefined
  getExternal(name: string): ExternalHandler | undefined

  loadHandlersFromModules(modules: Record<string, any>): void
  loadEffectsFromModules(modules: Record<string, any>): void
  loadExternalsFromModules(modules: Record<string, any>): void
}
```

**Reference:** Your existing `registry.ts`.

**Tests:**
- Register and retrieve handlers
- Load from modules map (path → name extraction)
- Missing handler returns undefined
- Separate registries for function, effect, and external handlers

---

### Step 3: Data Layer

Reactive data stores, one per Data piece. Write intent parsing.

```typescript
// data-layer.ts

export class DataLayer {
  init(pieces: AppPiece[]): void

  read(pieceId: string): any[]
  write(pieceId: string, data: any): void
  remove(pieceId: string, id: string): void
  clear(pieceId: string): void
  update(pieceId: string, id: string, changes: any): void
  setAll(pieceId: string, items: any[]): void

  getStore(pieceId: string): IDataStore | undefined
  snapshot(): Record<string, any[]>
}

// Write intent parser
export function parseWriteIntent(payload: any): WriteIntent | null
```

**Reference:** Your existing `data-layer.ts` + `memory-data-store.ts` + write intent logic in `types.ts`.

**Tests:**
- Init creates stores for Data pieces only
- Write auto-upserts items with `id` field
- Write appends items without `id`
- Remove by ID
- Clear all
- Update specific fields
- Write intent parsing: replace-all, delete, update, upsert, append
- Snapshot returns all stores

---

### Step 4: Param Resolution

Resolves piece params with data references and flow config.

```typescript
// params.ts

export function resolvePieceParams(
  piece: AppPiece,
  dataLayer: DataLayer,
  flowConfig?: Record<string, Record<string, any>>
): Record<string, any>

export function resolveDataRef(ref: string, dataLayer: DataLayer): any
```

**Reference:** Your existing `param-resolver.ts` — specifically `resolvePieceParams` and `resolveBlueprintParamValue`.

**Tests:**
- Resolves literal param values
- Resolves `{{storeId.field}}` data references
- Flow config overrides piece params
- Missing store returns undefined
- Nested field access (`{{session.user.name}}`)
- Non-string values pass through unchanged

---

### Step 5: Validators

Connection rules and graph validation.

```typescript
// validators.ts

export const VALID_CONNECTIONS: Array<[AppPieceType, AppPieceType]>

export function isConnectionValid(from: AppPieceType, to: AppPieceType): boolean

export function validateEdge(
  edge: EngineEdge,
  nodes: EngineNode[],
  pieceLookup: (id: string) => AppPiece | undefined
): ValidationResult

export function validateGraph(
  nodes: EngineNode[],
  edges: EngineEdge[],
  pieceLookup: (id: string) => AppPiece | undefined,
  options?: { hasModules: boolean }
): ValidationResult
```

**Reference:** Your existing `kernel-schema.ts` (VALID_CONNECTIONS, isConnectionValid) + `parser.ts` (validate function).

**Tests:**
- All seven valid connections return true
- All invalid connections return false
- Edge validation checks piece types
- Graph validation checks required fields (id, type, does)
- Graph validation checks duplicate IDs
- Graph validation checks connection references exist
- Graph validation checks composition same-type rule
- Graph validation checks source/goesTo references
- Orphan piece warnings
- Module mode skips cross-reference validation

---

### Step 6: Effects System

Runs pre-effects, wraps execution, runs post-effects.

```typescript
// effects.ts

export class EffectRunner {
  constructor(
    private handlerRegistry: HandlerRegistry,
    private dataLayer: DataLayer
  )

  // Run pre-effects (validation, auth). Returns null if all pass, error info if rejected.
  async runPreEffects(
    pieceId: string,
    effects: AppEffect[],
    payload: any
  ): Promise<{ pass: boolean; error?: string } | null>

  // Check cache. Returns cached result or null.
  checkCache(pieceId: string, effects: AppEffect[]): any | null

  // Store in cache
  storeCache(pieceId: string, result: any, effects: AppEffect[]): void

  // Run error effect
  async runErrorEffect(
    pieceId: string,
    effects: AppEffect[],
    error: any
  ): Promise<void>

  // Check if loading effect registered
  hasLoadingEffect(pieceId: string, effects: AppEffect[]): boolean

  // Check if caching effect registered
  hasCachingEffect(pieceId: string, effects: AppEffect[]): boolean
}
```

**Reference:** Effect execution logic scattered through `runner.ts` (preEffects filtering, caching check, loading emit, error handling, logging).

**Tests:**
- Pre-effects run in order (validation → auth)
- Pre-effect rejection stops execution
- Cache hit returns cached result
- Cache miss returns null
- Store cache with TTL
- Error effect is called on failure
- Loading detection
- Caching detection
- No effects → all pass

---

### Step 7: Processors — Input

```typescript
// processors/input.ts

export async function processInput(
  node: EngineNode,
  payload: any,
  context: ProcessorContext
): Promise<ProcessResult>
```

**Behavior:**
1. Resolve params
2. Merge params into payload
3. If `goesTo` set → emit navigation event
4. Return payload + all outgoing edges as targets

**Reference:** `runner.ts` → `fireInput()` method.

**Tests:**
- Fires with resolved params
- Navigation event when goesTo set
- No goesTo → no navigation
- Params override payload values

---

### Step 8: Processors — Function

```typescript
// processors/function.ts

export async function processFunction(
  node: EngineNode,
  payload: any,
  context: ProcessorContext
): Promise<ProcessResult>
```

**Behavior:**
1. Resolve params → merge into payload
2. Run pre-effects (validation, auth)
3. Check cache → return cached if fresh
4. Execute:
   - Composed → run parent handler, then inner handlers sequentially
   - Not composed → run handler
   - No handler → pass through
5. Handle branching result
6. Store cache
7. Build targets: outgoing edges filtered by branch and flow scope

**Reference:** `runner.ts` → `executeFunction()` method. This is the most complex processor.

**Tests:**
- Simple handler execution
- No handler → pass through
- Composed function runs inner handlers in sequence
- Branching result filters outgoing edges
- Pre-effect rejection stops execution
- Cache hit skips execution
- Navigation from handler result (`__navigate__`)
- Skip result (`__skip`)

---

### Step 9: Processors — Output

```typescript
// processors/output.ts

export async function processOutput(
  node: EngineNode,
  payload: any,
  context: ProcessorContext
): Promise<ProcessResult>
```

**Behavior:**
- Receive payload, emit as result
- No outgoing targets (leaf node)

**Tests:**
- Returns payload as result
- Empty targets array

---

### Step 10: Processors — Data

```typescript
// processors/data.ts

export async function processData(
  node: EngineNode,
  payload: any,
  context: ProcessorContext
): Promise<ProcessResult>
```

**Behavior:**
1. Parse write intent from payload
2. Execute the correct data operation on the DataLayer
3. If no explicit intent → auto-detect (upsert for items with `id`, append otherwise)
4. Build targets: outgoing edges (Data → Function connections, cross-flow)

**Reference:** `runner.ts` → `writeToData()` method + `setupDataTriggers()` for reactivity.

**Tests:**
- Replace-all intent
- Delete intent
- Update intent
- Upsert intent
- Append intent
- Auto-detect upsert for items with `id`
- Auto-detect append for items without `id`

---

### Step 11: Processors — External

```typescript
// processors/external.ts

export async function processExternal(
  node: EngineNode,
  payload: any,
  context: ProcessorContext
): Promise<ProcessResult>
```

**Behavior:**
1. Resolve config (replace `{{storeId.field}}` references)
2. Look up handler in registry
3. Handle subscribe/unsubscribe actions
4. Handle request/response calls
5. Error propagation (errors never flow as valid data)
6. Build targets: outgoing edges

**Reference:** `runner.ts` → `executeExternal()` + `executeRegistryExternal()` + `executeRemoteExternal()`.

**Tests:**
- Request/response via registry handler
- Subscribe action creates tracked subscription
- Unsubscribe action removes subscription
- Error from handler stops flow
- Config resolution with data references
- Missing handler → error

---

### Step 12: Grammar Assembly

Wire everything together into the `GrammarDefinition` that registers with Layer 1.

```typescript
// grammar.ts

export class AppGrammar implements GrammarDefinition {
  id = 'ara-app-grammar';
  types = ['input', 'function', 'data', 'output', 'external'];

  // Pluggable dependencies
  dataLayer: DataLayer;
  handlerRegistry: HandlerRegistry;
  effectRunner: EffectRunner;

  // Effect configurations
  effects: Map<string, AppEffect[]>;

  // Piece lookup (from blueprint)
  pieces: Map<string, AppPiece>;

  // Flow config lookup
  flows: Map<string, AppFlow>;

  validateEdge(edge, nodes): ValidationResult
  validateGraph(nodes, edges): ValidationResult
  async processNode(node, payload): Promise<ProcessResult>
  async processError(node, error): Promise<ErrorResult>
}
```

**The `processNode` switches on type and delegates to the correct processor. Each processor receives a `ProcessorContext` with access to:**

```typescript
interface ProcessorContext {
  grammar: AppGrammar;
  edgeSystem: EdgeSystem;      // from Layer 1 — for looking up outgoing edges
  dataLayer: DataLayer;
  handlerRegistry: HandlerRegistry;
  effectRunner: EffectRunner;
  pieces: Map<string, AppPiece>;
  flows: Map<string, AppFlow>;
  executionFlow: string | null; // current flow name for scoping
}
```

**Reference:** `engine.ts` → `initialize()` method shows how everything is wired together.

**Tests:**
- Grammar registers with Layer 1 engine
- Loads a blueprint and validates it
- Full execution flow: input → function → output
- Full execution flow: input → function → data → function → output
- Effects fire in correct order
- Params resolve correctly
- Flow scoping works
- Error handling works

---

### Step 13: Integration Test — The Messenger Skeleton

Map out the "Send Message" flow from your messenger app using the grammar:

```
Pieces:
  msg-text-input (input, kind: text, field: message)
  msg-send-tap (input, kind: tap)
  validate-msg (function)
  add-timestamp (function)
  save-msg (function)
  push-msg (external)
  chat-output (output, format: list, source: conversation-data)
  conversation-data (data, structure: "messages with sender, text, timestamp")

Flow: Send Message
  msg-send-tap → validate-msg       carries: { message text }
  validate-msg → add-timestamp      carries: { validated message }
  add-timestamp → save-msg          carries: { message with timestamp }
  save-msg → conversation-data      carries: { message to save }
  save-msg → push-msg               carries: { message to send }
```

Load this into the grammar, register it in the engine, inject at `msg-send-tap`, verify the message flows through the chain and lands in `conversation-data`.

**Reference:** Your existing `blueprint.yaml` examples in `05-ara-v6`.

---

## WHAT'S NOT IN SCOPE

- ❌ Screen/rendering system (future)
- ❌ Component resolution (future)
- ❌ Streaming state management (add later)
- ❌ Extension loading (add later)
- ❌ YAML parsing (Layer 3 concern — apps parse their own YAML and pass the structure)
- ❌ Layout engine (future, Screen layer)
- ❌ Navigation system (partial — `goesTo` emits events, actual navigation is Layer 3)

---

## RULES FOR THE BUILDER

1. **Layer 1 is immutable.** Do not modify the engine. Import it. Use its API. Nothing more.
2. **Everything goes through the Grammar Slot.** The grammar IS the interface between Layer 1 and Layer 2. No shortcuts.
3. **Reference the existing code.** Your `05-ara-v6/src/lib/engine/` has all the answers. Port the intelligence, leave the opinions about what "processing" means in the grammar.
4. **Each processor is testable alone.** Mock the context. Test the behavior. No need for the full engine in unit tests.
5. **Small files.** Under 200 lines each. If bigger, split.
6. **The grammar must pass the dumb test.** Register it in the engine. Run the integration test. Then swap it out for a different grammar and verify the engine still works.

---

## DELIVERABLES

After all 13 steps:

- `grammar/` package with all processors, effects, params, data layer, handlers
- Full test suite, all passing
- Integration test proving the grammar runs on Layer 1
- Messenger skeleton integration test proving a real flow works
- `package.json` with `@ara/engine` as a dependency
