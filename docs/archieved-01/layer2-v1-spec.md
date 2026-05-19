# Layer 2 Specification
## The App Grammar — Buildable Specification

---

## PURPOSE

This document specifies Layer 2 — the grammar that plugs into the Layer 1 engine. It defines the five piece types, the seven connection rules, the processing behavior for each type, and all supporting systems (effects, params, data stores, flow scoping, write intents).

This grammar registers through Layer 1's Grammar Slot. Layer 1 remains unchanged.

---

## REFERENCE

- Layer 1 engine: `../engine/src/`
- Layer 1 types: `../engine/src/types.ts`
- Existing mixed implementation: `../../05-ara-v6/src/lib/engine/`
- Framework v2 spec: `../../01/framework-v2.md`

---

## GRAMMAR REGISTRATION

The grammar registers with Layer 1's Grammar Slot providing:

```typescript
{
  id: 'ara-app-grammar',
  types: ['input', 'function', 'data', 'output', 'external'],
  validateEdge,
  validateGraph,
  processNode,
  processError,
}
```

Everything below defines what those four functions do.

---

## THE FIVE PIECE TYPES

### Type: Input

**Purpose:** Entry point for user or system actions. Fires a signal when something happens.

**Properties:**

| Property | Required | Description |
|----------|----------|-------------|
| kind | no | Input variant: tap, text, toggle, submit, swipe, select, file, voice |
| field | no | Payload key this input provides. Defaults to piece ID. |
| goesTo | no | Screen ID to navigate to (pure navigation only). Use `__back__` for back. |
| params | no | Key/value pairs injected into payload before handler execution. |

**Processing behavior:**
- Receives payload from user action
- Resolves params (merges piece params + flow config)
- Fires outgoing connections with the resolved payload
- If `goesTo` is set, emits a navigation event (does NOT go through a Function)

**Valid outgoing targets:** `function` only.

---

### Type: Function

**Purpose:** Transforms payloads. The brain. Pure data in, data out.

**Properties:**

| Property | Required | Description |
|----------|----------|-------------|
| handler | no | Handler module name (browser-safe) |
| server | no | Server-only handler module name |
| contains | no | List of Function piece IDs to execute sequentially |
| params | no | Key/value pairs resolved and injected before handler execution |
| logic | no | Plain English branching description |

**Processing behavior:**
1. Resolve params (piece params + flow config + runtime data references)
2. Run pre-effects: validation, auth
3. If pre-effect rejects → emit error, stop
4. Check cache (if caching effect registered and cache fresh) → return cached result
5. Emit loading start (if loading effect registered)
6. Execute handler:
   - If composed (contains inner Functions) → run parent handler first, then inner handlers sequentially, each feeding the next
   - If not composed → run handler directly
   - If no handler → pass through payload unchanged
7. Handle branching: if result has `{ branch: "name", data: ... }` → only fire connections matching that branch
8. Handle navigation: if result has `{ __navigate__: "screenId" }` → emit navigation event
9. Store in cache (if caching effect registered)
10. Run post-effects: logging
11. Emit loading end
12. Fire outgoing connections with result

**Context isolation:** A Function receives ONLY what flows through its incoming connection. Not the whole app. Not other flows. If a Function needs information, it arrives through a connection or through params.

**Valid outgoing targets:** `function`, `output`, `data`, `external`.

---

### Type: Output

**Purpose:** Renders data through components. Declares how a piece is displayed.

**Properties:**

| Property | Required | Description |
|----------|----------|-------------|
| format | no | Generic component format: list, grid, single, chart, badge, notification |
| component | no | Custom component name (overrides format) |
| source | no | Data piece ID to auto-display (no Function needed) |
| display | no | Space-separated field names to render |

**Processing behavior:**
- Receives data from incoming connection
- Emits display event with payload
- When `source` is declared, auto-subscribes to that Data store and displays updates without a Function

**Valid outgoing targets:** none. Output is a leaf.

---

### Type: Data

**Purpose:** Reactive store. Holds state that pieces and components can read.

**Properties:**

| Property | Required | Description |
|----------|----------|-------------|
| structure | no | Expected data structure description (informational) |
| persist | no | `"local"` to survive across sessions, undefined for in-memory |
| params | no | (rarely used) |

**Processing behavior (when written to):**
1. Parse write intent from payload
2. Execute the correct data operation:
   - `replace-all` → clear store, write all items
   - `delete` → remove item by ID
   - `update` → update specific fields on item by ID
   - `upsert` → write item (update if exists, create if not)
   - `append` → add item without deduplication
3. If no explicit intent → auto-detect: items with `id` field upsert, others append
4. Emit data-written event
5. Auto-trigger any Data → Function connections (reactive)

**Processing behavior (when read from):**
- Data → Function connections fire when data changes
- The current data in the store becomes the payload for the Function

