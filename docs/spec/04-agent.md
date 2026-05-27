# @vict/agent — Briefing + Operator + CLI

## Why This Exists

An AI agent arrives to work on a Vict app. It needs to know:
- What types exist and what they do
- What pieces are in the graph and how they connect
- What contracts flow through each wire
- Where handlers live and what they return
- How to add a piece, debug a flow, or handle an error

**Without briefing:** the agent reads files. Many files. Scattered across packages. 12+ reads. ~30K tokens. Still guessing.

**With briefing:** one query. Complete picture. Always fresh.

```
brief()           → types, contracts, behaviors, connections, guide, pieces, stores, events
trace(id)         → full path from any piece, with contracts
protocols         → how to debug, build, review

Before:  12 reads, 30K tokens, guessing, probably stale
After:   1-3 reads, ~4K tokens, certain, always fresh
```

The agent never reads source code. It uses the Operator (a typed HTTP client) or the CLI (`vict` commands) to interact with a running app.

---

## What Changed From Fundamentals v1

The previous version of @vict/agent was a derivation engine:
- 6 components (knowledge, principles, communication, templates, registers, tracing)
- 2 modes (live, static)
- 6 registers (build, debug, orient, onboard, review, full)
- meta.ts files in every package
- 80/20 derivation split (80% from live data, 20% hand-written)

This version is dramatically simpler. grammar.yaml absorbed the 20%:

| What was in meta.ts | Where it lives now |
|---|---|
| typeDescriptions | grammar.yaml `types.*.description` |
| procedures | grammar.yaml `guide.procedures` |
| rules | grammar.yaml `guide.rules` |
| layer/role | grammar.yaml `id` + package.json |

The agent no longer derives anything. It reads grammar.yaml and live state. Merges them. Serves them.

---

## The Package

```
agent/
  src/
    briefing.ts        ← merges grammar.yaml + live state into one response
    trace.ts            ← follows graph from a piece, includes contracts
    protocols.ts        ← interaction patterns: build, debug, iterate, onboard, playbook, heal
    operator.ts         ← typed HTTP client for every Vict endpoint + playbook methods
    healer.ts           ← diagnose broken pieces + apply safe fixes
    cli.ts              ← CLI shell over the operator (21 commands)
    types.ts            ← Briefing, TraceResult, Operator, Playbook, Healer types
    index.ts
```

### Dependencies

```json
{
  "dependencies": {
    "@vict/engine": "file:../engine",
    "@vict/grammar": "file:../grammar"
  }
}
```

Never depends on runtime or language modules directly. Reads grammar.yaml from any language module's directory. Queries live state through the running engine (briefing, trace) or through HTTP (operator, CLI).

---

## How It Works

### Briefing: the main entry

```ts
// briefing.ts

export function brief(
  grammars: ParsedGrammar[],     // from each language module's grammar.yaml
  liveState?: LiveState,         // from the running engine (optional)
  crossConnections?: CrossConnection[],
): Briefing {
  return {
    // MERGED from all language grammars
    types: mergeTypes(grammars),
    contracts: mergeContracts(grammars),
    behaviors: mergeBehaviors(grammars),
    connections: mergeConnections(grammars, crossConnections),
    guide: mergeGuide(grammars),

    // FROM live state (if running)
    pieces: liveState?.pieces ?? [],
    stores: liveState?.stores ?? {},
    events: liveState?.events ?? [],
  };
}
```

No derivation engine. No metadata merging. No register assembly. Read grammar.yaml, read live state, merge, return.

Briefing is used two ways:
1. **At boot time** — runtime calls `brief()` directly to produce `GET /grammar` response
2. **Over HTTP** — the Operator's `brief()` method calls `GET /grammar` + `GET /state` in parallel and merges them

### Trace: graph following

```ts
// trace.ts

export function trace(
  engine: GraphEngine,
  pieceId: string
): TraceResult {
  const node = engine.getNode(pieceId);
  if (!node) return { error: `Piece not found: ${pieceId}` };

  return {
    piece: node,
    receivesFrom: engine.getIncoming(pieceId).map(e => ({
      edge: e.id, source: e.from, scope: e.scope,
      condition: e.properties?.on ?? null, error: e.properties?.error ?? false
    })),
    flowsTo: engine.getOutgoing(pieceId).map(e => ({
      edge: e.id, target: e.to, scope: e.scope,
      condition: e.properties?.on ?? null, error: e.properties?.error ?? false
    })),
    contains: engine.getChildren(pieceId),
    containedBy: engine.getParent(pieceId),
    storeState: null,
  };
}
```

