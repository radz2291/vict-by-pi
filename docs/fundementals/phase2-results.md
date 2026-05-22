# Phase 2 Results — Type Renames

**Date:** 2026-05-22
**Status:** ✅ Complete

---

## The Three Rnames

| Old name | New name | Why |
|---|---|---|
| `input` | `source` | Signal enters the graph here. No collision with "a function's input". |
| `output` | `sink` | Signal exits the graph here. No collision with "a function's output". |
| `data` | `store` | Holds state. No collision with "data flowing through the graph" or "data in a contract". |

---

## Test Counts

### Before Phase 2

| Package | Tests | Status |
|---|---|---|
| engine | 91 | ✅ All pass |
| app-flow | 105 | ✅ All pass |
| pi-service | 36 | ✅ All pass |
| layout | 64 | ✅ All pass |
| runtime | 46 | ✅ All pass |
| gateway | 9 | ✅ All pass |
| grammar | 66 | ✅ All pass |
| **Total** | **417** | |

### After Phase 2

| Package | Tests | Status |
|---|---|---|
| engine | 91 | ✅ All pass |
| app-flow | 105 | ✅ All pass |
| pi-service | 36 | ✅ All pass |
| layout | 64 | ✅ All pass |
| runtime | 46 | ✅ All pass |
| gateway | 9 | ✅ All pass |
| grammar | 66 | ✅ All pass |
| **Total** | **417** | |

**Zero tests broken.** Every test count identical before and after.

---

## Files Changed

### app-flow package (14 files)

| File | What changed |
|---|---|
| `grammar.yaml` | Type names: `input`→`source`, `output`→`sink`, `data`→`store`, `connectsTo` arrays, `processor` fields |
| `src/grammar.ts` | Types array fallback, validConnections fallback, processNode switch cases, import paths |
| `src/data-layer.ts` | `piece.type === 'store'` check |
| `src/processors/function.ts` | `fromPiece?.type !== 'store'` check |
| `src/processors/input.ts` | **Renamed** → `src/processors/source.ts` (content unchanged) |
| `src/processors/output.ts` | **Renamed** → `src/processors/sink.ts` (content unchanged) |
| `src/processors/data.ts` | **Renamed** → `src/processors/store.ts` (content unchanged) |
| `tests/grammar.test.ts` | Type strings, connection arrays, test descriptions |
| `tests/validators.test.ts` | Connection type strings in assertions |
| `tests/grammar-parse.test.ts` | YAML type names, connection arrays, property assertions |
| `tests/blueprint-parse.test.ts` | YAML type names, type assertions |
| `tests/blueprint-validators.test.ts` | Type strings in test objects |
| `tests/full-stack.test.ts` | Grammar YAML type names, blueprint YAML type names, type arrays |
| `tests/parser-integration.test.ts` | Grammar YAML type names, blueprint YAML type names, connection assertions |
| `tests/module-parse.test.ts` | YAML type names |
| `tests/params.test.ts` | Type strings in test objects |
| `tests/data-layer.test.ts` | Type strings in test objects |

### grammar package (3 files)

| File | What changed |
|---|---|
| `tests/parsing.test.ts` | YAML type names, connection arrays, type strings in test objects, assertions |
| `tests/validation.test.ts` | Connection type strings, piece type strings |
| `tests/type-merger.test.ts` | Type name assertions |

### runtime package (4 files)

| File | What changed |
|---|---|
| `tests/runtime.test.ts` | Grammar YAML type names, blueprint YAML type names |
| `tests/queryability.test.ts` | Grammar YAML type names, blueprint YAML type names, type assertions |
| `tests/multi-runtime.test.ts` | Grammar YAML type names, blueprint YAML type names, cross-connection reference, conflict test |
| `tests/combined-grammar.test.ts` | Cross-connection reference (`app-flow.input` → `app-flow.source`), node type strings |

### gateway package (1 file)

| File | What changed |
|---|---|
| `tests/gateway.test.ts` | Grammar YAML type names, blueprint YAML type names, type assertion |

### layout package (8 files)