**Reactivity:**
- Data stores are reactive — writes trigger downstream connections
- Initial hydration emission is skipped — persisted data does NOT re-trigger flows on boot
- Data → Function connections are cross-flow by design

**Valid outgoing targets:** `function` only.

---

### Type: External

**Purpose:** Gateway to outside systems. Calls APIs, SDKs, services.

**Properties:**

| Property | Required | Description |
|----------|----------|-------------|
| handler | no | External handler name (registry-based, browser-side) |
| config | no | Configuration merged into payload. Supports `{{storeId.field}}` references. |
| protocol | no | Communication protocol (informational) |
| endpoint | no | Service endpoint (informational) |
| params | no | (rarely used) |

**Processing behavior (request/response):**
1. Resolve config values (replace `{{storeId.field}}` with live data)
2. Merge resolved config into payload
3. Call the external handler's `request(operation, payload)` method
4. If handler returns an error → emit error event, stop. Errors never flow as valid data.
5. Emit result and fire outgoing connections

**Processing behavior (subscriptions):**
1. Subscribe action: call handler's `subscribe(channel, callback)` method
2. Track subscription with scope (`screen` or `global`) and originating flow
3. Incoming messages fire outgoing connections (inherently cross-flow)
4. Unsubscribe: call handler's `unsubscribe(channel)` method
5. Screen-scoped subscriptions auto-unsubscribe when navigating away
6. Global subscriptions survive navigation

**Processing behavior (streaming):**
1. Emit streaming start event
2. Call handler's stream method
3. Forward streaming events (text_delta, thinking_delta, tool_execution, done)
4. On turn_complete: fire connections with accumulated messages
5. On done: emit streaming complete, emit function-complete
6. Emit loading end

**Valid outgoing targets:** `function` only.

---

## CONNECTION RULES

### Valid Connections

| # | From | To | Description |
|---|------|----|-------------|
| 1 | Input | → Function | User action triggers brain |
| 2 | Function | → Function | Chain brains |
| 3 | Function | → Output | Brain sends to display |
| 4 | Function | → Data | Brain saves info |
| 5 | Data | → Function | Brain reads info (reactive, cross-flow) |
| 6 | Function | → External | Brain calls outside world |
| 7 | External | → Function | Outside world responds |

### Invalid Connections

| From | To | Why |
|------|----|-----|
| Input | → Output | Skipping the brain |
| Input | → Data | User action doesn't write directly |
| Input | → External | User action doesn't call outside directly |
| Data | → Output | Data doesn't go straight to screen |
| Data | → Data | Use a Function to move data |
| Data | → External | Use a Function to coordinate |
| External | → Output | Outside world doesn't write to display |
| External | → Data | Outside world doesn't touch data directly |
| External | → External | Use a Function to coordinate |
| Anything | → Input | Inputs fire, they're not targets |

### Edge Properties

| Property | Description |
|----------|-------------|
| carries | Required. Plain English description of what travels through this connection. |
| on | Optional. Branch label. Connection only fires when upstream Function returns matching branch. |
| scope | Flow name. Connections belong to their flow. |

---

## EFFECTS

Effects are modifiers applied to any Fusion piece. They don't change what the piece IS — they change how it behaves.

### Effect Types

| Type | Phase | Description |
|------|-------|-------------|
| validation | pre | Rejects if input data doesn't pass rules |
| auth | pre | Rejects if authorization conditions not met |
| loading | wrap | Emits loading state while piece executes |
| caching | wrap | Caches result with TTL. Skips execution on cache hit. |
| error | post | Handles errors from execution |
| logging | post | Records execution for analytics |

### Effect Structure

```typescript
{
  on: string;           // piece ID this effect applies to
  type: string;         // effect type
  handler: string;      // handler module name
  rule: string;         // plain English description of what this effect does
}
```

### Effect Execution Order

1. Validation effects (reject → stop)
2. Auth effects (reject → stop)
3. Check cache (hit → return cached, skip execution)
4. Emit loading start
5. Execute piece
6. Store in cache
7. Emit loading end
8. Error effects (on failure)
9. Logging effects

---

## PARAM RESOLUTION

Pieces declare what they need. The flow provides it.

### Resolution Order (later wins)

1. Handler's own defaults
2. Piece-level `params` from blueprint
3. Flow `config` (per-flow overrides)
4. Runtime data references

### Data Reference Syntax

```
{{storeId.field}}
```

Resolved at execution time against live data stores. Reads the specified field from the first item in the store.

Example: `{{session-data.userId}}` → reads `userId` from the first item in `session-data`.

### Param Resolution Function

```typescript
resolvePieceParams(piece, dataLayer, flowConfig?): Record<string, any>
```

Walks the resolution order, replaces `{{...}}` references with live data, returns a flat key/value map.

---

## DATA LAYER

### Data Store Interface

```typescript
interface IDataStore<T> {
  get(): T;
  set(value: T): void;
  update(updater: (current: T) => T): void;
  subscribe(listener: (value: T) => void): () => void;
}
```

