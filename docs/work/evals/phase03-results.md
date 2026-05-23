# Phase 3 Results — ShapeChecker + Contracts

**Date:** 2026-05-22
**Status:** ✅ Complete

---

## What Was Built

### Part A: ShapeChecker in the engine

`/engine/src/shape-checker.ts` — A pure utility class that answers: "does shape A satisfy shape B?"

Two methods:
- **`isCompatible(source, target)`** — Checks whether source contract has everything target requires. Extra fields in source are OK. Missing required fields or type mismatches are errors.
- **`validate(value, contract)`** — Checks whether a concrete value satisfies a contract. Validates field existence, types, required status, and enum values.

Compatibility rules implemented:
| Source | Target | Result |
|---|---|---|
| Has all required fields of target | Expects those fields | ✅ Compatible |
| Has extra fields beyond target | Only expects specific fields | ✅ Compatible |
| Missing a required field | Expects that field | ❌ Incompatible |
| Field type differs | Expects different type | ❌ Incompatible |
| Enum values mismatch | Expects specific values | ❌ Incompatible |
| Array `of` type differs | Expects specific element type | ❌ Incompatible |

### Part B: Contract types in engine

Added to `/engine/src/types.ts`:
- `ContractShape` — A contract's fields array
- `FieldShape` — A single field (name, type, required, of?, values?)
- `ShapeValidationResult` — valid/invalid + errors
- `ShapeError` — field name + message

These live in engine because both grammar and language modules use them. Engine defines the shapes. Grammar fills them. Language modules check against them.

### Part C: Contract definitions in grammar.yaml

Added `contracts` section to `/app-flow/grammar.yaml`:

```yaml
contracts:
  - name: error-signal
    fields:
      - name: pieceId
        type: string
        required: true
      - name: error
        type: string
        required: true
      - name: payload
        type: object
        required: true
      - name: timestamp
        type: string
        required: true
```

Starting with just `error-signal`. More contracts will be added as behaviors and hard patterns are built.

### Part D: Contracts on pieces

Extended `AppPiece` with optional `input` and `output` contract fields:

```ts
interface AppPiece {
  // ... existing fields
  input?: string;   // contract name this piece accepts
  output?: string;  // contract name this piece produces
}
```

Parser updated to extract `input` and `output` from YAML pieces:

```yaml
- id: enrich
  type: function
  does: Enrich
  input: raw-signal
  output: enriched-signal
```

### Part E: Contracts on wires

The existing `carries` field on connections already serves as the wire's contract declaration. No new field needed:

```yaml
connections:
  - from: tap
    to: enrich
    carries: raw-signal
```

When pieces declare contracts, `carries` is validated as a contract reference. When pieces don't declare contracts, `carries` is just a label (existing behavior preserved).

### Part F: Wire validation with ShapeChecker

Added contract chain validation to `validateEdge()` in `/app-flow/src/validators.ts`:

The validation chain for every wire:
1. If neither piece declares a contract → skip (contracts are optional)
2. If source has `output` contract and wire has `carries` → check `source.output` compatible with `wire.carries`
3. If wire has `carries` and target has `input` contract → check `wire.carries` compatible with `target.input`
4. If source has `output` and target has `input` but no wire `carries` → check `source.output` directly against `target.input`
5. If any contract name is unknown → error naming the unknown contract

---

## Test Counts

### Before Phase 3

| Package | Tests |
|---|---|
| engine | 91 |
| app-flow | 105 |
| pi-service | 36 |
| layout | 64 |
| runtime | 46 |
| gateway | 9 |
| grammar | 66 |
| **Total** | **417** |

### After Phase 3

| Package | Tests | Change |
|---|---|---|
| engine | 115 | +24 (ShapeChecker) |
| app-flow | 120 | +15 (contracts) |
| pi-service | 36 | — |
| layout | 64 | — |
| runtime | 46 | — |
| gateway | 9 | — |
| grammar | 66 | — |
| **Total** | **456** | **+39** |

All 456 tests pass. Zero existing tests broken.

---

## Files Changed

### New files

| File | Purpose |
|---|---|
| `engine/src/shape-checker.ts` | ShapeChecker class — isCompatible() + validate() |
| `engine/tests/shape-checker.test.ts` | 24 tests for ShapeChecker |
| `app-flow/tests/contracts.test.ts` | 15 tests for contract parsing + validation |

### Modified files

| File | What changed |
|---|---|
| `engine/src/types.ts` | Added ContractShape, FieldShape, ShapeValidationResult, ShapeError |
| `engine/src/index.ts` | Exported ShapeChecker + new types |
| `app-flow/grammar.yaml` | Added `contracts` section with error-signal |
| `app-flow/src/types.ts` | Added `input`/`output` to AppPiece, `contracts` to ParsedGrammar, ContractDefinition + ContractField types |
| `app-flow/src/parser.ts` | Parse contracts from grammar.yaml, parse input/output from pieces |
| `app-flow/src/validators.ts` | Wire contract chain validation using ShapeChecker |
| `app-flow/src/grammar.ts` | GrammarData carries contracts, AppGrammar stores them, passes to validateEdge |
| `app-flow/src/boot-factory.ts` | Passes parsed contracts to GrammarData |

---

## Key Design Decisions

1. **ShapeChecker lives in engine** — Both grammar and language modules need shape checking. Engine is the leaf dependency. The class has zero dependencies beyond engine types.

2. **Contracts are optional** — Pieces without `input`/`output` and wires without contract references skip validation entirely. This means every existing blueprint loads without changes.

3. **`carries` is dual-use** — The existing `carries` field on connections serves as both a label (current behavior) and a contract reference (when pieces declare contracts). This avoids adding a new field to the YAML format. Validation only treats `carries` as a contract name when at least one piece in the chain declares a contract.

4. **Contract validation runs during validateEdge** — Not in a separate pass. When the engine asks "is this edge valid?", the answer now includes contract shape checking. This catches contract mismatches at blueprint load time, not at runtime.

5. **Unknown contract names are errors** — If a piece references a contract that doesn't exist, validation fails. This prevents typos from silently passing.

6. **Start with `error-signal` only** — The v4-A spec shows many contracts (raw-order, validated-order, charge-result). These will be added as specific behaviors and patterns are built. Starting with just `error-signal` keeps the grammar lean.

---

## What's NOT Done (Future Phases)

- **Contract `extends`** — The v4-A spec describes contract inheritance. The parser reads `extends` but the ShapeChecker doesn't resolve parent fields yet.
- **Runtime contract enforcement** — Language module processors don't yet validate handler output against declared contracts. This is Phase 4+ work.
- **`ref` type resolution** — FieldShape supports `ref` type with `of` pointing to another contract, but the checker doesn't resolve these yet.
- **Contract-aware error paths** — The error-signal contract is defined but not yet used by the error delivery mechanism.
