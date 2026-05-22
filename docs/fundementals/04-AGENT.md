# @vict/agent — Briefing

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
GET /grammar    → types, connections, contracts, behaviors, guide (from grammar.yaml)
GET /state      → pieces, stores, events (from live engine)
GET /trace/:id  → full path from any piece, with contracts

Before:  12 reads, 30K tokens, guessing, probably stale
After:   1-3 reads, ~4K tokens, certain, always fresh
```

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
    protocols.ts        ← interaction patterns: how to debug, build, review
    types.ts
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

Never depends on runtime or language modules directly. Reads grammar.yaml from any language module's directory. Queries live state through the engine.

---

## How It Works

### Briefing: the main entry

```ts
// briefing.ts

export function brief(
  grammars: ParsedGrammar[],     // from each language module's grammar.yaml
  liveState?: LiveState          // from the running engine (optional)
): Briefing {
  return {
    // MERGED from all language grammars
    types: mergeTypes(grammars),
    contracts: mergeContracts(grammars),
    behaviors: mergeBehaviors(grammars),
    connections: mergeConnections(grammars),
    guide: mergeGuide(grammars),

    // FROM live state (if running)
    pieces: liveState?.pieces ?? [],
    stores: liveState?.stores ?? {},
    events: liveState?.events ?? [],
  };
}
```

No derivation engine. No metadata merging. No register assembly. Read grammar.yaml, read live state, merge, return.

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
      edge: e.id, source: e.from, scope: e.scope, condition: e.properties?.on ?? null, error: e.properties?.error ?? false
    })),
    flowsTo: engine.getOutgoing(pieceId).map(e => ({
      edge: e.id, target: e.to, scope: e.scope, condition: e.properties?.on ?? null, error: e.properties?.error ?? false
    })),
    contains: engine.getChildren(pieceId),
    containedBy: engine.getParent(pieceId),
    storeState: node.type === 'store' ? engine.readStore(node.id) : null,
  };
}
```

Follow the graph from any piece. See where signal comes from, where it goes, what conditions apply, whether wires are error paths. Include store state if the piece is a store.

### Protocols: interaction patterns

```ts
// protocols.ts

export const protocols = {
  "build": [
    "1. GET /grammar — learn types, contracts, behaviors, guide",
    "2. POST /edit — build the graph incrementally (add pieces + wires)",
    "3. POST /test/{id} — test each piece as you add it",
    "4. POST /execute — run the full flow when ready",
  ],
  "debug": [
    "1. GET /trace/{broken-piece} — see what feeds into it and where it sends",
    "2. GET /state — check store contents and event log",
    "3. POST /test/{broken-piece} — test it in isolation with known input",
    "4. Fix handler or behavior. POST /test again. Verify.",
    "5. POST /execute — run the full flow to confirm fix",
  ],
  "iterate": [
    "1. GET /graph — see the current live graph",
    "2. POST /edit — add/remove pieces and wires",
    "3. POST /test/{changed-piece} — verify the change",
    "4. POST /execute — run the full flow",
    "5. Repeat. No reload. State preserved.",
  ],
  "onboard": [
    "1. Read the grammar.yaml for the language you're working with",
    "2. Read PRINCIPLES.md — understand the rules",
    "3. Start building using the 'build' protocol above",
  ],
};
```

---

## What the Agent Actually Sees

### GET /grammar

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
    },
    "error-signal": {
      "fields": [
        { "name": "pieceId", "type": "string", "required": true },
        { "name": "error", "type": "string", "required": true },
        { "name": "payload", "type": "object", "required": true },
        { "name": "timestamp", "type": "string", "required": true }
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
  "guide": {
    "procedures": {
      "add-handler": {
        "steps": ["Create src/handlers/[name].ts", "Export default async function(input, ctx)", "Return value must match piece's output contract"],
        "pitfalls": ["Filename must match properties.handler value", "Output validated against declared contract at runtime"]
      }
    },
    "rules": [
      "One verb per behavior. Multiple steps = write a handler.",
      "Error paths are optional. No error wire = flow stops."
    ]
  }
}
```

### GET /state

```json
{
  "pieces": [
    { "id": "search-input", "type": "source", "does": "Search box", "output": "search-query" },
    { "id": "run-search", "type": "function", "does": "Execute search", "input": "search-query", "output": "search-result" }
  ],
  "stores": {
    "search-results": { "count": 3, "items": [...] }
  },
  "events": [
    { "t": 120, "event": { "type": "node-processed", "nodeId": "search-input" } },
    { "t": 145, "event": { "type": "node-processed", "nodeId": "run-search" } }
  ]
}
```

### GET /trace/run-search

```json
{
  "piece": { "id": "run-search", "type": "function" },
  "receivesFrom": [
    { "edge": "e1", "source": "search-input", "scope": "search-flow", "condition": null, "error": false }
  ],
  "flowsTo": [
    { "edge": "e2", "target": "display-results", "scope": "search-flow", "condition": null, "error": false },
    { "edge": "e3", "target": "alert-support", "scope": "search-flow", "condition": null, "error": true }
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
```
