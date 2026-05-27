# Phase 17.5 — Framework Gap Fixes: GAP 2, GAP 8, GAP 9

You are fixing three framework-level gaps in the Vict graph-execution framework. These gaps were discovered while building `@vict/lang-supabase`, the first third-party language module. All three affect every current and future language module.

**Read `AGENTS.md` at the project root first.** It contains the architecture overview, dependency graph, test commands, and rules.

---

## Project Structure

```
Vict/                    ← git repo: docs, specs, AGENTS.md
├── engine/              ← git repo: @vict/engine source + tests
├── grammar/             ← git repo: @vict/grammar source + tests
├── lang-app/            ← git repo: @vict/lang-app source + tests
├── lang-ai/             ← git repo: @vict/lang-ai source + tests
├── lang-space/          ← git repo: @vict/lang-space source + tests
├── lang-supabase/       ← git repo: @vict/lang-supabase source + tests
├── runtime/             ← git repo: @vict/runtime source + tests
├── agent/               ← git repo: @vict/agent source + tests
├── test-lang-app/       ← test multi-language app (lang-app + lang-supabase)
└── docs/
    └── spec/
        └── 17-gap-documentation.md  ← full gap descriptions
```

Each package has its own git repo. **Commit per package.** Changes to engine go in `engine/`, changes to agent go in `agent/`, docs go in the root repo.

---

## GAP 9: `test` endpoint claims `sideEffects: false` when external side effects occurred

### The Problem

The engine's `test()` endpoint runs a processor in isolation (no wire routing, no downstream delivery) and returns `sideEffects: false` in the response. But for processors that call external services (HTTP APIs, databases), the side effects are very real — a Supabase mutation insert WILL write a row to the real database during test.

The response is misleading. A consumer (agent or developer) sees `sideEffects: false` and trusts that nothing happened, when in fact a row was inserted/deleted in production.

### Where It Happens

1. **Engine test endpoint** — `engine/src/engine.ts`, the `test()` method. It calls the grammar's `processNode()` but skips wire routing. The response includes `sideEffects: false`.
2. **Runtime HTTP handler** — `runtime/src/http.ts`, the `POST /test/:id` route. It calls `engine.test()` and returns the response.
3. **Runtime app-instance** — `runtime/src/app-instance.ts`, may also have test-related methods.
4. **Agent CLI** — `agent/src/cli.ts`, the `vict test <id>` command. It reads and displays the `sideEffects` field.

### What to Investigate

- Read `engine/src/engine.ts` — find the `test()` method. Understand exactly what it does and doesn't prevent.
- Read `runtime/src/http.ts` — find the `/test/:id` handler. See how the response is built.
- Read `runtime/src/app-instance.ts` — check if test logic lives here too.
- Read `agent/src/cli.ts` — find how `vict test` displays the response.
- **Key question:** Can the engine know whether a processor made external calls? Or is it fundamentally impossible to detect?

### Possible Solutions

**Option A: Honest labeling.** Change `sideEffects: false` to `sideEffects: 'internal-only'`. This means "we prevented our own side effects (wire routing, state) but cannot speak for external services." Simple, honest, no architectural change.

**Option B: Three-state field.** Change `sideEffects` from boolean to enum: `'none'` (pure function, no side effects possible), `'internal-only'` (wires blocked but external calls uncontrolled), `'full'` (normal execution). Let the grammar declare which types have external side effects, so the test endpoint can report accurately.

**Option C: Dry-run flag.** Add a `dryRun` parameter to `processNode()` context. When `test()` calls the processor, it passes `dryRun: true`. Processors that make external calls can check this flag and skip the actual HTTP request, returning a mock response instead. This requires each language module to implement dry-run behavior, but gives full control.

### Constraints

- Must not break existing tests (engine 184, runtime 257, agent 277)
- Must not change the `GrammarDefinition` or `ProcessResult` interfaces without checking all language modules (engine, lang-app, lang-ai, lang-space, lang-supabase)
- The agent CLI must still display useful information after the change
- Backward compatible if possible — existing code that reads `sideEffects` should still work

### Verification

