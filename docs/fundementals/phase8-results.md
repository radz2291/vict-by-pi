# Phase 8 Results — Runtime Merge + HTTP

**Date:** 2026-05-22
**Status:** ✅ Complete

---

## What Was Built

### Part A: Rewritten types.ts

Merged gateway types (Servable, GatewayOptions, GatewayInstance) into runtime types. Added new v4-B types:

- **`TraceResult`** — nodes + edges reachable from a piece
- **`Servable`** — now includes edit(), test(), getGraph(), trace()
- **`HttpOptions` / `HttpInstance`** — absorbed from gateway
- **`AppInstance`** — now includes edit(), test(), getGraph()

All legacy types preserved: `BootConfig`, `MultiBootConfig`, `AppInstance`, `MultiAppInstance`, `ExecutionResult`, `InspectionResult`, `ParsedBlueprintData`.

### Part B: Three combined dispatchers

Split `CombinedGrammar` into three independent dispatchers matching the engine's plug architecture:

| File | Plug | Purpose |
|---|---|---|
| `combined-validator.ts` | `Validator` | Routes validateEdge/validateGraph to owning grammar |
| `combined-processor.ts` | `Processor` | Routes processNode/processError to owning grammar |
| `combined-editor.ts` | `Editor` | Accepts by default (engine handles basics) |

Each dispatcher uses the same `typeOwnership` map (type name → grammar ID). Cross-grammar edges checked against cross-connections.

**Old `CombinedGrammar` preserved** for backward compatibility — it contains the same logic in one class, used by `bootMulti()`.

### Part C: boot.ts (runtime.ts → boot.ts)

Moved `boot()` to `boot.ts`. Old `runtime.ts` re-exports for backward compat.

The `boot()` function now returns an `AppInstance` with the full v4-B API:
- `edit(batch)` → `EditBatchResult`
- `test(pieceId, payload)` → `TestResult`
- `getGraph()` → YAML string

### Part D: multi-boot.ts (multi-runtime.ts → multi-boot.ts)

Moved `bootMulti()` to `multi-boot.ts`. Old `multi-runtime.ts` re-exports.

Key difference from old code: now plugs in all three dispatchers independently:
```ts
engine.setValidator(new CombinedValidator(...));
engine.setProcessor(new CombinedProcessor(...));
engine.setEditor(new CombinedEditor());
```

### Part E: app-instance.ts

Factory module with:
- **`createAppInstance(config)`** — builds a full `AppInstance` from engine + grammar + options
- **`toServable(app)`** — wraps an `AppInstance` as a `Servable` for HTTP serving
- `buildGraphYaml()` — serializes live graph to YAML
- `buildTrace()` — follows graph from a piece

### Part F: http.ts (gateway absorbed)

10 endpoints:

| Method | Path | Purpose | Status |
|---|---|---|---|
| GET | `/grammar` | Merged grammar | New |
| GET | `/describe` | Same as /grammar | Legacy |
| GET | `/state` | Full state (same as /inspect) | New |
| GET | `/inspect` | Full state | Legacy |
| GET | `/graph` | Live graph YAML | New |
| POST | `/edit` | Incremental changes | New |
| POST | `/test/:id` | Piece isolation testing | New |
| POST | `/execute` | Run delivery loop | Legacy |
| POST | `/check` | Validate without loading | Legacy |
| GET | `/trace/:id` | Follow graph from piece | New |
| GET | `/event-log` | Events | Legacy |
| DELETE | `/event-log` | Clear events | Legacy |

~130 lines of code. Zero knowledge of grammars or parsers.

### Part G: cli.ts + index.ts

CLI: `npx tsx runtime/src/cli.ts ./my-app --port=4321`
- Convention-based discovery (blueprint.yaml, grammar.yaml, handlers/, effects/)
- Uses `toServable()` to bridge AppInstance → Servable
- Prints all available routes on startup

Index: exports all new modules + preserves old exports for backward compat.

### Part H: Gateway package updated

Gateway now re-exports from runtime:
- `gateway/src/index.ts` → re-exports `serve` from `@vict/runtime`
- `gateway/src/types.ts` → re-exports types from `@vict/runtime`
- Gateway tests still pass (9/9)
- Gateway package is deprecated but not deleted

---

## Test Counts