Follow the graph from any piece. See where signal comes from, where it goes, what conditions apply, whether wires are error paths. Include store state if the piece is a store.

### Protocols: interaction patterns

```ts
// protocols.ts

export const protocols = {
  build: [
    '1. operator.brief() — learn the app',
    '2. operator.addPiece() — add pieces one by one, or operator.edit() for a batch',
    '3. operator.addWire() — connect pieces',
    '4. operator.test(id, payload) — test each piece as you add it',
    '5. operator.execute(sourceId, payload) — run the full flow',
  ],
  debug: [
    '1. operator.trace(brokenId) — see what feeds in and where it goes',
    '2. operator.readState() — check stores and event log',
    '3. operator.test(brokenId, knownPayload) — reproduce in isolation',
    '4. Fix with operator.addPiece/operator.edit, then operator.test again',
    '5. operator.execute(sourceId, payload) — confirm the fix',
  ],
  iterate: [
    '1. operator.readGraph() — see the current live graph',
    '2. operator.addPiece/addWire/edit — make changes',
    '3. operator.test(changedId, payload) — verify the change',
    '4. operator.execute(sourceId, payload) — run the full flow',
    '5. State preserved between calls. No reload.',
  ],
  onboard: [
    '1. operator.brief() — learn everything in one call',
    '2. Read PRINCIPLES.md — understand the rules',
    '3. Start building — use the build protocol above',
  ],
  playbook: [
    '1. vict brief — learn the app',
    '2. vict playbooks — browse the catalog',
    '3. Pick closest pattern — vict playbook <name> for full reasoning',
    '4. Fill choices and ${variables} based on the task',
    '5. Apply variant if the task matches a variant\'s when',
    '6. vict build-plan --plan <json> — build the graph in one batch',
    '7. vict test <id> --payload <json> — verify each piece',
    '8. vict execute <id> --payload <json> — run the full flow',
  ],
  heal: [
    '1. vict diagnose <broken-piece-id> — investigate and find root cause',
    '2. Review the diagnosis — is the fix safe? Does it make sense?',
    '3. vict heal --diagnosis \'<json>\' — apply the fix and verify',
    '4. If verified: done. If not: read diagnosis.fix.risk, decide manually.',
  ],
} as const;
```

Protocols reference Operator methods, not raw HTTP endpoints. The agent uses operator method names as its action vocabulary.

---

## The Operator

### What it is

A typed HTTP client that wraps every Vict endpoint. One class, one method per endpoint. Errors as values, never thrown.

The agent never formats a request body. The agent never parses a raw JSON response. The operator handles all of it.

### Constructor

```ts
const op = new Operator('http://localhost:4321');
```

Strips trailing slash. All methods are async. All methods return typed results.

### Error handling

All methods return `{ _operatorError: true, status, message }` on HTTP errors instead of throwing. The agent checks `result._operatorError` to detect failures.

```ts
const result = await op.trace('nonexistent');
// result = { _operatorError: true, status: 500, message: "..." }
```

### Key architectural decisions

**Edge ID resolution:** `removeWire(from, to)` calls `trace(from)` to find the real edge ID (`__edge_N__` format). The engine generates monotonic edge IDs that don't match the `from->to` pattern. The operator handles this transparently.

**Behavior flattening:** `addPiece` flattens `{ type: "route", fields: { field: "x" } }` into `properties.behavior = "route"` + `properties.field = "x"` before sending to the engine. The function processor reconstructs the config.

**Briefing is a merged call:** `brief()` fires `GET /grammar` and `GET /state` in parallel and merges the results.

### Method overview

