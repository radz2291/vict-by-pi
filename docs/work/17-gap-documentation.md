# Phase 17 — Gap Documentation

Gaps discovered while building `@vict/lang-supabase` — the first real language module created using only the language creation guide, grammar.yaml reference files, and type definitions.

---

## GAP 1: app.yaml format is underdocumented

**What I was trying to do:** Create `test-lang-app/app.yaml` to boot a multi-language app.

**What was missing from the guide:**
- The creation guide says "cross-language connections are declared in `app.yaml`" but gives no example of an app.yaml file.
- The correct key is `grammars:` not `languages:`.
- Each grammar entry needs a `file:` field pointing to its grammar.yaml.
- Each blueprint entry needs a `grammar:` field (the grammar id) not `language:`.
- Every grammar in a multi-language app requires its own blueprint file (even if empty).
- Cross-connections use `cross-connections:` key at top level.
- The `file:` field resolves relative to the app directory with a fallback to `../{name}/grammar.yaml`.

**What I had to guess:** Every field in app.yaml. I got the key names wrong twice (`languages` → `grammars`, `language` → `grammar`), and didn't know each grammar needs a blueprint until the error message told me.

**Recommendation:** Add an `app.yaml` example section to the language creation guide showing the minimal multi-language app.yaml with cross-connections.

---

## GAP 2: Pre-existing type error in @vict/grammar

**What I was trying to do:** Compile `@vict/lang-supabase` with `npx tsc --noEmit`.

**What happened:** `grammar/src/validation/types.ts(179,5): error TS2322` — a `FieldShape.type` incompatibility where `string` is not assignable to the union type.

**Impact:** This is a pre-existing bug in `@vict/grammar` that blocks `tsc --noEmit` for any downstream package. Our module uses `skipLibCheck: true` in tsconfig.json to work around it, but this means type errors in our own code that reference grammar types won't be caught.

**Status:** ✅ Fixed. `ContractField.type` in `grammar/src/types.ts` now uses `FieldType` union type (`'string' | 'number' | 'boolean' | 'array' | 'object' | 'ref' | 'any'`) matching `FieldShape.type` in engine. Added `'any'` to both union types to support lang-supabase's `type: any` contract fields. `skipLibCheck: true` removed from all 8 tsconfig.json files. `GrammarPropertyDefinition.type` remains `string | undefined` as it serves a different purpose (composition hints, not contract shape validation).

---

## GAP 3: How `createLanguage()` factory is discovered is underspecified

**What I was trying to do:** Understand how the runtime CLI finds and imports our `createLanguage()` function.

**What was missing from the guide:** The guide says "every language exports a `createLanguage()` function matching the `LanguageFactory` interface" and "the runtime CLI discovers and calls this factory — no hardcoded names." But it doesn't explain:
- The resolution algorithm: first try `import(packageName)`, then fall back to `join(appDir, '..', pkgDirName, 'src', 'index.ts')`.
- The naming convention: `grammar.id` → `@vict/lang-{id}` unless overridden by `package:` in app.yaml.
- The known aliases: `'ara-app' → '@vict/lang-app'`, `'pi-chat' → '@vict/lang-ai'`.
- That the factory must be the named export `createLanguage`, not a default export.

**What I had to do:** Read `runtime/src/cli.ts` (which violates the "don't read source code" rule) to understand the discovery mechanism.

**Recommendation:** Add a "Module Discovery" section to the creation guide explaining the resolution algorithm, naming convention, and the import convention.

---

## GAP 4: Boot lifecycle piece re-feeding is ambiguous

**What I was trying to do:** Write integration tests for `SupabaseGrammar` that test `preBoot → boot → processNode`.

**What was missing from the guide:** The creation guide says `preBoot()` populates pieces for validation and `boot()` initializes with edge access, but it doesn't say that `boot()` **clears and reloads** pieces. If you pass `pieces: []` to `boot()`, the pieces populated by `preBoot()` are wiped.

