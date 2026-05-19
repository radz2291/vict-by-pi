# Agent Queryability — Concept
## Six methods across three packages. Every grammar inherits. Every tool can query.

---

## WHAT THIS IS

An AI agent builds a Vict app. It writes YAML, writes handlers, boots the runtime. Then it needs to verify its own work — discover what it built, test if it works, see what happened, fix what broke.

Today the framework is a black box after boot. The agent can inject and read stores. That's it.

Six methods across three packages solve this:

| Package | Methods | What the agent asks |
|---|---|---|
| `@vict/engine` | `describe()`, `getEventLog()`, `clearEventLog()`, `check()` | "What are the rules? What happened? Would this work?" |
| `@vict/runtime` | `execute()`, `inspect()` | "What happened when I fired this? What's the full picture?" |
| `@vict/gateway` | HTTP bridge over all six | Any tool, any language, any process. |

Zero grammar changes. Zero app changes. 272 existing tests stay green.

---

## WHY IT EXISTS

ARA v6 proved what agents need. It exposed an HTTP endpoint at `/api/engine` that let any AI agent discover the app's schema, execute flows, inspect live data, and debug errors — all without reading source code. The agent that built the app could also test it in the same session.

ARA's solution was complete for one grammar in one delivery framework (SvelteKit). But it was architecturally coupled — the endpoint knew about one grammar's schema format, and it was baked into a SvelteKit route. It didn't scale to N grammars or other runtimes.

We take ARA's insight — the agent needs to query the running system — and put it at the right layers:

```
Layer 1 (Engine)      → Describe, Recall, Predict
Layer 2 (Runtime)     → Execute, Inspect
Layer 3 (Gateway)     → HTTP bridge
```

Each layer is independent. Each layer is additive. The engine doesn't know about HTTP. The runtime doesn't know about HTTP. The gateway is a thin transport that calls their methods.

---

## THE ENGINE: THREE READ METHODS

The engine gains three read-only capabilities. It stays dumb — these are queries, not intelligence.

### DESCRIBE — "What are the rules?"

The engine reads three fields from the grammar contract: `id`, `types`, `validConnections`. Returns them as a `GrammarSchema`.

The contract change: `validConnections` joins `GrammarDefinition`. This isn't adding a burden — every grammar already has `validConnections` as a public field. AppGrammar has it. CliGrammar has it. PiServiceGrammar has it. CombinedGrammar has it as a getter. We're making the contract honest about what's already true.

Zero grammar code changes. The TypeScript compiler just acknowledges reality.

### RECALL — "What happened?"

The engine's `Runtime` class already has a single `emit()` method that every event passes through. Add a ring buffer behind it. 500 events, timestamps since boot, oldest discarded.

Two new methods: `getEventLog()` returns a copy, `clearEventLog()` resets it. The existing `onEvent()` broadcast continues unchanged — the buffer is a parallel path, not a replacement.

### PREDICT — "Would this work?"

The engine's `Loader` already has all validation logic — duplicate ID checks, node creation, edge creation, grammar validation calls. Add `check()` that runs the same logic on temporary data structures. The real graph is never touched. The temp systems are garbage collected when the method returns.

Uses the grammar's existing `validateEdge()` and `validateGraph()` — the same methods every grammar already implements. `CombinedGrammar` dispatches these to the owning grammar. Works for multi-grammar setups automatically.

---

## THE RUNTIME: TWO COMPOSITION METHODS

The runtime already has access to everything an agent needs. It parses grammar YAML, holds the grammar instance, holds the data layer, holds the engine. Two methods compose these into agent-friendly answers.

### EXECUTE — "Fire this and tell me what happened"

`engine.inject()` already resolves after the full flow completes — it awaits the recursive `processNode`. `execute()` wraps it with event capture:

```
1. Subscribe to engine + grammar events
2. engine.inject(nodeId, payload)
3. Unsubscribe
4. Return { success, events, errors, duration }
```

The agent gets back a structured result. No guessing. No manual event subscription.

### INSPECT — "Full picture right now"

One call. Everything:

```
engine.describe()           → grammar schema (id, types, validConnections)
stored ParsedGrammar        → type details, property schemas, effect definitions
grammar.pieces              → all loaded pieces
grammar.flows               → all flows
dataLayer.snapshot()        → all data store contents (this method already exists)
engine.getEventLog()        → recent event history
```

The key insight: the runtime already parses `grammar.yaml` at boot. Today it extracts `types: string[]` and throws the full type definitions away. `inspect()` keeps them. Zero new parsing. Zero grammar knowledge. Just storing what the runtime already has.