| Method | Endpoint | Returns |
|---|---|---|
| `brief()` | `GET /grammar` + `GET /state` | `Briefing` |
| `readState()` | `GET /state` | `OperatorAppState` |
| `readGraph()` | `GET /graph` | `string` (YAML) |
| `trace(id)` | `GET /trace/:id` | `OperatorTraceResult` |
| `addPiece(piece)` | `POST /edit` | `OperatorEditResult` |
| `addWire(wire)` | `POST /edit` | `OperatorEditResult` |
| `removePiece(id)` | `POST /edit` | `OperatorEditResult` |
| `removeWire(from, to)` | `POST /edit` | `OperatorEditResult` |
| `edit(batch)` | `POST /edit` | `OperatorEditResult` |
| `test(id, payload)` | `POST /test/:id` | `OperatorTestResult` |
| `execute(nodeId, payload)` | `POST /execute` | `OperatorExecutionResult` |
| `check(yaml)` | `POST /check` | `OperatorCheckResult` |
| `resumeGate(id, payload, condition?)` | `POST /resume/:id` | `OperatorResumeResult` |
| `readEventLog()` | `GET /event-log` | `any[]` |
| `playbooks()` | `GET /playbooks` | `PlaybookCatalog` | Pattern catalog, discoverable by tags |
| `playbook(name)` | `GET /playbooks/:name` | `PlaybookEntry` | Full entry with graph, choices, variants |
| `playbookWithVariant(name, variant)` | `GET /playbooks/:name` + merge | `PlaybookEntry & { variantApplied }` | Entry with variant applied |
| `buildPlan(plan)` | `POST /edit` | `BuildPlanResult` | Build graph from plan |
| `clearEventLog()` | `DELETE /event-log` | `void` |

### Convenience methods vs raw edit

**Convenience methods** (`addPiece`, `addWire`, `removePiece`, `removeWire`) — build the edit batch internally. The agent passes simple objects.

**Raw edit** (`edit(batch)`) — for complex multi-step operations (add 3 pieces + 2 wires in one atomic batch).

```ts
// Convenience — simple operation
await op.addPiece({ id: 'src', type: 'source', does: 'Entry' });

// Raw — batch operation
await op.edit({
  addPieces: [
    { id: 'src', type: 'source', does: 'Entry' },
    { id: 'fn', type: 'function', does: 'Process', handler: 'my-handler' },
  ],
  addWires: [
    { from: 'src', to: 'fn', carries: 'data' },
  ],
});
```

Full method details, parameter types, and return shapes are documented in `07-operator.md`.

---

## The CLI

### What it is

Named `vict` — the product and the command are the same. A thin shell over the Operator. No logic, no validation, no transformation. Argument parsing → operator call → print JSON.

Zero external dependencies.

```bash
npx tsx agent/src/cli.ts <command> [options]
```

### Global options

| Flag | Default | Purpose |
|---|---|---|
| `--port <number>` | 4321 | Server port |
| `--host <string>` | localhost | Server host |
| `--format <json\|compact>` | json | Output format |
| `--help` | — | Show help text |

### Commands

| Command | Maps to | Positional args | Key flags |
|---|---|---|---|
| `brief` | `op.brief()` | none | `--format compact` for summary |
| `state` | `op.readState()` | none | `--format compact` for summary |
| `pieces` | `op.readState()` (pieces only) | none | — |
| `stores` | `op.readState()` (stores only) | none | — |
| `graph` | `op.readGraph()` | none | outputs raw YAML |
| `trace <id>` | `op.trace(id)` | id | — |
| `add-piece <id> <type>` | `op.addPiece(...)` | id, type | `--does`, `--handler`, `--behavior`, `--input`, `--output`, `--kind`, `--field`, `--over`, `--as` |
| `add-wire <from> <to>` | `op.addWire(...)` | from, to | `--carries`, `--flow`, `--error`, `--condition` |
| `remove-piece <id>` | `op.removePiece(id)` | id | `--cascade` |
| `remove-wire <from> <to>` | `op.removeWire(from, to)` | from, to | — |
| `test <id>` | `op.test(id, payload)` | id | `--payload <json>` or stdin |
| `execute <id>` | `op.execute(id, payload)` | id | `--payload <json>` or stdin |
| `check` | `op.check(yaml)` | none | `--yaml <string>` or stdin |
| `resume-gate <id>` | `op.resumeGate(...)` | id | `--payload <json>`, `--condition` |
| `playbooks` | `op.playbooks()` | none | `--format compact` for table view |
| `playbook <name>` | `op.playbook(name)` | name | `--variant <name>` for merged variant |
| `build-plan` | `op.buildPlan(plan)` | none | `--plan <json>` or stdin |
| `event-log` | `op.readEventLog()` | none | — |
| `clear-log` | `op.clearEventLog()` | none | — |
| `diagnose <id>` | `healer.diagnose(id)` | id | — |
| `heal` | `healer.heal(diagnosis)` | none | `--diagnosis <json>` or stdin |

