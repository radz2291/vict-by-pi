# Agent-Ready Architecture — Concept
## Making the Engine Queryable by AI Agents

---

## THE PROBLEM

Right now the engine is a black box. It runs. It fires events. But an AI agent can't ask it questions.

When an AI agent builds an app, it needs to:
- **Discover** — "What does this app do? What pieces exist? What flows?"
- **Test** — "Fire this input with this payload. What happened?"
- **Debug** — "What data is in the store right now? Where did the flow break?"

In ARA v6, this is solved by an HTTP endpoint (`/api/engine`). An AI agent curls the endpoint, reads the blueprint as JSON, executes flows, inspects live state. The blueprint IS the API documentation.

Our engine needs the same capability — not the HTTP part (that's delivery), but the **queryability** part. The engine itself needs to be self-describing.

---

## THE INSIGHT FROM ARA v6

ARA exposes three things:

```
GET /api/engine              → Schema: types, valid connections, fields, rules
GET /api/engine?ext=pi       → Blueprint: pieces, flows, triggers, functions, data stores
GET /api/engine?debug=true   → Live state: what's actually in each store right now

POST /api/engine             → Execute: fire a trigger, get the result
```

The AI agent's workflow:

```
1. Read the schema     → "What kinds of things can I build with?"
2. Read the blueprint  → "What does this app actually have?"
3. Execute a flow      → "Let me test this with real data"
4. Check the state     → "Did it work? What's in the store?"
5. Fix and re-test     → Iterate until it works
```

No code reading required. The engine describes itself. The agent queries it.

---

## WHAT OUR ENGINE NEEDS

Three capabilities. All additive. Zero structural changes.

### 1. Schema Exposure — "What are the rules?"

The engine should be able to describe its grammar. Right now the grammar knows its types and valid connections, but the engine doesn't expose that information in a queryable way.

**What an agent needs to know:**

```
Types:            input, function, output, data, external
Valid connections: input→function, function→function, function→output,
                  function→data, data→function, function→external, external→function
Properties:       input has {kind, field, goesTo}, function has {handler, contains, params}, etc.
Effect types:     auth(pre), validation(pre), loading(wrap), caching(wrap), error(post), logging(post)
```

This is already in grammar.yaml. The grammar already parses it. We just need a method to expose it.

### 2. State Inspection — "What's in there right now?"

The engine should be able to report its current state. What nodes are loaded, what data is in each store, what flows exist, what events happened recently.

**What an agent needs to know:**

```
Pieces:           7 pieces loaded (2 inputs, 3 functions, 1 output, 1 data)
Flows:            "Send Message" — 2 connections
Data stores:      messages → [{id: "msg-1", text: "Hello World", timestamp: 1779076281988}]
Events:           [node-processed: msg-input, node-processed: send-message, node-processed: chat-display]
Errors:           none (or: validation failed on send-message — "Message is empty")
```

Most of this already exists. The grammar has `pieces`, `flows`, `effects`. The data layer has `read()` and `snapshot()`. The engine has `onEvent()`. We need to wrap these into a single query method.

### 3. Execution with Results — "What happened?"

Right now `inject()` is fire-and-forget. The caller injects data and listens to events. For an AI agent, we need something more: fire an input and get back a structured result.

**What an agent needs back:**

```
Executed:         msg-input → send-message → chat-display
Results:          send-message produced {id: "msg-1", text: "Hello World", ...}
Data written:     messages store now has 1 item
Errors:           none
Duration:         12ms
```

---

## HOW IT FITS THE ARCHITECTURE

```
Layer 1 (Engine):    Already has nodes, edges, grammar slot, events
                      ADD: getState() method — returns snapshot of loaded graph

Layer 2 (Grammar):   Already has pieces, flows, effects, data layer
                      ADD: describe() method — returns schema + state + data

Runtime:             Already has boot(), inject(), read(), onEvent()
                      ADD: inspect() method — returns everything an agent needs
                      ADD: execute() method — inject + collect results + return summary
```

**The delivery layer (HTTP endpoint) is NOT part of this.** That's a future concern — someone might build a SvelteKit app, an Express server, or a CLI tool that exposes these methods over HTTP. The engine and runtime just need to be queryable. How you deliver that queryability is delivery.

---

## THE QUERY INTERFACE

```typescript
// What an AI agent can ask:

// 1. "What are the rules?"
app.inspect()     → { schema: GrammarSchema, blueprint: BlueprintSummary, state: LiveState }

// 2. "Fire this and tell me what happened"
app.execute('msg-input', { text: 'Hello' })
  → { success: true, events: [...], dataChanges: {...}, errors: [] }

// 3. "What's in the store?"
app.read('messages')
  → [{ id: 'msg-1', text: 'Hello World', timestamp: 1779076281988 }]
```

### `inspect()` — Full Self-Description

```typescript
interface InspectionResult {
  // The grammar rules
  schema: {
    types: string[];
    validConnections: [string, string][];
    properties: Record<string, PropertyDef[]>;
    effectTypes: { name: string; phase: string }[];
  };

  // The app's structure
  blueprint: {
    app: { name: string; description: string };
    pieces: { id: string; type: string; does: string; [key: string]: any }[];
    flows: { name: string; does: string; connections: any[] }[];
    effects: { on: string; type: string; handler: string; rule: string }[];
  };

  // Live state right now
  state: {
    dataStores: Record<string, any[]>;
    activeFlow: string | null;
    errors: any[];
  };
}
```

### `execute()` — Test and Return

```typescript
interface ExecutionResult {
  success: boolean;
  events: RuntimeEvent[];          // everything that happened
  dataChanges: Record<string, any[]>; // stores that changed + their new values
  errors: any[];                   // any errors that occurred
  duration: number;                // milliseconds
}
```

---

## THE ARA v6 PATTERN

ARA v6 does something elegant: the `GET /api/engine` endpoint returns the kernel schema alongside the blueprint. The kernel schema is the engine's DNA — what types exist, what connections are valid, what properties each type has, what write intents are supported.

Our grammar.yaml already declares all of this:

```yaml
grammar:
  types:
    - name: input
      connectsTo: [function]
      properties: [kind, field, goesTo]
    # ...
  effects:
    - name: validation
      phase: pre
    # ...
```

The parser already converts this into `ParsedGrammar`. The grammar already stores it as `GrammarData`. We just need to expose it through a query method.

ARA v6 also separates **triggers** (callable inputs) from **functions** (executable pieces). An AI agent needs to know:

- "Which pieces can I fire?" → inputs (triggers)
- "What will happen when I fire them?" → the flow they're connected to
- "What data will change?" → downstream data stores

This is derivable from the graph. Input → find its connections → trace the flow → find data stores on the path.

---

## WHAT DOES NOT CHANGE

- Layer 1 engine — stays dumb. `getState()` is a read method, not intelligence.
- Grammar processors — unchanged.
- Handler files — unchanged.
- Blueprint YAML format — unchanged.
- The 188 existing tests — all stay green.

This is purely additive. We add methods that read existing state and return it. No behavior changes.

---

## GROWTH TRAJECTORY

**Phase 1 (this doc):** Engine is queryable. Runtime exposes `inspect()` and `execute()`. AI agents can programmatically discover, test, and debug apps.

**Phase 2 (delivery):** An HTTP endpoint wraps the runtime's query methods. AI agents can curl the app. This is a new package — `@ara/server` or similar — that depends on `@ara/runtime` and adds HTTP transport.

**Phase 3 (live debugging):** An AI agent builds an app in one session, starts it in a persistent process (tmux, Docker, background), and queries it live. Build → test → debug loop without leaving the session.

**Phase 4 (agent-native):** The AI agent doesn't just query the app. It receives the schema, generates a blueprint, writes handlers, boots the app, tests it, fixes it, and ships it — all in one session. The agent reads the inspect() output the way a developer reads a README.

Each phase builds on the previous one. Phase 1 is the foundation. Everything else is delivery.

---

## WHY THIS MATTERS FOR THE ARCHITECTURE

The queryability requirement reinforces the fractal:

```
grammar.yaml    → parseable data → engine reads it → agent queries it
blueprint.yaml  → parseable data → engine reads it → agent queries it
```

Both YAML files are self-describing. An AI agent reads them the same way the engine reads them. The same data flows through the same parser. The agent sees what the engine sees.

This is why the YAML-driven architecture matters. If the grammar was hardcoded TypeScript, an AI agent would have to read code to understand the rules. With grammar.yaml, the agent reads the same YAML the engine reads. One source of truth. Two consumers (engine + agent).

The architecture is ready for this because:
- All structure is data (YAML), not code
- All state is in data stores, not hidden in closures
- All events flow through the engine, not scattered across callbacks
- All handlers are named and discoverable
- All flows are named and traceable

We just need to add the query methods that expose what's already there.