### Data Store Factory

```typescript
type DataStoreFactory = (pieceId: string, persist: string, initial: any[]) => IDataStore<any[]>;
```

The factory determines the implementation:
- `MemoryDataStore` — pure in-memory, no persistence
- Adapter-provided store — can add persistence (localStorage), reactivity (Svelte), etc.

### Data Layer Operations

| Operation | Description |
|-----------|-------------|
| init(pieces) | Create a store for each Data piece |
| read(pieceId) | Read current value |
| write(pieceId, data) | Write with auto-upsert for items with `id` |
| remove(pieceId, id) | Remove item by ID |
| clear(pieceId) | Clear all items |
| update(pieceId, id, changes) | Update specific fields on item |
| setAll(pieceId, items) | Replace all data |
| snapshot() | Debug dump of all stores |

### Write Intents

Handlers return structured write intents instead of raw data:

| Intent | Fields | Description |
|--------|--------|-------------|
| replace-all | items | Clear store, write all |
| delete | id | Remove by ID |
| update | id, changes | Update fields on item |
| upsert | data | Write or update if exists |
| append | data | Add without dedup |

Legacy payloads without explicit intent: items with `id` field are upserted, others appended.

---

## FLOW SCOPING

Connections belong to their flow. When a flow is running, only its connections fire.

### Exceptions (cross-flow by design)

1. **Data → Function connections:** When data changes, any Function listening to that data hears it regardless of which flow is active.
2. **Subscription messages:** Realtime messages from External pieces arrive asynchronously and fire all their connections regardless of flow scope.

### Implementation

Each edge carries a `scope` property (the flow name). The grammar's `processNode` respects scope when routing targets — only edges matching the current execution flow fire, unless the edge originates from a Data piece or arrives from a subscription.

---

## HANDLER SYSTEM

### Layer 2 Handlers (Grammar Behavior)

These teach the engine how each piece type behaves. They're the same for every app using this grammar.

The `processNode` function in the grammar registration IS the Layer 2 handler. It switches on piece type and delegates to type-specific processing logic.

### Layer 3 Handlers (App Behavior)

These implement what each specific piece does. Unique per app.

```typescript
// Function handler
type FunctionHandler = (input: any, context: HandlerContext) => Promise<any>;

// Effect handler
type EffectHandler = (input: any) => Promise<{ pass: boolean; error?: string }>;

// External handler
interface ExternalHandler {
  request?: (operation: string, payload: any) => Promise<any>;
  subscribe?: (channel: string, callback: (data: any) => void) => void;
  unsubscribe?: (channel: string) => void;
}

// Handler context — provides controlled access to data layer
interface HandlerContext {
  dataLayer: DataLayer;
}
```

### Handler Registry

Layer 2 maintains a registry mapping handler names to their implementations. Loaded from:
- App handler modules (files in `handlers/` directory)
- Extension handler modules (files in extension `handlers/` directories)
- Manual registration (for tests)

---

## GRAPH VALIDATION

### Blueprint Validation Rules

1. Every piece must have: `id`, `type`, `does`
2. Piece `type` must be one of the five valid types
3. No duplicate piece IDs
4. Every connection `from` and `to` must reference existing pieces
5. Connection must follow the seven valid connection rules
6. Every connection must have `carries`
7. Composition (`contains`) must reference pieces of the same type
8. `source` references on Output must reference existing Data pieces
9. `goesTo` references must reference existing screens (or `__back__`)
10. Warnings for orphan pieces (not used in any flow or screen)

### Module Validation

When modules are present, cross-reference validation is deferred to after merge. All references must resolve in the merged graph.

---

## THE GRAMMAR'S processNode FUNCTION

This is the heart of Layer 2. When the Layer 1 runtime delivers data to a node, it calls this function.

```typescript
async processNode(node, payload): Promise<ProcessResult> {
  switch (node.type) {
    case 'input':    return processInput(node, payload);
    case 'function': return processFunction(node, payload);
    case 'output':   return processOutput(node, payload);
    case 'data':     return processData(node, payload);
    case 'external': return processExternal(node, payload);
  }
}
```

Each `process*` function:
1. Reads the node's properties
2. Resolves params
3. Executes type-specific logic
4. Returns `{ result, targets }` — the result payload and which edges to deliver to next

The `targets` array is built by looking up the node's outgoing edges from Layer 1's Edge System, applying branch filters (`on` property), and applying flow scoping rules.

---

## WHAT LAYER 2 DOES NOT DO

- Does not render UI (Screen layer — future)
- Does not implement specific piece logic (Layer 3 handlers)
- Does not manage graph storage (Layer 1)
- Does not deliver data (Layer 1 runtime)
- Does not know about any specific app (Layer 3)

Layer 2 defines the rules. Layer 3 plays by them. Layer 1 enforces them.