After fixing:
1. Run all test suites: engine, grammar, runtime, agent, lang-app, lang-supabase
2. Boot the test server: `cd Vict && npx tsx runtime/src/cli.ts ./test-lang-app --port=4321`
3. Create a test piece in the supabase blueprint that inserts a row
4. Run `vict test <id>` — verify the response no longer claims `sideEffects: false`
5. Check the database — verify no row was inserted (or if it was, the response honestly reports it)
6. Kill the server, reset blueprints

---

## GAP 2: Pre-existing type error in @vict/grammar blocks `tsc --noEmit`

### The Problem

`grammar/src/validation/types.ts` line 179 has a TypeScript error: `FieldShape.type` is declared as `string` but should be a union type matching what the rest of the code expects. This causes `tsc --noEmit` to fail for any downstream package that imports from `@vict/grammar`.

Every language module works around this with `skipLibCheck: true` in tsconfig.json, which means **real type errors in the language module's own code that reference grammar types are also silenced.**

### Where It Happens

1. **The broken type** — `grammar/src/validation/types.ts`, line ~179. `FieldShape.type` is `string` but should match the union type used elsewhere.
2. **Downstream impact** — every package that imports from `@vict/grammar` and runs `tsc --noEmit`:
   - `lang-app/tsconfig.json` — has `skipLibCheck: true`
   - `lang-ai/tsconfig.json` — has `skipLibCheck: true`
   - `lang-space/tsconfig.json` — has `skipLibCheck: true`
   - `lang-supabase/tsconfig.json` — has `skipLibCheck: true`
   - `runtime/tsconfig.json` — likely has it too
   - `agent/tsconfig.json` — likely has it too

### What to Investigate

- Read `grammar/src/validation/types.ts` — find the exact line. What is `FieldShape.type` declared as? What does the code actually assign to it?
- Search for the correct union type — it's likely defined elsewhere in the grammar package or in the parser. Look at how `ContractField.type` or similar fields are typed.
- Check `grammar/src/parsing/grammar-parser.ts` — what types does it assign to field type properties?
- Try `cd grammar && npx tsc --noEmit` to see the exact error.
- After fixing, try `cd lang-supabase && npx tsc --noEmit` with `skipLibCheck` removed to confirm the fix propagates.

### Possible Solution

Change `FieldShape.type` from `string` to the proper union type (likely something like `'string' | 'number' | 'boolean' | 'object' | 'array' | 'any'`). Then remove `skipLibCheck: true` from all downstream tsconfig.json files.

### Constraints

- **High blast radius.** The grammar package is imported by engine, runtime, agent, and all language modules. Run ALL test suites after the change:
  - `grammar`: 77 tests
  - `engine`: 184 tests
  - `runtime`: 257 tests
  - `agent`: 277 tests
  - `lang-app`: 175 tests
  - `lang-ai`: 28 tests
  - `lang-space`: 52 tests
  - `lang-supabase`: 76 tests
  - **Total: 1026+ tests**
- If removing `skipLibCheck` reveals OTHER pre-existing type errors, document them but don't fix them in this task — only fix the one in `FieldShape.type`.

### Verification

After fixing:
1. `cd grammar && npx tsc --noEmit` — must pass with zero errors
2. `cd lang-supabase && npx tsc --noEmit` (with `skipLibCheck` removed) — must pass
3. Run all 8 test suites — all must pass
4. If other `skipLibCheck` removals cause failures, document which packages still need it and why

---

## GAP 8: `add-piece` CLI doesn't support grammar-specific properties

### The Problem

The `vict add-piece` command creates a node in the engine graph but has no way to set grammar-specific properties. You can add a Supabase query piece, but you can't tell it which table to query. You can add an app function, but you can't set its handler. The piece exists but does nothing — it's a skeleton.

Right now, every configuration change requires editing the blueprint YAML and restarting the server. This breaks the live-editing workflow that the framework promises.

### Where It Happens

1. **Agent CLI** — `agent/src/cli.ts`, find the `add-piece` command handler. See what flags it currently supports.
2. **Engine edit API** — `engine/src/editor.ts`, the edit system that `add-piece` uses under the hood. Check if it supports setting properties on nodes.
3. **Runtime HTTP** — `runtime/src/http.ts`, the `POST /edit` endpoint that the CLI calls. Check if properties are passed through.
4. **Agent operator** — `agent/src/operator.ts`, the HTTP client that wraps all endpoints. Check how `add-piece` constructs the edit request.

### What to Investigate