### Before Phase 8

| Package | Tests |
|---|---|
| runtime | 46 |
| gateway | 9 |
| **Total** | **579** |

### After Phase 8

| Package | Tests | Change |
|---|---|---|
| runtime | 84 | +38 |
| gateway | 9 | 0 |
| **Total** | **617** | **+38** |

All 617 tests pass. Zero existing tests broken.

New test files:
- `runtime/tests/http.test.ts` — 17 tests (9 legacy gateway + 8 new v4-B)
- `runtime/tests/v4b-api.test.ts` — 10 tests (edit, test, getGraph)
- `runtime/tests/combined-dispatchers.test.ts` — 11 tests (validator, processor, editor)

---

## New Files

| File | Purpose |
|---|---|
| `runtime/src/boot.ts` | `boot()` — single-language boot |
| `runtime/src/multi-boot.ts` | `bootMulti()` — multi-language boot |
| `runtime/src/combined-validator.ts` | Validator plug dispatcher |
| `runtime/src/combined-processor.ts` | Processor plug dispatcher |
| `runtime/src/combined-editor.ts` | Editor plug dispatcher (pass-through) |
| `runtime/src/app-instance.ts` | AppInstance factory + toServable() |
| `runtime/src/http.ts` | HTTP server (10 endpoints) |
| `runtime/src/cli.ts` | CLI entry point |

## Modified Files

| File | What changed |
|---|---|
| `runtime/src/types.ts` | Merged gateway types, added TraceResult, expanded Servable/AppInstance |
| `runtime/src/combined-grammar.ts` | Preserved for backward compat (unchanged logic) |
| `runtime/src/runtime.ts` | Now re-exports from boot.ts |
| `runtime/src/multi-runtime.ts` | Now re-exports from multi-boot.ts |
| `runtime/src/index.ts` | Exports all new modules |
| `gateway/src/index.ts` | Re-exports serve from @vict/runtime |
| `gateway/src/types.ts` | Re-exports types from @vict/runtime |

---

## Key Design Decisions

1. **Backward compatibility via re-exports.** `runtime.ts` and `multi-runtime.ts` now just re-export from `boot.ts` and `multi-boot.ts`. Existing consumers (`import { boot } from '@vict/runtime'`) continue to work without changes.

2. **Three dispatchers, not one.** CombinedGrammar was a monolith that implemented `GrammarDefinition` (all three plugs). The new dispatchers implement one plug each. `bootMulti()` sets all three independently. The engine's `registerGrammar()` still fills all plugs from one object, but `setValidator/setProcessor/setEditor` override individually.

3. **CombinedEditor is pass-through.** Language-specific editors don't exist yet. The engine's built-in `EditorSystem` handles structural validation (duplicates, cycles, self-loops). The editor plug is for language-level validation (type-specific rules, property requirements). For now, it accepts everything.

4. **Servable is the HTTP contract.** `toServable(app)` bridges `AppInstance` → `Servable`. The HTTP server only knows about `Servable`. This separation means any object implementing `Servable` can be served, not just `AppInstance`.

5. **Gateway is deprecated, not deleted.** Gateway re-exports from runtime. Tests still pass. No consumer changes required. Gateway will be fully removed in a future phase.

6. **HTTP routing is a flat switch.** No router library. No middleware. ~30 lines of URL matching. Each route is a function call on `Servable`.

7. **/grammar and /describe are the same endpoint.** Both return the engine's `describe()` result. /describe is legacy, /grammar is the v4-B name.

8. **/state and /inspect are the same endpoint.** Both return `inspect()`. /inspect is legacy, /state is the v4-B name.

---

## What's NOT Done (Future Phases)

- **app.yaml-based boot (no factory functions)** — The spec describes reading app.yaml and discovering language modules. The current boot still uses pre-built entries from `createAppFlowEntry()`. The app.yaml discovery needs a module loader that reads grammar.yaml files and instantiates language modules.
- **Language module auto-discovery** — Currently requires explicit factory functions. The spec envisions `import('@vict/lang-app')` dynamically based on app.yaml declarations.
- **Mid-processing protection** — No check for removing a node that's mid-delivery
- **Store node removal protection** — No check for removing a store that has data
- **Undo/redo** — Not implemented
- **Gateway package removal** — Deprecated but still exists
