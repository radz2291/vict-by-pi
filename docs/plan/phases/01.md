# Phase 1 — Extract @vict/grammar

## Files to REWRITE (not edit)

These files are being rebuilt for a new architecture. Write them from scratch. Do not patch the existing version.

- **`app-flow/src/grammar.ts` → `app-flow/src/module.ts`** — rename and rewrite as LanguageModule implementation. Include all types (source, function, store, sink, external) from day one. Do not carry over GrammarDefinition — this is a clean break.

Everything else in this phase is new files (the grammar package) or small package.json edits. No other rewrites.

## Before you start

1. READ the migration map produced by Phase 0:
   `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/08-MIGRATION-MAP.md`

2. READ the v4-B spec for what @vict/grammar owns:
   `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/01-PROPOSAL.md` (section "Package 2: @vict/grammar")

3. READ the v4-B architecture for the grammar file structure:
   `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/03-ARCHITECTURE.md` (section "@vict/grammar")

4. READ the current validators and parsers that need extracting:
   - `/Users/YBRJ/Desktop/RZ/Vict/app-flow/src/validators.ts`
   - `/Users/YBRJ/Desktop/RZ/Vict/app-flow/src/parser.ts`
   - `/Users/YBRJ/Desktop/RZ/Vict/pi-service/src/validators.ts`
   - `/Users/YBRJ/Desktop/RZ/Vict/pi-service/src/parser.ts`
   - `/Users/YBRJ/Desktop/RZ/Vict/layout/src/validators.ts`
   - `/Users/YBRJ/Desktop/RZ/Vict/layout/src/parser.ts`

5. Run all existing tests to confirm baseline:
   ```bash
   cd /Users/YBRJ/Desktop/RZ/Vict/engine && npm test
   cd /Users/YBRJ/Desktop/RZ/Vict/app-flow && npm test
   cd /Users/YBRJ/Desktop/RZ/Vict/pi-service && npm test
   cd /Users/YBRJ/Desktop/RZ/Vict/layout && npm test
   cd /Users/YBRJ/Desktop/RZ/Vict/runtime && npm test
   cd /Users/YBRJ/Desktop/RZ/Vict/gateway && npm test
   ```
   Record test counts. All must pass before proceeding.

## What to build

Create the `@vict/grammar` package at `/Users/YBRJ/Desktop/RZ/Vict/grammar/`

### File structure

```
grammar/
  package.json
  tsconfig.json
  vitest.config.ts
  src/
    validation/
      types.ts             Type validation, adjacency rules
      graph.ts             Full graph validation
    structure/
      piece.ts             Piece + contract shape definitions
    flows/
      flow.ts              Flow definitions
    parsing/
      grammar-parser.ts    Parses grammar.yaml → types + contracts + guide
      blueprint-parser.ts  Parses blueprint.yaml → pieces, flows, effects
      app-parser.ts        Parses app.yaml → manifest (copy from runtime)
    boot/
      boot-data.ts         BootData, ParsedBlueprint types
      type-merger.ts       Merges type inventories for multi-language
    types.ts               Shared type definitions
    index.ts               Public API
  tests/
    validation.test.ts
    parsing.test.ts
    type-merger.test.ts
```

### package.json

```json
{
  "name": "@vict/grammar",
  "version": "0.1.0",
  "type": "module",
  "main": "src/index.ts",
  "dependencies": {
    "@vict/engine": "file:../engine",
    "js-yaml": "^4.1.0"
  },
  "devDependencies": {
    "typescript": "^5.7.0",
    "vitest": "^3.0.0",
    "@types/js-yaml": "^4.0.9"
  }
}
```

Depends ONLY on `@vict/engine` and `js-yaml`. Never on runtime or language modules.

### What to extract

1. **Common validation logic.** `isConnectionValid()` and the `validateEdge()` / `validateGraph()` patterns appear in app-flow, pi-service, and layout with slight variations. Unify into shared functions that take type inventory + adjacency rules as parameters.

2. **Common parsing logic.** Each grammar has a parser that reads YAML into similar structures. Unify the parsing pattern so language modules share one parser, parameterized by their grammar.yaml.

3. **Type definitions.** `ParsedGrammar`, `ParsedBlueprint`, `ParsedPhonology` (or whatever each grammar calls its parsed output) — unify into shared types in `types.ts`.

4. **Boot data types.** `BootData`, `ParsedBlueprintData`, etc. — move from runtime to grammar (or to engine types if they're truly shared).

### What NOT to extract

- Language-specific processor logic (stays in lang-*)
- State management / data layers (stays in lang-*)
- Boot orchestration (stays in runtime)
- Handler registries (stays in lang-*)

### The LanguageModule interface

The grammar package must export a `LanguageModule` interface that all language modules implement. This is the contract between language modules and the runtime/engine.

```ts
interface LanguageModule {
  id: string;
  grammar: ParsedGrammar;
  processNode(node: EngineNode, payload: any, ctx: any): Promise<ProcessResult>;
  processError(node: EngineNode, error: any): Promise<ErrorResult>;
}
```

## How to verify

1. `cd /Users/YBRJ/Desktop/RZ/Vict/grammar && npm test` — grammar package tests pass
2. All existing tests still pass (engine, app-flow, pi-service, layout, runtime, gateway)
3. The grammar package can be imported from language modules (verify the import path works — don't migrate them yet)

Write results in `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/phase1-results.md`
Include: test counts, files created, what was extracted, what remains duplicated.