For multi-grammar setups, `inspect()` merges from all grammars. Custom grammars (like pi-service) don't go through `parseGrammar()` — they get `typeDetails: undefined`. The agent can read their source directly for that level of detail.

---

## THE GATEWAY: HTTP BRIDGE

One new package. One file. Uses `node:http`. Zero framework dependencies.

The agent starts it once. It persists across queries. State accumulates between calls.

```bash
npx vict-gateway --grammar grammar.yaml --blueprint blueprint.yaml --port 4321
```

Six routes:

| Route | Maps to |
|---|---|
| `GET /describe` | `engine.describe()` |
| `GET /inspect` | `app.inspect()` |
| `GET /event-log` | `engine.getEventLog()` |
| `DELETE /event-log` | `engine.clearEventLog()` |
| `POST /execute` | `app.execute(nodeId, payload)` |
| `POST /check` | `app.check(yaml)` |

Any tool can query it. curl. Python. A browser. Another agent. HTTP is the universal interface.

This is the same pattern as ARA's `/api/engine` — but decoupled from any delivery framework. Not SvelteKit. Not Express. Just `node:http` calling runtime methods.

---

## HOW IT FITS THE ARCHITECTURE

```
BEFORE:

  GrammarDefinition          (contract: id, types, validate, process)
       ↓ implements
  AppGrammar / CliGrammar / PiServiceGrammar
       ↓ registered in
  GraphEngine                (dumb: nodes, edges, grammar slot, runtime)
       ↓ booted by
  Runtime                    (returns AppInstance with inject + read)
       ↓ used by
  Apps                       (test files, no running server)

  Agent can: write YAML, run tests
  Agent cannot: query, test live, debug


AFTER:

  GrammarDefinition          (contract: id, types, validConnections, validate, process)
       ↓ implements
  AppGrammar / CliGrammar / PiServiceGrammar
       ↓ registered in
  GraphEngine                (dumb + describe, recall, predict)
       ↓ booted by
  Runtime                    (stores ParsedGrammar, exposes execute + inspect)
       ↓ used by
  Apps + Gateway             (any tool queries via HTTP)

  Agent can: discover, test live, validate before building, debug, inspect
```

The engine stays dumb. The runtime stays framework-free. The gateway is the only thing that knows about HTTP. The grammar doesn't change at all.

---

## WHAT DOES NOT CHANGE

- **Existing engine behavior** — `load()`, `inject()`, `onEvent()` work identically.
- **Grammar contract (existing methods)** — `validateEdge`, `validateGraph`, `processNode`, `processError` are untouched. `validConnections` is promoted — acknowledging what every grammar already has.
- **Existing grammars** — zero code changes. TypeScript interface gains a field that already exists on every implementation.
- **Existing apps** — messenger, any future app. Zero changes.
- **Runtime boot sequence** — unchanged. `preBoot → registerGrammar → load → boot` stays the same. The runtime just stores one extra variable.
- **The 272 existing tests** — all stay green.

---

## GROWTH TRAJECTORY

**Now:** Six methods + HTTP gateway. Agents can discover, execute, inspect, validate, debug.

**Next:** Streaming support in the gateway — SSE for watching flow execution in real time. The runtime already has grammar events for streaming (PiChatEvent). The gateway just needs to pipe them over SSE.

**Later:** WebSocket support — bidirectional communication for interactive debugging. Agent injects, watches events stream back, injects again.

**Eventually:** Agent-native development. An AI agent reads `describe()` to learn the rules, drafts a blueprint, `check()`s it, writes handlers, starts the gateway, executes test payloads, reads the event log, inspects the data stores, fixes, repeats. The entire build→test→debug loop without reading source code. The framework is the documentation.

---

## WHY THESE LAYERS

**Why the engine:** The engine is the convergence point. Every grammar passes through it. Every app runs on it. Three read methods added once, inherited by everything.

**Why the runtime:** The runtime is the composition point. It already holds the engine, the grammar, the data layer, the parsed YAML. Two methods compose these into agent-friendly answers. No new parsing. No new data structures. Just wiring.

**Why the gateway:** HTTP is the universal interface. The agent runs in one process. The app runs in another. HTTP bridges them. Any tool, any language, any process can query. The gateway is thin — it calls runtime methods and returns JSON. Zero business logic.

The studio doesn't become a director. It just keeps better records. The runtime doesn't become smart. It just shares what it already knows. The gateway doesn't become the app. It just opens a door.