- Read `agent/src/cli.ts` — find `add-piece`. What does the current implementation look like? What flags exist?
- Read `engine/src/editor.ts` — does the edit system already support setting properties on add-node operations? Or does it only set `id` and `type`?
- Read `engine/src/types.ts` — check the `EditOperation` type. Does `AddNode` include a `properties` field?
- Check if the HTTP `POST /edit` endpoint already accepts properties but the CLI just doesn't expose it.
- **Key question:** Is this just a CLI gap (the engine already supports it) or an engine gap (the edit system doesn't support properties)?

### Possible Solutions

**Option A: `--property` flag on `add-piece`.** Add `--property key=value` (repeatable) to the CLI. Pass properties through to the edit API. Simple if the engine already supports it.

```bash
vict add-piece my-query --type query --property table=messages --property select="id, text"
```

**Option B: `--properties` JSON flag.** Accept a JSON object for properties:

```bash
vict add-piece my-query --type query --properties '{"table":"messages","select":"id, text"}'
```

**Option C: Both.** `--property` for simple cases, `--properties` for complex/nested values.

### Constraints

- Must not break existing `add-piece` usage (without properties)
- Properties must survive server restart (persisted in the live graph, or written back to blueprint)
- Must work generically — not hardcoded to any specific language's property names
- Must handle nested values (e.g., Supabase `filter: { sender: { neq: "alice" } }`)

### Verification

After fixing:
1. Run all test suites (agent, engine, runtime at minimum)
2. Boot the test server: `cd Vict && npx tsx runtime/src/cli.ts ./test-lang-app --port=4321`
3. Test adding a piece with properties:
   ```bash
   cd agent && npx tsx src/cli.ts --port=4321 add-piece test-query --type query --property table=messages --property select="id, text"
   ```
4. Verify the piece appears in the graph with correct properties:
   ```bash
   npx tsx src/cli.ts --port=4321 graph
   ```
5. Verify the piece works:
   ```bash
   npx tsx src/cli.ts --port=4321 execute test-query --payload '{}'
   ```
6. Remove the test piece, reset blueprints, kill server

---

## Execution Order

**Fix GAP 2 first.** It's the safest — a type-only change with clear verification. Run the full test suite to confirm no regressions.

**Fix GAP 9 second.** It touches the engine's test method and the agent CLI response handling. Requires understanding the test flow end-to-end.

**Fix GAP 8 last.** It's the largest change — CLI flag addition, possibly engine edit API changes. The investigation might reveal it's already partially supported.

After all three are fixed:
1. Run the **complete test suite** across all 8 packages
2. Update `docs/spec/17-gap-documentation.md` — mark GAP 2, GAP 8, GAP 9 as fixed
3. Commit per package
4. Report any issues you couldn't fix (with clear documentation of what's needed)

---

## Test Commands Quick Reference

```bash
cd engine && npm test       # 184 tests
cd grammar && npm test      # 77 tests
cd lang-app && npm test     # 175 tests
cd lang-ai && npm test      # 28 tests
cd lang-space && npm test   # 52 tests
cd lang-supabase && npm test # 76 tests (npx vitest run)
cd runtime && npm test      # 257 tests
cd agent && npm test        # 277 tests
```

## Server Commands

```bash
# Start multi-language test server
cd /Users/YBRJ/Desktop/RZ/Vict && npx tsx runtime/src/cli.ts ./test-lang-app --port=4321

# Agent CLI commands
cd /Users/YBRJ/Desktop/RZ/Vict/agent && npx tsx src/cli.ts --port=4321 <command>

# Type check
cd <package> && npx tsc --noEmit
```

## Key Files to Read First

| Purpose | File |
|---|---|
| The shared vocabulary | `engine/src/types.ts` |
| Engine test method | `engine/src/engine.ts` (find `test()`) |
| Engine edit system | `engine/src/editor.ts` |
| Grammar validation types | `grammar/src/validation/types.ts` |
| Grammar parser | `grammar/src/parsing/grammar-parser.ts` |
| Runtime HTTP surface | `runtime/src/http.ts` |
| Runtime app-instance | `runtime/src/app-instance.ts` |
| Agent CLI | `agent/src/cli.ts` |
| Agent operator | `agent/src/operator.ts` |
| Gap documentation | `docs/spec/17-gap-documentation.md` |
| Framework principles | `docs/spec/02-principles.md` |