**What actually happens in the runtime:** Both `preBoot()` and `boot()` receive the same `GrammarBootData` with pieces, flows, and effects. The runtime calls `boot()` with the same data as `preBoot()`. If your `boot()` clears pieces first (as the guide's example shows), you MUST re-add the pieces in `boot()`.

**My test initially failed because** I called `boot({ pieces: [], ... })` thinking it was just for edge setup, which cleared the pieces from `preBoot()`.

**Recommendation:** Add a note to the guide's `boot()` section: "The runtime passes the same GrammarBootData to both preBoot() and boot(). If your boot() clears state, re-populate from the data parameter."

---

## GAP 5: Cross-connection validation requires app.yaml updates

**What I was trying to do:** Add a wire from an ara-app `source` to a supabase `query` piece.

**What happened:** The server rejected the wire with "Cross-language connection not allowed: source (app) → query (supabase)". This was because the app.yaml didn't declare cross-connections.

**What was missing from the guide:** The guide says "cross-language connections are declared in `app.yaml` via `cross-connections`" but doesn't explain:
- That wires between types in different languages are **rejected** unless the specific type pair is listed in `cross-connections`.
- That you must restart the server after updating app.yaml's cross-connections.
- That cross-connections use the format `{from}: grammarId.type` (e.g., `app.source`).

**Recommendation:** Add a concrete cross-connection example showing the app.yaml syntax and the restart requirement.

---

## GAP 6: Optional dependencies and TypeScript

**What I was trying to do:** Use `@supabase/supabase-js` as an optional dependency with dynamic `import()`.

**What was missing from the guide:** No guidance on:
- How to handle optional native dependencies in a language module.
- The TypeScript `@ts-expect-error` pattern for dynamic imports of missing packages.
- Whether `optionalDependencies` in package.json is the right approach vs. just trying `import()` at runtime.
- How to design a mock/offline mode that lets users test composition without the real dependency.

**What I did:** Used dynamic `import('@supabase/supabase-js')` with a try/catch fallback to offline mode, plus `@ts-expect-error` for the TypeScript check. This works but I'm unsure if it's the "right" pattern for Vict language modules.

**Recommendation:** Add an "Optional Dependencies" section to the creation guide with the recommended pattern.

---

## Summary

| Gap | Severity | Type |
|---|---|---|
| 1. app.yaml format underdocumented | High — blocks first multi-language boot | Missing example |
| 2. Pre-existing grammar type error | ~~Medium — blocks tsc --noEmit~~ ✅ Fixed | Framework bug |
| 3. createLanguage() discovery underspecified | Medium — required reading runtime source | Missing algorithm docs |
| 4. Boot lifecycle piece re-feeding ambiguous | Medium — caused test failures | Ambiguous docs |
| 5. Cross-connection validation requires app.yaml | High — blocks first cross-language wire | Missing example |
| 6. Optional dependencies pattern | Low — worked around | Missing pattern |

---

## Evaluation Gaps (from Phase 17 eval)

Gaps discovered during the independent evaluation of `@vict/lang-supabase`.

---

## GAP 7: `language-validate` does not catch missing `name` field

**What the evaluator tried:** Validate a grammar with a missing `name` field on a type definition.
**Expected:** `valid: false` (per creation guide: "Missing name = parse error").
**Actual:** `valid: true`.

**Status:** ✅ Resolved. The independent evaluator confirmed that `language-validate` now correctly catches missing `name` fields and returns `valid: false` with error `"Type definition missing required \"name\" field"`. The fix was likely in an earlier grammar parser update that occurred between the builder's initial testing and the evaluator's re-test.

---

## GAP 8: `add-piece` CLI command doesn't support grammar-specific properties

**What the evaluator tried:** Add a query piece with `table=messages` via CLI.
**What happened:** `vict add-piece` has no `--property` flag. It can create the engine node but not set grammar-specific properties.

**Classification:** Framework limitation — live editing via CLI creates skeleton nodes that pass through without properties. The workaround is to edit the blueprint YAML and restart the server.

**Status:** ✅ Fixed. Added `--property key=value` (repeatable) and `--properties <json>` flags to `vict add-piece`. String values with JSON-like content are automatically parsed as JSON, supporting nested values like `--property filter='{"sender":{"neq":"alice"}}'`. Also updated `parseArgs` to support repeatable flags. The engine already supported properties on add-node operations — this was a CLI gap, not an engine gap.

**Example:**
```bash
vict add-piece my-query query --does "Fetch messages" --property table=messages --property select="id, text"
vict add-piece my-mutation mutation --does "Insert row" --properties '{"table":"logs","op":"insert"}'
```

---

## GAP 9: `test` endpoint side effects are not prevented

**What the evaluator tried:** Test a mutation piece via `vict test <id>`.
**Expected:** No side effects (response claims `sideEffects: false`).
**Actual:** Row was inserted into the real Supabase database.

**Classification:** Framework limitation — the `test` endpoint runs the processor in isolation (no wire routing, no downstream delivery) but cannot prevent external side effects. For Supabase mutations, the database write IS the processor's behavior. The `sideEffects: false` claim is misleading for any processor that makes external HTTP calls.

**Status:** ✅ Fixed. Replaced `sideEffects: false` (boolean) with `SideEffectsLevel` three-state enum: `'none'` | `'internal-only'` | `'full'`. Grammar types declare their side-effect level in grammar.yaml (`sideEffects: full` for external/mutation/storage types). The engine's `test()` resolves the level from the grammar schema. If a grammar doesn't declare side effects, the default is `'internal-only'` (honest safe default — assumes some state mutation rather than falsely claiming none). The `--property` and `--properties` flags also work with the new field.

**Changed types:** `TestResult.sideEffects` (engine), `OperatorTestResult.sideEffects` (agent), `GrammarTypeDefinition.sideEffects` (engine + grammar), `ContractFieldDefinition.type` (engine), `ContractField.type` (grammar), `FieldShape.type` (engine).

**Future improvement:** Add `dryRun: boolean` to processor context so languages can skip external calls during test.

---

## GAP-E8: Contract field descriptions silently dropped by framework

**What the evaluator tried:** Read the `count` field description via `vict language supabase`.
**Expected:** Description visible in the discovery surface.
**Actual:** Description was present in `grammar.yaml` but invisible — the framework's `ContractField` and `ContractFieldDefinition` types had no `description` field, so the parser silently dropped it.

**Classification:** Framework gap — fixed. Added `description?: string` to `ContractField` (grammar), `ContractFieldDefinition` (engine), `YamlContractField` (parser), and all runtime mapping sites.

**Status:** Fixed. Contract field descriptions now surface through `/language/:id` and the CLI discovery commands.

---

## Independent Evaluation Gaps (third eval)

Gaps discovered during the final independent evaluation of `@vict/lang-supabase` by a fresh agent.

---

## GAP-E1: `--yaml` flag expects inline content, not file path

**What the evaluator tried:** `vict language-validate --yaml ../lang-supabase/grammar.yaml`
**Expected:** Validate the file at that path.
**Actual:** `valid: false` — the flag takes inline YAML content, not a file path.

**Status:** ✅ Fixed. Updated CLI help text and error messages for both `vict language-validate --yaml` and `vict check --yaml` to clarify: takes inline YAML content, not a file path. Workaround: `--yaml "$(cat file.yaml)"`. Also documented in the language creation guide validation checklist.

**Affected files:** `agent/src/cli.ts`, `docs/spec/11-language-creation.md`

---

## GAP-E3: Grammar ID display name vs app.yaml id

**What the evaluator tried:** Understand the relationship between `grammars[].id` in app.yaml and the language name shown by `vict languages`.
**What happened:** Used `id: app` in app.yaml, but `vict languages` shows `"id": "ara-app"`. The displayed ID comes from `grammar.yaml`'s `name` field, not `app.yaml`'s `id` field. These are two different identifiers used for different purposes.

**Status:** ✅ Fixed. Clarified in the language creation guide (Section 11 keys table and module discovery algorithm) that `grammars[].id` is for wiring/module discovery, while `grammar.yaml`'s `name` is what `vict languages` displays.

**Affected files:** `docs/spec/11-language-creation.md`

---

## GAP-E4: Storage test requires pre-existing bucket

**What the evaluator tried:** Test storage upload/download against the real Supabase project.
**What happened:** The test project has no storage buckets. `list` returns empty data without error (bucket doesn't exist), but `upload` or `download` would fail.

**Classification:** Test environment setup, not a framework gap. The grammar.yaml guide documents storage operations clearly. A comprehensive storage test requires bucket provisioning in the Supabase project.

**Status:** No fix needed — test environment limitation.

---

## Summary (all gaps)

| Gap | Severity | Status | Type |
|---|---|---|---|
| 1. app.yaml format underdocumented | High | ✅ Fixed (guide Section 11) | Missing example |
| 2. Pre-existing grammar type error | Medium | ✅ Fixed | Framework bug |
| 3. createLanguage() discovery | Medium | ✅ Fixed (guide Section 8) | Missing algorithm docs |
| 4. Boot lifecycle piece re-feeding | Medium | ✅ Fixed (guide Section 8) | Ambiguous docs |
| 5. Cross-connection validation | High | ✅ Fixed (guide Sections 4 + 11) | Missing example |
| 6. Optional dependencies pattern | Low | ✅ Fixed (guide Section 8) | Missing pattern |
| 7. language-validate missing name | Medium | ✅ Resolved | Already works |
| 8. add-piece no properties | Medium | ✅ Fixed | Framework limitation |
| 9. test endpoint side effects | High | ✅ Fixed | Framework limitation |
| E1. --yaml inline content | Low | ✅ Fixed | CLI UX gap |
| E3. Grammar ID vs name | Low | ✅ Fixed | Documentation gap |
| E4. Storage test env | Low | No fix needed | Test environment |
| E8. Contract field descriptions | Low | ✅ Fixed | Framework gap |