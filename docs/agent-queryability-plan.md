# Agent Queryability — Plan
## Build order for six methods across three packages

---

## CONTEXT

- Engine: 73 tests passing
- App-flow: 105 tests passing
- CLI: 26 tests passing
- Runtime: 32 tests passing
- Messenger: 8 tests passing
- Pi-service: 28 tests passing
- **Total: 272 tests — must stay green at every step**

Reference: `docs/agent-queryability-spec.md`

---

## STRATEGY

Build from the inside out. Engine first (other packages depend on it). Runtime second (depends on engine). Gateway last (depends on runtime). Each step is independently verifiable.

---

## BUILD ORDER

### Step 1: Engine types + contract change

**What:** Add `GrammarSchema`, `LoggedEvent` to `engine/src/types.ts`. Add `validConnections` to `GrammarDefinition`.

**Files:**
- `engine/src/types.ts` — add types, add `validConnections` to interface
- `engine/src/index.ts` — export new types

**Test:**
```
it('GrammarDefinition includes validConnections')
it('GrammarSchema type compiles')
it('LoggedEvent type compiles')
```

**Checkpoint:** 272 tests green. New types exported. Existing grammars satisfy updated contract (they already have `validConnections`).

---

### Step 2: Engine describe()

**What:** Add `describe()` to `engine.ts`. Reads `grammar.id`, `grammar.types`, `grammar.validConnections` from the grammar slot.

**Files:**
- `engine/src/engine.ts` — add `describe()` facade

**Tests:**
```
it('returns { id, types, validConnections } from registered grammar')
it('returns { id: "none", types: [], validConnections: [] } when no grammar registered')
```

**Checkpoint:** 272 tests green. `engine.describe()` works.

---

### Step 3: Engine event log (recall)

**What:** Add ring buffer to `Runtime`. Modify `emit()` to record before broadcast. Add `getEventLog()` and `clearEventLog()`.

**Files:**
- `engine/src/runtime.ts` — add `eventLog`, `bootTime`, `getEventLog()`, `clearEventLog()`, modify `emit()`
- `engine/src/engine.ts` — add `getEventLog()`, `clearEventLog()` facades

**Tests:**
```
it('returns empty log after construction')
it('records node-processed events after inject')
it('records node-error events')
it('records flow-done events')
it('records events in chronological order with timestamps')
it('caps at 500 events, discarding oldest')
it('returns a copy, not a reference')
it('clearEventLog clears the log')
it('clearEventLog does not affect onEvent listeners')
```

**Checkpoint:** 272 tests green. `engine.getEventLog()` and `engine.clearEventLog()` work. `onEvent()` broadcast unaffected.

---

### Step 4: Engine check() (predict)

**What:** Add `check()` to `Loader`. Creates temp graph systems, validates, discards. Reuses `fail()` and `failFromValidation()`.

**Files:**
- `engine/src/loader.ts` — add `check()` method
- `engine/src/engine.ts` — add `check()` facade

**Tests:**
```
it('returns success for a valid blueprint')
it('returns failure for invalid connections')
it('returns failure for duplicate node IDs')
it('returns failure for non-existent edge targets')
it('does not modify the loaded graph — nodeCount unchanged before and after')
it('accepts same blueprints as load()')
it('rejects same blueprints as load()')
```

**Checkpoint:** 272 tests green. `engine.check()` validates without mutation. Engine work complete — 4 new methods.

---

### Step 5: Runtime types

**What:** Add `ExecutionResult`, `InspectionResult` to `runtime/src/types.ts`. Add method signatures to `AppInstance` and `MultiAppInstance`.

**Files:**
- `runtime/src/types.ts` — add types, extend interfaces

**Checkpoint:** 272 tests green. Types compile.

---

### Step 6: Runtime stores ParsedGrammar + execute()

**What:** Modify `boot()` to store `parsedGrammar` and `parsedBlueprint` instead of discarding them. Add `execute()` method to returned `AppInstance`. Wire grammar event buffer.

