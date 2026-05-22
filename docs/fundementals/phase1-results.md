# Phase 1 Results — Extract @vict/grammar

**Date:** 2026-05-22
**Status:** ✅ Complete

---

## Test Counts

### Baseline (before Phase 1)

| Package | Tests | Status |
|---|---|---|
| engine | 91 | ✅ All pass |
| app-flow | 105 | ✅ All pass |
| pi-service | 36 | ✅ All pass |
| layout | 64 | ✅ All pass |
| runtime | 46 | ✅ All pass |
| gateway | 9 | ✅ All pass |
| **Total** | **351** | |

### After Phase 1

| Package | Tests | Status |
|---|---|---|
| engine | 91 | ✅ All pass |
| app-flow | 105 | ✅ All pass |
| pi-service | 36 | ✅ All pass |
| layout | 64 | ✅ All pass |
| runtime | 46 | ✅ All pass |
| gateway | 9 | ✅ All pass |
| **grammar** | **66** | ✅ All pass |
| **Total** | **417** | |

**No existing tests broken.** All 351 baseline tests still pass.

---

## Files Created

### Package scaffold

| File | Purpose |
|---|---|
| `grammar/package.json` | Package config — depends on `@vict/engine` + `js-yaml` only |
| `grammar/tsconfig.json` | TypeScript config — ES2022, ESM, strict |
| `grammar/vitest.config.ts` | Test runner config |

### Source files (11 files)

| File | Purpose | Lines |
|---|---|---|
| `src/types.ts` | Shared vocabulary: LanguageModule, ParsedGrammar, Piece, Flow, Effect, Contract, BootData, TypeInventory | ~160 |
| `src/validation/types.ts` | `isConnectionValid()`, `validateEdge()` — generic type adjacency validation | ~55 |
| `src/validation/graph.ts` | `validateGraph()` — full graph validation with composition, source refs, orphan detection | ~95 |
| `src/structure/piece.ts` | `validatePieceStructure()`, `validateDuplicateIds()`, `validateConnectionReferences()`, `validateComposition()`, `validateStructure()` | ~120 |
| `src/flows/flow.ts` | Re-exports Flow/Connection types (placeholder for future flow-level validation) | ~5 |
| `src/parsing/grammar-parser.ts` | `parseGrammar()` — grammar.yaml → types + connections + effects | ~70 |
| `src/parsing/blueprint-parser.ts` | `parseBlueprint()`, `parseModule()`, `mergeModules()` — blueprint.yaml → pieces + flows + engine data | ~195 |
| `src/parsing/app-parser.ts` | `parseAppYaml()` — app.yaml → manifest (grammars, blueprints, cross-connections) | ~90 |
| `src/boot/boot-data.ts` | `BootData`, `ParsedBlueprintData` types | ~30 |
| `src/boot/type-merger.ts` | `mergeTypeInventories()` — merges type inventories, detects conflicts, handles cross-connections | ~60 |
| `src/index.ts` | Public API — re-exports everything | ~55 |

### Test files (3 files)

| File | Tests | Covers |
|---|---|---|
| `tests/validation.test.ts` | 7 | isConnectionValid, validateEdge |
| `tests/parsing.test.ts` | 54 | parseGrammar, parseBlueprint, parseModule, mergeModules, validatePieceStructure, validateDuplicateIds, validateConnectionReferences, validateComposition, validateStructure, parseAppYaml |
| `tests/type-merger.test.ts` | 5 | mergeTypeInventories |

---

## What Was Extracted

### Validation logic (generalized)

| Source | Destination | Changes |
|---|---|---|
| `app-flow/src/validators.ts` → `isConnectionValid()` | `grammar/src/validation/types.ts` | No changes — already generic |
| `app-flow/src/validators.ts` → `validateEdge()` | `grammar/src/validation/types.ts` | `AppPiece` → generic `Piece` |
| `app-flow/src/validators.ts` → `validateGraph()` | `grammar/src/validation/graph.ts` | `AppPiece` → generic `Piece`, added `options` param |
| `pi-service/src/validators.ts` → `isConnectionValid()` | Same as above (identical logic) | Unified into one function |
| `pi-service/src/validators.ts` → `validateEdge()` | Same as above (identical logic) | Unified into one function |
| `pi-service/src/validators.ts` → `validateGraph()` | Same as above (near-identical) | Unified, minus pi-service-specific `session-control` check |
| `app-flow/src/blueprint-validators.ts` | `grammar/src/structure/piece.ts` | `AppPiece` → generic `Piece` |

### Parsing logic (generalized)

| Source | Destination | Changes |
|---|---|---|
| `app-flow/src/parser.ts` → `parseGrammar()` | `grammar/src/parsing/grammar-parser.ts` | Same logic, imported types from `../types.js` |
| `app-flow/src/parser.ts` → `parseBlueprint()` | `grammar/src/parsing/blueprint-parser.ts` | `AppPiece` → generic `Piece` |
| `app-flow/src/parser.ts` → `parseModule()` | `grammar/src/parsing/blueprint-parser.ts` | Same |
| `app-flow/src/parser.ts` → `mergeModules()` | `grammar/src/parsing/blueprint-parser.ts` | Same |
| `runtime/src/app-parser.ts` → `parseAppYaml()` | `grammar/src/parsing/app-parser.ts` | Moved wholesale, uses grammar types |

