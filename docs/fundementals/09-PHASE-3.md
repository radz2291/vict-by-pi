# Phase 3 — ShapeChecker + Contracts

## Before you start

1. READ the contract specs:
   `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-A/04-CONTRACTS.md`
   `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/01-PROPOSAL.md` (section on contracts in grammar.yaml)

2. READ the current engine types:
   `/Users/YBRJ/Desktop/RZ/Vict/engine/src/types.ts`

3. READ the current app-flow grammar.yaml to see where contracts will be added:
   `/Users/YBRJ/Desktop/RZ/Vict/app-flow/grammar.yaml`

4. Run existing tests to confirm baseline:
   ```bash
   cd /Users/YBRJ/Desktop/RZ/Vict/engine && npm test
   cd /Users/YBRJ/Desktop/RZ/Vict/app-flow && npm test
   ```
   Record test counts. All must pass.

## What to build

### Part A: ShapeChecker in the engine

Create `/Users/YBRJ/Desktop/RZ/Vict/engine/src/shape-checker.ts`

A pure utility. Answers: "does shape A satisfy shape B?"

```ts
interface ContractShape {
  fields: FieldShape[];
}

interface FieldShape {
  name: string;
  type: 'string' | 'number' | 'boolean' | 'array' | 'object' | 'ref';
  required: boolean;
  of?: string;       // for array and ref types
  values?: string[];  // enum constraint
}

interface ShapeValidationResult {
  valid: boolean;
  errors: ShapeError[];
}

interface ShapeError {
  field: string;
  message: string;
}
```

```ts
class ShapeChecker {
  // Does source have everything target requires?
  isCompatible(source: ContractShape, target: ContractShape): ShapeValidationResult

  // Does a concrete value satisfy a contract?
  validate(value: any, contract: ContractShape): ShapeValidationResult
}
```

Compatibility rules:
- Source has all required fields of target → compatible
- Source has extra fields beyond target → compatible (consumer ignores extras)
- Source missing a required field → incompatible (specific error: which field)
- Field type differs → incompatible (specific error: expected X, got Y)

### Part B: Contract types in engine

Add to `/Users/YBRJ/Desktop/RZ/Vict/engine/src/types.ts`:

```ts
// Contract shape types
export interface ContractShape { ... }
export interface FieldShape { ... }
export interface ShapeValidationResult { ... }
export interface ShapeError { ... }
```

These live in engine because both grammar and language modules use them. Engine defines the shapes. Grammar fills them. Language modules check against them.

### Part C: Contract definitions in grammar.yaml

Add to `/Users/YBRJ/Desktop/RZ/Vict/app-flow/grammar.yaml`:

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

Start with just `error-signal`. More contracts will be added as behaviors and hard patterns are built.

### Part D: Contracts on pieces

Extend piece definitions to support optional input/output:

```yaml
pieces:
  - id: my-function
    type: function
    input: some-contract     # NEW: optional contract name
    output: other-contract   # NEW: optional contract name
```

Update the blueprint parser (in app-flow or @vict/grammar if Phase 1 is done) to read these fields.

### Part E: Contracts on wires

Extend wire definitions to support optional carries:

```yaml
connections:
  - from: piece-a
    to: piece-b
    carries: some-contract   # NEW: optional contract name
```

Update the parser to read this. Update the validator to check it.

### Part F: Wire validation with ShapeChecker

When validating a wire, check the chain:
1. Source piece `output` contract → wire `carries` contract → target piece `input` contract
2. Every link must be compatible (checked via ShapeChecker)
3. If any link fails, reject with specific error naming the mismatching fields

If a piece or wire has no contract, skip validation for that link (warning only).

## Write tests FIRST

Engine tests (in `/Users/YBRJ/Desktop/RZ/Vict/engine/tests/shape-checker.test.ts`):
- Exact match → compatible
- Extra fields in source → compatible
- Missing required field → incompatible (check error message names the field)
- Type mismatch → incompatible
- No contract on one side → skip (no error)
- Empty contracts → compatible
- Both sides have contracts, they match → compatible
- Chain validation: source output → wire carries → target input, all match → valid
- Chain validation: source output → wire carries → target input, mismatch → invalid with specific error

Parser tests:
- Parse a blueprint with contracts on pieces → verify contracts are read
- Parse a blueprint with carries on wires → verify carries are read

Validator tests:
- Blueprint with compatible contracts on all wires → loads successfully
- Blueprint with incompatible contracts on one wire → rejected with specific error
- Blueprint with no contracts → loads (contracts are optional)

## How to verify

```bash
cd /Users/YBRJ/Desktop/RZ/Vict/engine && npm test      # existing 91 + new shape tests
cd /Users/YBRJ/Desktop/RZ/Vict/app-flow && npm test    # existing 105 + new contract tests
```

All existing tests must still pass. New tests must pass.

Write results in `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/phase3-results.md`
