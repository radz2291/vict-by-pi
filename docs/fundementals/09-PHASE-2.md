# Phase 2 — Type Renames

## Before you start

1. READ the rename rationale:
   `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/02-PRINCIPLES.md` (section "The Renames")

2. Run ALL existing tests to establish baseline:
   ```bash
   cd /Users/YBRJ/Desktop/RZ/Vict/engine && npm test      # 91
   cd /Users/YBRJ/Desktop/RZ/Vict/app-flow && npm test    # 105
   cd /Users/YBRJ/Desktop/RZ/Vict/pi-service && npm test  # 36
   cd /Users/YBRJ/Desktop/RZ/Vict/layout && npm test      # 64
   cd /Users/YBRJ/Desktop/RZ/Vict/runtime && npm test     # 40
   cd /Users/YBRJ/Desktop/RZ/Vict/gateway && npm test     # 9
   ```
   Record the test counts. All must pass before proceeding.

3. If Phase 1 was completed, also run:
   ```bash
   cd /Users/YBRJ/Desktop/RZ/Vict/grammar && npm test
   ```

## The three renames

| Old name | New name | Why |
|---|---|---|
| `input` | `source` | "input" means "a function's input" in general programming. "source" says what it does: signal enters the graph here. |
| `output` | `sink` | "output" means "a function's output" in general programming. "sink" says what it does: signal exits the graph here. |
| `data` | `store` | "data" collides with "data flowing through the graph" (signal), "data in a contract" (shape), "data returned by a handler" (result). "store" says what it does: holds state. |

## Where to rename

Search EVERY file for these type name strings. Apply renames to:

1. **grammar.yaml files** — type name declarations
   - `/Users/YBRJ/Desktop/RZ/Vict/app-flow/grammar.yaml`
   - `/Users/YBRJ/Desktop/RZ/Vict/pi-service/grammar.yaml`
   - `/Users/YBRJ/Desktop/RZ/Vict/layout/grammar.yaml`

2. **Processor files** — rename files and update switch statements
   - `app-flow/src/processors/input.ts` → `source.ts` (rename file + update content)
   - `app-flow/src/processors/output.ts` → `sink.ts` (rename file + update content)
   - `app-flow/src/processors/data.ts` → `store.ts` (rename file + update content)
   - Same pattern in pi-service and layout if they have these types

3. **Grammar class files** — the types array and processNode switch
   - `app-flow/src/grammar.ts`
   - `pi-service/src/grammar.ts`
   - `layout/src/grammar.ts`

4. **Validator files** — connection rules reference type names
   - `app-flow/src/validators.ts`
   - `pi-service/src/validators.ts`
   - `layout/src/validators.ts`

5. **Test files** — every test that references these type names
   - All `*.test.ts` files across all packages

6. **Blueprint YAML files** — example apps
   - `/Users/YBRJ/Desktop/RZ/Vict/ara-studio/blueprint.yaml`

7. **Comments and documentation** — update type references in comments

## What NOT to rename

- Do NOT rename `EngineNode.type` — that's an engine field name, not a grammar type string
- Do NOT rename `input` / `output` when used as general terms (function input, handler output, parameter names) — only rename PIECE TYPE string literals
- Do NOT rename variable names or property names in TypeScript — only the type string values: `'input'` → `'source'`, `'output'` → `'sink'`, `'data'` → `'store'`
- Do NOT rename in the `ara-studio/` UI code unless it references piece type names directly

## How to search

```bash
# Find all type string references
grep -rn "type: 'input'" /Users/YBRJ/Desktop/RZ/Vict --include="*.ts" --include="*.yaml"
grep -rn "type: 'output'" /Users/YBRJ/Desktop/RZ/Vict --include="*.ts" --include="*.yaml"
grep -rn "type: 'data'" /Users/YBRJ/Desktop/RZ/Vict --include="*.ts" --include="*.yaml"

# Also check case variations in parsers/validators
grep -rn "'input'" /Users/YBRJ/Desktop/RZ/Vict/app-flow/src --include="*.ts"
grep -rn "'output'" /Users/YBRJ/Desktop/RZ/Vict/app-flow/src --include="*.ts"
grep -rn "'data'" /Users/YBRJ/Desktop/RZ/Vict/app-flow/src --include="*.ts"

# Same for other packages
grep -rn "'input'" /Users/YBRJ/Desktop/RZ/Vict/pi-service/src --include="*.ts"
grep -rn "'output'" /Users/YBRJ/Desktop/RZ/Vict/pi-service/src --include="*.ts"
grep -rn "'data'" /Users/YBRJ/Desktop/RZ/Vict/pi-service/src --include="*.ts"
```

Be careful with `grep` results — `'data'` appears in many contexts that are NOT piece type names (e.g., `data-layer`, `dataLayer`, `payload.data`). Only rename when it's used as a piece type string.

## How to verify

After renaming:

1. Run ALL tests in ALL packages. Every test must pass with the same count as before.
2. Verify old names are gone:
   ```bash
   grep -rn "type: 'input'" /Users/YBRJ/Desktop/RZ/Vict --include="*.ts" --include="*.yaml" | grep -v node_modules | grep -v docs
   # Should return nothing
   grep -rn "type: 'output'" /Users/YBRJ/Desktop/RZ/Vict --include="*.ts" --include="*.yaml" | grep -v node_modules | grep -v docs
   # Should return nothing
   grep -rn "type: 'data'" /Users/YBRJ/Desktop/RZ/Vict --include="*.ts" --include="*.yaml" | grep -v node_modules | grep -v docs
   # Should return nothing
   ```
3. Verify new names exist:
   ```bash
   grep -rn "type: 'source'" /Users/YBRJ/Desktop/RZ/Vict --include="*.ts" --include="*.yaml" | grep -v node_modules | head -5
   grep -rn "type: 'sink'" /Users/YBRJ/Desktop/RZ/Vict --include="*.ts" --include="*.yaml" | grep -v node_modules | head -5
   grep -rn "type: 'store'" /Users/YBRJ/Desktop/RZ/Vict --include="*.ts" --include="*.yaml" | grep -v node_modules | head -5
   ```

Write results in `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/phase2-results.md`
Include: test counts before and after, list of every file changed.