**Files:**
- `runtime/src/runtime.ts` — store parsed data, add `execute()`, `describe()`, `getEngineLog()`, `getGrammarLog()`, `clearLogs()`, `check()`

**Tests:**
```
it('execute returns success for valid flow')
it('execute returns events collected during execution')
it('execute returns errors when a node fails')
it('execute returns duration > 0')
it('execute never throws — errors captured in result')
it('describe returns engine.describe() result')
it('check validates blueprint without affecting running app')
```

**Checkpoint:** 272 tests green. `app.execute()` works.

---

### Step 7: Runtime inspect()

**What:** Add `inspect()` to returned `AppInstance`. Composes `engine.describe()` + stored `ParsedGrammar` + `grammar.pieces` + `grammar.flows` + `dataLayer.snapshot()` + event log.

**Files:**
- `runtime/src/runtime.ts` — add `inspect()` to return object

**Tests:**
```
it('returns grammar schema from engine')
it('returns typeDetails from stored ParsedGrammar')
it('returns effects from stored ParsedGrammar')
it('returns pieces from grammar')
it('returns flows from grammar')
it('returns dataStores from data layer snapshot')
it('returns eventLog from engine')
```

**Checkpoint:** 272 tests green. Runtime work complete — 2 new methods + facades.

---

### Step 8: Runtime multi-grammar support

**What:** Add same methods to `MultiAppInstance` in `multi-runtime.ts`. Store parsed grammar data per grammar. `inspect()` merges from all grammars.

**Files:**
- `runtime/src/multi-runtime.ts` — add all methods to return object

**Tests:**
```
it('describe returns combined types from all grammars')
it('inspect returns merged pieces and flows from all grammars')
it('check validates cross-grammar connections')
it('check rejects invalid cross-grammar connections')
```

**Checkpoint:** 272 tests green. Both `AppInstance` and `MultiAppInstance` have all methods.

---

### Step 9: Gateway package

**What:** Create `@vict/gateway`. One HTTP server file, one CLI entry, one index export. Boots runtime, maps HTTP routes to runtime methods.

**Files:**
- `gateway/package.json`
- `gateway/src/gateway.ts` — HTTP server + route handler
- `gateway/src/cli.ts` — CLI entry point
- `gateway/src/index.ts` — exports

**Tests:**
```
it('GET /describe returns GrammarSchema')
it('GET /inspect returns InspectionResult')
it('GET /event-log returns LoggedEvent[]')
it('DELETE /event-log returns { ok: true }')
it('POST /execute returns ExecutionResult')
it('POST /check returns LoadResult')
it('POST /execute returns 500 error for missing nodeId')
it('unknown route returns 500 with error message')
```

**Checkpoint:** 272 framework tests green. Gateway tests green. Agent can `curl` all six routes.

---

### Step 10: Integration test — messenger through gateway

**What:** Boot the messenger app through the gateway. Run the full agent workflow: describe → check → execute → inspect → event-log.

**Files:**
- `gateway/tests/messenger-integration.test.ts`

**Tests:**
```
it('agent workflow: describe → learn types and connections')
it('agent workflow: check → validate proposed blueprint')
it('agent workflow: execute → send message, get result')
it('agent workflow: inspect → see message in data store')
it('agent workflow: event-log → see node-processed sequence')
```

**Checkpoint:** 272 framework tests green. Gateway tests green. Integration test green. **Done.**

---

## SUMMARY

| Step | Package | What | New tests |
|------|---------|------|-----------|
| 1 | engine | Types + contract | 3 |
| 2 | engine | `describe()` | 2 |
| 3 | engine | Event log (recall) | 9 |
| 4 | engine | `check()` (predict) | 7 |
| 5 | runtime | Types | 0 |
| 6 | runtime | `execute()` + wiring | 7 |
| 7 | runtime | `inspect()` | 7 |
| 8 | runtime | Multi-grammar support | 4 |
| 9 | gateway | HTTP bridge | 8 |
| 10 | gateway | Integration test | 5 |
| | | **Total new tests: ~52** | |

272 existing + ~52 new = **~324 tests green at completion.**