| File | What changed |
|---|---|
| `src/parser.ts` | `case 'output':` → `case 'sink':`, `kind: 'output'` → `kind: 'sink'`, error message |
| `src/types.ts` | `kind: 'output'` → `kind: 'sink'` in OutputItem and RenderableItem discriminated unions |
| `src/validators.ts` | `case 'output':` → `case 'sink':`, error messages |
| `src/renderer.ts` | `case 'output':` → `case 'sink':`, `kind: 'output'` → `kind: 'sink'` |
| `tests/parser.test.ts` | YAML `type: output` → `type: sink`, assertions |
| `tests/renderer.test.ts` | `kind: 'output'` → `kind: 'sink'`, `type: 'output'` → `type: 'sink'` |
| `tests/validators.test.ts` | `kind: 'output'` → `kind: 'sink'`, `type: 'output'` → `type: 'sink'` |
| `tests/demo.test.ts` | `type: 'output'` → `type: 'sink'`, `type: 'input'` → `type: 'source'` |
| `tests/grammar.test.ts` | `type: 'output'` → `type: 'sink'`, `type: 'input'` → `type: 'source'` |
| `tests/boot-factory.test.ts` | YAML `type: output` → `type: sink`, type strings |

### ara-studio (3 files)

| File | What changed |
|---|---|
| `blueprint.yaml` | All `type: input/output/data` → `type: source/sink/store` |
| `layout.yaml` | All `type: output` → `type: sink` (layout item types) |
| `tests/helpers.ts` | `type: 'input'` → `type: 'source'`, `type: 'output'` → `type: 'sink'` |
| `tests/boot.test.ts` | `type: 'input'` → `type: 'source'`, `type: 'output'` → `type: 'sink'` |

### pi-service (4 files)

| File | What changed |
|---|---|
| `demos/01-mock.ts` | `type: 'data'` → `type: 'store'` |
| `demos/02-real-sdk.ts` | `type: 'data'` → `type: 'store'` |
| `demos/03-multi-turn.ts` | `type: 'data'` → `type: 'store'` |
| `demos/04-session-persistence.ts` | `type: 'data'` → `type: 'store'` |

### Files NOT changed (no references to rename)

| Package | Files |
|---|---|
| engine | All files (engine has zero type name knowledge) |
| app-flow | `src/validators.ts`, `src/parser.ts` (use parameterized connections, no hardcoded type names) |
| pi-service | `src/validators.ts`, `src/parser.ts`, `grammar.yaml` (uses `chat-input`, `chat-store`, not `input`/`data`) |
| layout | `grammar.yaml` (uses `container`, `area`, `overlay`) |

---

## What Was NOT Renamed

These were intentionally left unchanged:

- **Variable names and function names**: `processInput`, `processOutput`, `processData` kept their names (they're internal to the processor, not the type string)
- **Property names**: `containsInputs`, `dataLayer`, `data-written` event type kept their names
- **Engine field**: `EngineNode.type` is still `.type` — that's an engine field name, not a grammar type string
- **Piece IDs**: `msg-input`, `workspace-output` — these are app-specific identifiers, not type names
- **General terms**: "input" in "carries: input data" or "input validation" — not type string literals
- **pi-service type names**: `chat-input`, `chat-store`, `session-control` — these are different types with their own naming
- **layout grammar types**: `container`, `area`, `overlay` — layout has its own type system

---

## Verification

```bash
# Old names gone (all return nothing)
grep -rn "type: 'input'" Vict --include="*.ts" --include="*.yaml" | grep -v node_modules | grep -v docs
grep -rn "type: 'output'" Vict --include="*.ts" --include="*.yaml" | grep -v node_modules | grep -v docs
grep -rn "type: 'data'" Vict --include="*.ts" --include="*.yaml" | grep -v node_modules | grep -v docs

# New names present
grep -rn "type: 'source'" Vict --include="*.ts" --include="*.yaml" | grep -v node_modules | wc -l   # >0
grep -rn "type: 'sink'" Vict --include="*.ts" --include="*.yaml" | grep -v node_modules | wc -l     # >0
grep -rn "type: 'store'" Vict --include="*.ts" --include="*.yaml" | grep -v node_modules | wc -l    # >0
```