### Key CLI behaviors

**`--cascade` on remove-piece:** Traces the piece, finds all connected wires, removes them, then removes the piece. Returns `{ ...result, cascade: { wiresRemoved: N } }`.

**Write behavior warning:** When adding a wire to a store piece, the CLI warns if a `write` behavior on the source already stores data — prevents duplicate writes.

**Trace error for non-existent pieces:** Returns `{ error: "Piece not found: <id>" }` instead of crashing.

**Payload from stdin:** `echo '{"q":"test"}' | vict execute search-input` — 100ms timeout on stdin read, non-blocking for TTY.

Full command details, flags, and examples are documented in `08-cli.md`.

---

## What the Agent Actually Sees

### brief() response

```json
{
  "types": {
    "source": {
      "description": "Entry point. Signal arrives from outside the graph.",
      "connectsTo": ["function", "store", "sink", "fan", "gate"],
      "properties": { "trigger": { "type": "string", "values": ["form-submit", "webhook", "schedule", "manual"] } }
    },
    "function": {
      "description": "Runs a handler or a built-in behavior. Output validated against contract.",
      "connectsTo": ["function", "sink", "store", "external", "fan", "gate", "join"],
      "properties": {
        "handler": { "type": "string" },
        "behavior": { "type": "object" }
      }
    }
  },
  "contracts": {
    "search-query": {
      "fields": [
        { "name": "text", "type": "string", "required": true }
      ]
    }
  },
  "behaviors": {
    "map": { "description": "Transform fields from input to output" },
    "call": { "description": "HTTP request to an external service" },
    "write": { "description": "Write to a store" },
    "route": { "description": "Branch on a field value" },
    "pick": { "description": "Select specific fields" },
    "default": { "description": "Fill in missing fields with defaults" },
    "template": { "description": "Produce a string from a template" }
  },
  "connections": [
    { "from": "source", "to": "function" },
    { "from": "source", "to": "store" }
  ],
  "guide": {
    "procedures": {
      "add-handler": {
        "steps": ["Create src/handlers/[name].ts", "Export default async function(input, ctx)"],
        "pitfalls": ["Filename must match properties.handler value"]
      }
    },
    "rules": [
      "One verb per behavior. Multiple steps = write a handler.",
      "Error paths are optional. No error wire = flow stops."
    ]
  },
  "pieces": [
    { "id": "search-input", "type": "source", "does": "Search box", "output": "search-query" }
  ],
  "stores": {
    "search-results": []
  },
  "events": [
    { "t": 120, "event": { "type": "node-processed", "nodeId": "search-input" } }
  ]
}
```

### trace(id) response

```json
{
  "pieceId": "run-search",
  "nodes": [
    { "id": "search-input", "type": "source", "properties": { "does": "Search box" } },
    { "id": "run-search", "type": "function", "properties": { "does": "Execute search", "handler": "searchCode" } }
  ],
  "edges": [
    { "id": "__edge_0__", "from": "search-input", "to": "run-search", "carries": "search-query" },
    { "id": "__edge_1__", "from": "run-search", "to": "display-results", "carries": "search-results" },
    { "id": "__edge_2__", "from": "run-search", "to": "alert-support", "carries": "error-signal", "error": true }
  ]
}
```

---

## Summary

```
Agent briefing is two reads:

  1. GET /grammar  → types, contracts, behaviors, guide (from grammar.yaml)
  2. GET /state    → pieces, stores, events (from live engine)

  Optional:
  3. GET /trace/:id → follow graph from any piece

  No derivation. No metadata. No registers.
  grammar.yaml IS the knowledge. The engine IS the state.

The Operator wraps all HTTP calls into typed methods.
The CLI wraps the Operator into shell commands.
Both are zero-dependency, zero-logic shells.
```
