# Phase 9 — Agent Package

## Before you start

1. READ the v4-B agent spec:
   `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/04-AGENT.md`

2. Verify Phase 8 is complete: runtime boots, HTTP serves, all tests pass.
   ```bash
   cd /Users/YBRJ/Desktop/RZ/Vict/runtime && npm test
   cd /Users/YBRJ/Desktop/RZ/Vict/engine && npm test
   cd /Users/YBRJ/Desktop/RZ/Vict/app-flow && npm test
   ```

## What to build

### Create @vict/agent package

At `/Users/YBRJ/Desktop/RZ/Vict/agent/`

```
agent/
  package.json
  tsconfig.json
  vitest.config.ts
  src/
    briefing.ts      ← merges grammar.yaml + live state into one response
    trace.ts          ← follows graph from a piece, includes contracts
    protocols.ts      ← interaction patterns for agents
    types.ts          ← agent types
    index.ts          ← public API
  tests/
    briefing.test.ts
    trace.test.ts
    protocols.test.ts
```

### package.json

```json
{
  "name": "@vict/agent",
  "version": "0.1.0",
  "type": "module",
  "main": "src/index.ts",
  "dependencies": {
    "@vict/engine": "file:../engine",
    "@vict/grammar": "file:../grammar"
  },
  "devDependencies": {
    "typescript": "^5.7.0",
    "vitest": "^3.0.0"
  }
}
```

Depends ONLY on `@vict/engine` and `@vict/grammar`. Never on runtime or language modules.

### briefing.ts

The main entry. Takes parsed grammars + optional live engine state. Returns one merged response.

```ts
export function brief(
  grammars: ParsedGrammar[],
  liveState?: LiveState
): Briefing
```

The Briefing contains:
- `types`: merged type definitions from all grammars
- `contracts`: merged contract definitions from all grammars
- `behaviors`: merged behavior definitions from all grammars
- `connections`: merged adjacency rules from all grammars + cross-connections
- `guide`: merged guide sections from all grammars
- `pieces`: from live state (if running)
- `stores`: from live state (if running)
- `events`: from live event log (if running)

No derivation engine. No metadata. No registers. Read grammar.yaml data and live state. Merge. Return.

The `LiveState` is read from the running engine:
```ts
interface LiveState {
  pieces: any[];          // from engine.describe() or app.inspect()
  stores: Record<string, any[]>;
  events: LoggedEvent[];
}
```

### trace.ts

Follow the graph from any piece:

```ts
export function trace(engine: GraphEngine, pieceId: string): TraceResult
```

Returns:
```ts
interface TraceResult {
  piece: { id: string; type: string; properties: Record<string, any> };
  receivesFrom: Array<{
    edge: string;
    source: string;
    scope: string | null;
    condition: string | null;
    error: boolean;
  }>;
  flowsTo: Array<{
    edge: string;
    target: string;
    scope: string | null;
    condition: string | null;
    error: boolean;
  }>;
  contains: string[];       // child node IDs
  containedBy: string | null; // parent node ID
  storeState: any[] | null;  // if piece is a store
}
```

Read from the engine's node/edge query methods. No processing. No mutation. Pure graph traversal.

### protocols.ts

Interaction patterns for agents:

```ts
export const protocols = {
  build: [
    "1. GET /grammar — learn types, contracts, behaviors, guide",
    "2. POST /edit — build the graph incrementally (add pieces + wires)",
    "3. POST /test/{id} — test each piece as you add it",
    "4. POST /execute — run the full flow when ready",
  ],
  debug: [
    "1. GET /trace/{broken-piece} — see what feeds into it and where it sends",
    "2. GET /state — check store contents and event log",
    "3. POST /test/{broken-piece} — test it in isolation with known input",
    "4. Fix handler or behavior. POST /test again. Verify.",
    "5. POST /execute — run the full flow to confirm fix",
  ],
  iterate: [
    "1. GET /graph — see the current live graph",
    "2. POST /edit — add/remove pieces and wires",
    "3. POST /test/{changed-piece} — verify the change",
    "4. POST /execute — run the full flow",
    "5. Repeat. No reload. State preserved.",
  ],
  onboard: [
    "1. GET /grammar — learn the types, contracts, behaviors, and guide",
    "2. Read PRINCIPLES.md — understand the rules",
    "3. Start building using the 'build' protocol above",
  ],
};
```

These are reference strings. An agent reads them to know the workflow. They're not executed.

### index.ts

Public API:

```ts
export { brief } from './briefing.js';
export { trace } from './trace.js';
export { protocols } from './protocols.js';
export type { Briefing, TraceResult, LiveState } from './types.js';
```

## Write tests FIRST

Briefing tests:
- brief() with one grammar → returns that grammar's types, contracts, behaviors, guide
- brief() with two grammars → returns merged types, contracts, behaviors, guide
- brief() with live state → includes pieces, stores, events
- brief() without live state → pieces/stores/events are empty

Trace tests:
- trace() on a connected piece → receivesFrom and flowsTo populated
- trace() on an isolated piece → receivesFrom and flowsTo are empty
- trace() on a piece with error wires → flowsTo includes error wires with error: true
- trace() on a store → storeState populated
- trace() on a missing piece → returns error

Protocols tests:
- All four protocols exist (build, debug, iterate, onboard)
- Each protocol has at least 3 steps
- Steps reference valid endpoints

## How to verify

```bash
cd /Users/YBRJ/Desktop/RZ/Vict/agent && npm test
```

Agent does NOT import from runtime or language modules. Only engine and grammar.

Write results in `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/phase9-results.md`

---

## After Phase 9: Integration Test

Boot a real app end-to-end:

```bash
cd /Users/YBRJ/Desktop/RZ/Vict
npx tsx runtime/src/cli.ts ./ara-studio --port 4321
```

Then verify every HTTP endpoint:
- `GET /grammar` → merged grammar response
- `GET /state` → pieces, stores, events
- `GET /graph` → round-trippable YAML
- `POST /execute` → inject and run
- `POST /test/:id` → test in isolation
- `POST /check` → validate proposed change
- `GET /trace/:id` → follow graph
- `POST /edit` → add a piece, verify it appears in /state

Record all results in the phase9-results.md file.
