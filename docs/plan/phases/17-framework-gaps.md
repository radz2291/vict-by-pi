# Fix three framework gaps in Vict

You are working on Vict, a graph-execution framework. The project is a monorepo where each package has its own git repo. Read `AGENTS.md` at the project root first for architecture, rules, and test commands.

Three framework gaps were discovered while building `@vict/lang-supabase` (the first third-party language module). All three affect every current and future language module. Your job is to investigate each one, find the right fix, implement it, test it, and commit per package.

---

## Gap 1 (easiest, do first): `tsc --noEmit` is broken for every language module

**What happened:** There's a type error in `grammar/src/validation/types.ts` around line 179. `FieldShape.type` is declared as `string` but should be a union type. This makes `npx tsc --noEmit` fail for every package that imports `@vict/grammar`.

**The workaround everyone uses:** `skipLibCheck: true` in tsconfig.json. This silences the grammar error but also silences real type errors in each language module's own code.

**Your task:**
1. Read `grammar/src/validation/types.ts` — find the exact broken line
2. Read `grammar/src/parsing/grammar-parser.ts` — find what types are actually assigned to field type properties
3. Fix `FieldShape.type` to use the correct union type
4. Remove `skipLibCheck: true` from all downstream tsconfig.json files (lang-app, lang-ai, lang-space, lang-supabase, runtime, agent)
5. Run `npx tsc --noEmit` in each package — confirm zero errors
6. Run all test suites (1026+ tests total). All must pass.

**Blast radius:** Grammar is imported by everything. Run ALL 8 test suites after the fix. If removing `skipLibCheck` reveals OTHER pre-existing type errors, document them but only fix the `FieldShape.type` one in this task.

---

## Gap 2 (medium): The test endpoint lies about side effects

**What happened:** When you run `vict test <piece-id>`, the engine runs the processor in isolation and returns `sideEffects: false`. But for processors that call external services (databases, APIs), the side effects are real — a Supabase mutation WILL insert a row into the real database during test.

The response says "nothing happened" when something did happen. This is a safety hazard for every language that talks to external services.

**Your task:**
1. Read `engine/src/engine.ts` — find the `test()` method. Understand what it does and doesn't prevent.
2. Read `runtime/src/http.ts` — find the `POST /test/:id` handler. See how the response is built.
3. Read `runtime/src/app-instance.ts` — check if test logic lives here too.
4. Read `agent/src/cli.ts` — find how `vict test` displays the response.
5. Decide on the fix. Options:
   - **Simplest:** Change `sideEffects: false` to `sideEffects: 'internal-only'` everywhere. Honest, no architectural change.
   - **Better:** Three-state enum: `'none'`, `'internal-only'`, `'full'`. Grammar can declare which types have external side effects.
   - **Best but more work:** Add `dryRun` to processor context so languages can skip external calls during test.
6. Implement the fix.
7. Update the agent CLI to display the new field correctly.
8. Run engine, runtime, and agent tests (718+ tests). All must pass.
9. Boot the test server and verify the fix works end-to-end:
   ```
   cd Vict && npx tsx runtime/src/cli.ts ./test-lang-app --port=4321
   cd agent && npx tsx src/cli.ts --port=4321 test <some-piece>
   ```
10. Kill the server when done.

**Constraint:** If you change `GrammarDefinition` or `ProcessResult` interfaces, check all 5 language modules for compatibility.

---

## Gap 3 (largest, do last): `add-piece` creates useless skeleton nodes

**What happened:** `vict add-piece my-query --type query` creates a node but has no way to set properties like `table=messages`. The piece exists but does nothing — you have to edit the blueprint YAML and restart the server.

**Your task:**
1. Read `agent/src/cli.ts` — find the `add-piece` command. What flags does it currently support?
2. Read `agent/src/operator.ts` — how does it construct the edit request?
3. Read `engine/src/editor.ts` — does the edit system already support setting properties on add-node operations?
4. Read `engine/src/types.ts` — check the `EditOperation` type. Does `AddNode` include a `properties` field?
5. **Key question:** Is this just a CLI gap (the engine already supports it) or an engine gap (the edit system doesn't support properties)?
6. Decide on the fix. Add a `--property key=value` flag (repeatable) or `--properties` JSON flag, or both:
   ```bash
   vict add-piece my-query --type query --property table=messages --property select="id, text"
   ```
7. Make sure it handles nested values (e.g. `filter: { sender: { neq: "alice" } }`).
8. Run agent and engine tests. All must pass.
9. Boot the test server and verify:
   ```bash
   cd Vict && npx tsx runtime/src/cli.ts ./test-lang-app --port=4321
   cd agent && npx tsx src/cli.ts --port=4321 add-piece test-q --type query --property table=messages
   npx tsx src/cli.ts --port=4321 graph   # should show test-q with table=messages
   ```
10. Remove the test piece, reset blueprints, kill server.

---

## When you're done

1. Run the **complete test suite** across all 8 packages:
   ```
   cd engine && npm test       # 184
   cd grammar && npm test      # 77
   cd lang-app && npm test     # 175
   cd lang-ai && npm test      # 28
   cd lang-space && npm test   # 52
   cd lang-supabase && npm test # 76
   cd runtime && npm test      # 257
   cd agent && npm test        # 277
   ```
2. Update `docs/spec/17-gap-documentation.md` — mark GAP 2, GAP 8, GAP 9 as fixed with what you did.
3. **Commit per package** — engine changes go in `engine/`, agent changes go in `agent/`, docs go in the root repo.
4. Report anything you couldn't fix with clear documentation of what's needed.
