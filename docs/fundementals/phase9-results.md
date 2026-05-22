# Phase 9 Results — Agent Package

**Date:** 2026-05-22
**Status:** ✅ Complete

---

## What Was Built

### New package: @vict/agent

Depends only on `@vict/engine` and `@vict/grammar`. Never on runtime or language modules.

```
agent/
  package.json
  tsconfig.json
  vitest.config.ts
  src/
    types.ts          ← Briefing, TraceResult, LiveState, ConnectionRule, TraceWire
    briefing.ts       ← brief(grammars, liveState?, crossConnections?) → Briefing
    trace.ts          ← trace(engine, pieceId) → TraceResult
    protocols.ts      ← build, debug, iterate, onboard patterns
    index.ts          ← public API
  tests/
    briefing.test.ts  ← 7 tests
    trace.test.ts     ← 6 tests
    protocols.test.ts ← 6 tests
```

### Grammar package extended

Added `BehaviorDefinition`, `GuideDefinition`, `GuideProcedure` to `@vict/grammar` types. Extended `ParsedGrammar` with optional `contracts`, `behaviors`, `guide` fields. Updated grammar parser to read these from grammar.yaml.

---

## API

### brief()

```ts
function brief(
  grammars: ParsedGrammar[],
  liveState?: LiveState,
  crossConnections?: CrossConnection[],
): Briefing
```

Merges multiple grammars into one response:
- **types**: key-value map (type name → definition)
- **contracts**: key-value map (contract name → definition)
- **behaviors**: key-value map (behavior name → definition)
- **connections**: flat array with optional `crossGrammar` flag
- **guide**: merged procedures and rules
- **pieces/stores/events**: from live state (empty arrays if not running)

No derivation engine. No metadata. Read and merge. Return.

### trace()

```ts
function trace(engine: GraphEngine, pieceId: string): TraceResult
```

Pure graph traversal:
- `piece`: node snapshot (id, type, properties)
- `receivesFrom`: incoming wires with scope, condition, error flag
- `flowsTo`: outgoing wires with target, scope, condition, error flag
- `contains`: child node IDs
- `containedBy`: parent node ID
- `storeState`: null (data lives in grammar's data layer, not engine)

### protocols

Four interaction patterns:
- **build**: learn → edit → test → execute
- **debug**: trace → state → test → fix → execute
- **iterate**: graph → edit → test → execute → repeat
- **onboard**: grammar → principles → build

---

## Integration Test

Booted ara-studio via `npx tsx runtime/src/cli.ts ./ara-studio --port 4321`.

All 10 HTTP endpoints verified:

| Method | Path | Result |
|---|---|---|
| GET | /grammar | ✅ Returns merged grammar (8 types, connection rules) |
| GET | /state | ✅ Returns pieces, stores, events |
| GET | /graph | ✅ Returns live graph YAML with all nodes and edges |
| POST | /execute | ✅ Injects payload, returns events and timing |
| POST | /test/:id | ✅ Tests piece in isolation, returns output + targets |
| POST | /check | ✅ Validates proposed blueprint, returns node/edge counts |
| GET | /trace/:id | ✅ Follows graph from piece, returns nodes + edges |
| POST | /edit | ✅ Adds test-sink, verified in /graph and /trace |
| GET | /event-log | ✅ Returns 4 events from execute test |
| DELETE | /event-log | ✅ Returns { ok: true } |

**Live editing verified:** Added `test-sink` via POST /edit, confirmed it appeared in GET /graph and GET /trace/test-sink, then removed it via POST /edit.

---

## Test Counts

### Before Phase 9

| Package | Tests |
|---|---|
| total | 617 |

### After Phase 9

| Package | Tests | Change |
|---|---|---|
| grammar | 66 | 0 (extended types, backward compat) |
| agent | 19 | +19 (new package) |
| **total** | **636** | **+19** |

All 636 tests pass. Zero existing tests broken.

New test files:
- `agent/tests/briefing.test.ts` — 7 tests (merge types, contracts, behaviors, guide, live state, cross-connections, minimal grammar)
- `agent/tests/trace.test.ts` — 6 tests (connected, isolated, error wires, store, missing, conditions)
- `agent/tests/protocols.test.ts` — 6 tests (existence, step counts, endpoint references, build/debug/iterate specifics)

---

## Modified Files

| File | What changed |
|---|---|
| `grammar/src/types.ts` | Added BehaviorDefinition, GuideDefinition, GuideProcedure; extended ParsedGrammar |
| `grammar/src/parsing/grammar-parser.ts` | Parse contracts, behaviors, guide from grammar.yaml |
| `grammar/src/index.ts` | Export new types |

## New Files

| File | Purpose |
|---|---|
| `agent/package.json` | Package config (depends on engine + grammar only) |
| `agent/tsconfig.json` | TypeScript config |
| `agent/vitest.config.ts` | Vitest config |
| `agent/src/types.ts` | Briefing, TraceResult, LiveState types |
| `agent/src/briefing.ts` | brief() — merge grammars + live state |
| `agent/src/trace.ts` | trace() — graph traversal |
| `agent/src/protocols.ts` | build, debug, iterate, onboard patterns |
| `agent/src/index.ts` | Public API |
| `agent/tests/briefing.test.ts` | 7 briefing tests |
| `agent/tests/trace.test.ts` | 6 trace tests |
| `agent/tests/protocols.test.ts` | 6 protocols tests |

---

## Key Design Decisions

1. **Agent depends only on engine + grammar.** Never on runtime or language modules. The agent package can brief on any Vict app without knowing which language modules are involved.

2. **brief() takes ParsedGrammar[], not grammar.yaml strings.** The caller parses grammar.yaml files and passes parsed results. Agent doesn't own parsing.

3. **brief() produces key-value maps for types/contracts/behaviors.** Not arrays. Agent looks up by name: `briefing.types['source']`. Natural for LLM consumption.

4. **trace() reads from engine query methods.** Pure traversal. No processing. No mutation. The store state is null because the engine doesn't own data — the grammar's data layer does. The HTTP endpoint can populate this from the Servable's inspect().

5. **Protocols are reference strings.** Not executed. Not code. An agent reads them to learn the workflow. The steps reference real HTTP endpoints.

6. **Grammar parser reads contracts/behaviors/guide but doesn't require them.** Optional fields on ParsedGrammar. Grammars without these sections still parse fine. Backward compatible.

7. **Cross-connections are marked.** When merging connections from multiple grammars, cross-grammar connections get `crossGrammar: true` flag. This helps agents understand which connections span language boundaries.

---

## What's NOT Done (Future Phases)

- **behaviors section in grammar.yaml** — app-flow's grammar.yaml has contracts but not behaviors or guide. These sections need to be added to the YAML.
- **guide section in grammar.yaml** — Same. The grammar parser reads it, but app-flow hasn't written it yet.
- **Store state in trace** — The trace returns `storeState: null` because the engine doesn't own data. Future: the HTTP /trace/:id endpoint can populate this from the app's data layer.
- **Contract validation in briefing** — brief() doesn't validate that referenced contracts exist. It just merges.
- **Gateway /agent endpoint** — Not yet. The agent package is a library. A future gateway route could call `brief()` and `trace()` to serve agent-specific endpoints.