### Type definitions

| Source | Destination | Changes |
|---|---|---|
| `app-flow/src/types.ts` → `ParsedGrammar`, `GrammarTypeDefinition`, etc. | `grammar/src/types.ts` | Moved to shared package |
| `app-flow/src/types.ts` → `AppPiece` | `grammar/src/types.ts` | Renamed to `Piece` (generic) |
| `app-flow/src/types.ts` → `AppFlow` | `grammar/src/types.ts` | Renamed to `Flow` (generic) |
| `app-flow/src/types.ts` → `AppConnection` | `grammar/src/types.ts` | Renamed to `Connection` (generic) |
| `app-flow/src/types.ts` → `AppEffect` | `grammar/src/types.ts` | Renamed to `Effect` (generic) |
| `runtime/src/app-parser.ts` → `ParsedApp`, etc. | `grammar/src/types.ts` | Moved to shared types |
| New: `LanguageModule` interface | `grammar/src/types.ts` | New contract for language modules |
| New: `ContractDefinition`, `ContractField` | `grammar/src/types.ts` | New types for v4-B contracts |
| New: `TypeInventory` | `grammar/src/types.ts` | New type for merged multi-language registry |

### Boot logic (new)

| Source | Destination | Changes |
|---|---|---|
| New: `BootData` type | `grammar/src/boot/boot-data.ts` | Extracted from engine's `GrammarBootData` |
| `runtime/src/multi-runtime.ts` → type merging logic | `grammar/src/boot/type-merger.ts` | Extracted, testable independently |

---

## What Remains Duplicated

The following files still exist in their original locations. They are NOT yet consuming `@vict/grammar`. Migration of consumers happens in Phase 2+.

| Package | File | What's duplicated |
|---|---|---|
| `app-flow` | `src/validators.ts` | `isConnectionValid`, `validateEdge`, `validateGraph` — identical to grammar's versions |
| `app-flow` | `src/parser.ts` | `parseGrammar`, `parseBlueprint`, `parseModule`, `mergeModules` — identical to grammar's versions |
| `app-flow` | `src/blueprint-validators.ts` | `validatePieceStructure`, `validateDuplicateIds`, etc. — identical to grammar's versions |
| `app-flow` | `src/types.ts` | `ParsedGrammar`, `AppPiece`, `AppFlow`, etc. — duplicated in grammar's `Piece`, `Flow`, etc. |
| `pi-service` | `src/validators.ts` | `isConnectionValid`, `validateEdge`, `validateGraph` — near-identical to grammar's versions |
| `pi-service` | `src/parser.ts` | `parseBlueprint` — near-identical to grammar's version |
| `runtime` | `src/app-parser.ts` | `parseAppYaml` — identical to grammar's version |

**These are NOT deleted yet.** Phase 2 will migrate app-flow to import from `@vict/grammar` and delete the duplicates. Phase 3 will do the same for pi-service. Phase 4 for layout.

---

## Language-Specific Validation NOT Extracted

The following validation rules are language-specific and remain in their language packages:

| Package | Rule | Why it stays |
|---|---|---|
| `pi-service` | `session-control` requires `command` property | Language-specific type constraint |
| `layout` | Screen/container/area tree validation | Entirely different structure (tree, not graph) |
| `layout` | Overlay trigger reference validation | Layout-specific cross-reference |
| `layout` | Piece pool reference validation | Layout needs to validate against app-flow's piece pool |

---

## Dependency Graph (After Phase 1)

```
@vict/engine       → (nothing)                    [unchanged]
@vict/grammar      → @vict/engine, js-yaml        [NEW]
@vict/app-flow     → @vict/engine, js-yaml        [unchanged — not yet migrated]
@vict/pi-service   → @vict/engine, runtime, ...   [unchanged — not yet migrated]
@vict/layout       → @vict/engine, js-yaml        [unchanged — not yet migrated]
@vict/runtime      → @vict/engine, js-yaml        [unchanged — not yet migrated]
@vict/gateway      → @vict/runtime                [unchanged — not yet migrated]
```

Phase 2+ will change `@vict/app-flow` to depend on `@vict/grammar` and remove its duplicated validators/parsers.

---

## Verification Checklist

- [x] `cd grammar && npm test` — 66 tests pass
- [x] `cd engine && npm test` — 91 tests pass (unchanged)
- [x] `cd app-flow && npm test` — 105 tests pass (unchanged)
- [x] `cd pi-service && npm test` — 36 tests pass (unchanged)
- [x] `cd layout && npm test` — 64 tests pass (unchanged)
- [x] `cd runtime && npm test` — 46 tests pass (unchanged)
- [x] `cd gateway && npm test` — 9 tests pass (unchanged)
- [x] TypeScript compiles cleanly (`npx tsc --noEmit`)
- [x] Grammar package depends ONLY on `@vict/engine` and `js-yaml`
- [x] LanguageModule interface exported for future language module implementations
