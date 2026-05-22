# Phase 10 — Clean Up

## Before you start

1. Verify all 9 phases are complete. Every package builds. Every test passes.
   ```bash
   cd /Users/YBRJ/Desktop/RZ/Vict/engine && npm test
   cd /Users/YBRJ/Desktop/RZ/Vict/grammar && npm test
   cd /Users/YBRJ/Desktop/RZ/Vict/lang-app && npm test
   cd /Users/YBRJ/Desktop/RZ/Vict/lang-ai && npm test
   cd /Users/YBRJ/Desktop/RZ/Vict/lang-space && npm test
   cd /Users/YBRJ/Desktop/RZ/Vict/runtime && npm test
   cd /Users/YBRJ/Desktop/RZ/Vict/agent && npm test
   ```
   All must pass.

2. READ the migration map for the DELETE list:
   `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/08-MIGRATION-MAP.md`

## Purpose

Every phase before this built new things. This phase removes everything that is no longer needed. No legacy support. No backward compatibility. No migration shims. The new Vict is clean.

## Step 1: Delete ara-studio

ara-studio is a demo app built on the old architecture. It imports `createAppFlowEntry`, `createLayoutEntry`, `bootMulti` — all dead APIs. It references `@vict/app-flow`, `@vict/layout`, `@vict/runtime` by old names. It uses the old `fusion.pool` blueprint format.

Delete it entirely. It will be rebuilt later using the new template model (app.yaml + blueprint.yaml + handlers/). The framework should not carry a demo app that teaches the old API.

```
DELETE  ara-studio/              → entire directory
```

## Step 2: Delete dead files from existing packages

These files were replaced by rewrites or moved to @vict/grammar. Delete them.

### lang-app (was app-flow)

```
DELETE  lang-app/src/grammar.ts              → replaced by module.ts (Phase 1)
DELETE  lang-app/src/boot-factory.ts          → boot factories eliminated (Phase 8)
DELETE  lang-app/src/parser.ts                → moved to @vict/grammar (Phase 1)
DELETE  lang-app/src/validators.ts            → moved to @vict/grammar (Phase 1)
DELETE  lang-app/src/blueprint-validators.ts   → moved to @vict/grammar (Phase 1)
DELETE  lang-app/src/processors/input.ts       → replaced by source.ts (Phase 2)
DELETE  lang-app/src/processors/output.ts      → replaced by sink.ts (Phase 2)
DELETE  lang-app/src/processors/data.ts        → replaced by store.ts (Phase 2)
DELETE  lang-app/tests/grammar.test.ts         → replaced by module.test.ts (Phase 1)
DELETE  lang-app/tests/validators.test.ts      → moved to @vict/grammar (Phase 1)
DELETE  lang-app/tests/blueprint-parse.test.ts → moved to @vict/grammar (Phase 1)
DELETE  lang-app/tests/blueprint-validators.test.ts → moved to @vict/grammar (Phase 1)
DELETE  lang-app/tests/grammar-parse.test.ts   → moved to @vict/grammar (Phase 1)
DELETE  lang-app/tests/module-parse.test.ts    → moved to @vict/grammar (Phase 1)
DELETE  lang-app/tests/parser-integration.test.ts → moved to @vict/grammar (Phase 1)
DELETE  lang-app/tests/data-layer.test.ts      → replaced by state.test.ts (Phase 1)
```

### lang-ai (was pi-service)

```
DELETE  lang-ai/src/validators.ts             → moved to @vict/grammar (Phase 1)
DELETE  lang-ai/src/parser.ts                 → moved to @vict/grammar (Phase 1)
DELETE  lang-ai/src/boot-factory.ts           → boot factories eliminated (Phase 8)
DELETE  lang-ai/serve.ts                      → moved to @vict/runtime CLI (Phase 8)
DELETE  lang-ai/pi-chat.yaml                  → sample blueprint, not a package file
DELETE  lang-ai/demos/                        → entire demos directory
```

### lang-space (was layout)

```
DELETE  lang-space/src/boot-factory.ts        → boot factories eliminated (Phase 8)
DELETE  lang-space/tests/boot-factory.test.ts → tests dead code
```

### runtime

```
DELETE  runtime/src/app-parser.ts             → moved to @vict/grammar (Phase 1)
DELETE  runtime/src/combined-grammar.ts       → split into 3 dispatchers (Phase 8)
DELETE  runtime/tests/app-parser.test.ts      → moved to @vict/grammar (Phase 1)
DELETE  runtime/tests/combined-grammar.test.ts → replaced by 3 dispatcher tests (Phase 8)
```

### engine

```
DELETE  engine/src/grammar-slot.ts            → replaced by plug system (Phase 7)
DELETE  engine/tests/grammar-slot.test.ts     → replaced by plug tests (Phase 7)
```

## Step 3: Delete the gateway package entirely

The gateway package no longer exists. Its code lives in `@vict/runtime/src/http.ts` and `@vict/runtime/src/cli.ts`.

```
DELETE  gateway/                              → entire directory
```

Remove gateway from any dependency references:
- Any `file:../gateway` references in any package.json → remove
- Any `@vict/gateway` imports → remove

## Step 4: Rename packages

Rename directories and package.json names to match v4-B:

| Old directory | Old package name | New directory | New package name |
|---|---|---|---|
| `app-flow/` | `@vict/app-flow` | `lang-app/` | `@vict/lang-app` |
| `pi-service/` | `@vict/pi-service` | `lang-ai/` | `@vict/lang-ai` |
| `layout/` | `@vict/layout` | `lang-space/` | `@vict/lang-space` |

For each renamed package:
1. Rename the directory: `mv app-flow lang-app`
2. Update `package.json` `"name"` field
3. Update all `file:../app-flow` references in other packages to `file:../lang-app`
4. Run `npm install` in the renamed package
5. Run `npm test` in the renamed package

## Step 5: Rewrite test YAML to v4-B format

The current test files embed blueprint YAML strings in the OLD `fusion.pool` format:

```yaml
# OLD — inside test files everywhere
app:
  name: Test
grammar: test-app-flow
fusion:
  pool:
    - id: tap
      type: input
  flows:
    - name: Main
      connections:
        - from: tap
          to: process
          carries: x
```

The v4-B format is flat:

```yaml
# NEW — what every test must use
pieces:
  - id: tap
    type: source
    does: Tap button
flows:
  - name: main
    connections:
      - { from: tap, to: process, carries: raw-input }
effects: []
```

Search every test file for `fusion:` and `pool:`. Rewrite every embedded YAML string to the new format. This is not optional — the old parser is deleted. Tests that embed old-format YAML will fail at runtime.

```bash
# Find every test that needs rewriting
grep -rn "fusion:" --include="*.test.ts" | grep -v node_modules
grep -rn "pool:" --include="*.test.ts" | grep -v node_modules
```

Key differences to apply:
- `fusion.pool` → top-level `pieces`
- `fusion.flows` → top-level `flows`
- `app:` block → remove (app metadata lives in app.yaml, not blueprint.yaml)
- `grammar:` field → remove (grammar is declared in app.yaml)
- Type names already renamed by Phase 2 (`input`→`source`, etc.)

## Step 6: Rewrite integration tests

Several integration tests test the old boot surface. Rewrite them to use the new boot API.

**Old pattern (DEAD):**
```ts
import { createAppFlowEntry } from '@vict/app-flow';
import { boot } from '@vict/runtime';
const entry = createAppFlowEntry({ grammarYaml, blueprintYaml, handlers });
const app = await boot({ grammar: entry.grammar, parsedBlueprint: entry.parsedBlueprint });
```

**New pattern:**
```ts
import { boot } from '@vict/runtime';
// boot() now reads app.yaml and discovers language modules
// For tests, construct the LanguageModule directly and pass to boot
```

Check these test files specifically:
- `lang-app/tests/full-stack.test.ts` — uses old boot surface
- `lang-ai/tests/gateway-integration.test.ts` — imports `@vict/gateway` (DELETED)
- `runtime/tests/runtime.test.ts` — uses old boot config
- `runtime/tests/multi-runtime.test.ts` — uses old `bootMulti()` with factory entries

Each must be rewritten to use the new boot API from Phase 8.

## Step 7: Clean up package.json dependencies

Every package must have a clean dependency graph matching v4-B. No leftover references.

### Verify each package.json

**`engine/package.json`**
```json
{
  "dependencies": {}
}
```
Zero dependencies. Must not have js-yaml, must not have any @vict/*.

**`grammar/package.json`**
```json
{
  "dependencies": {
    "@vict/engine": "file:../engine",
    "js-yaml": "^4.1.0"
  }
}
```
Only engine + js-yaml. No runtime, no language modules.

**`lang-app/package.json`**
```json
{
  "dependencies": {
    "@vict/engine": "file:../engine",
    "@vict/grammar": "file:../grammar"
  }
}
```
Only engine + grammar. No js-yaml (grammar handles YAML). No runtime. No other language modules.

**`lang-ai/package.json`**
```json
{
  "dependencies": {
    "@vict/engine": "file:../engine",
    "@vict/grammar": "file:../grammar",
    "@earendil-works/pi-coding-agent": "^0.74.0"
  }
}
```
Only engine + grammar + Pi SDK. No runtime. No gateway. No js-yaml.

**`lang-space/package.json`**
```json
{
  "dependencies": {
    "@vict/engine": "file:../engine",
    "@vict/grammar": "file:../grammar",
    "js-yaml": "^4.1.0"
  }
}
```
Engine + grammar + js-yaml (layout has its own unique YAML format). No runtime.

**`runtime/package.json`**
```json
{
  "dependencies": {
    "@vict/engine": "file:../engine",
    "@vict/grammar": "file:../grammar"
  }
}
```
Engine + grammar only. No js-yaml (grammar handles YAML). No language module deps (discovers at boot). No gateway reference.

**`agent/package.json`**
```json
{
  "dependencies": {
    "@vict/engine": "file:../engine",
    "@vict/grammar": "file:../grammar"
  }
}
```
Engine + grammar only. No runtime. No language modules.

### Remove dead devDependencies

Any `devDependencies` referencing deleted or renamed packages must be updated:
- `@vict/app-flow` → `@vict/lang-app`
- `@vict/gateway` → remove entirely
- `@vict/runtime` in lang-ai → remove (upward dependency violation fixed)
- `@types/js-yaml` in lang-space → keep only if lang-space still uses js-yaml directly

## Step 8: Clean up imports

Search for any remaining imports from dead modules:

```bash
# Must return nothing
grep -rn "from '@vict/gateway'" --include="*.ts" | grep -v node_modules
grep -rn "from '../../gateway" --include="*.ts" | grep -v node_modules
grep -rn "from '@vict/app-flow'" --include="*.ts" | grep -v node_modules
grep -rn "from '@vict/pi-service'" --include="*.ts" | grep -v node_modules
grep -rn "from '@vict/layout'" --include="*.ts" | grep -v node_modules
grep -rn "from '../../cli/" --include="*.ts" | grep -v node_modules
grep -rn "GrammarDefinition" --include="*.ts" | grep -v node_modules | grep -v "v4-B"
grep -rn "GrammarSlot" --include="*.ts" | grep -v node_modules
grep -rn "grammar-slot" --include="*.ts" | grep -v node_modules
grep -rn "boot-factory" --include="*.ts" | grep -v node_modules
grep -rn "createAppFlowEntry" --include="*.ts" | grep -v node_modules
grep -rn "createPiServiceEntry" --include="*.ts" | grep -v node_modules
grep -rn "createLayoutEntry" --include="*.ts" | grep -v node_modules
grep -rn "BootableGrammar" --include="*.ts" | grep -v node_modules
grep -rn "GrammarBootData" --include="*.ts" | grep -v node_modules
```

Every one of these must return zero results. If any hits remain, fix them.

Also search for v4-B violating imports:

```bash
# Language modules must NOT import runtime (upward dependency)
grep -rn "from '@vict/runtime'" lang-app/src/ lang-ai/src/ lang-space/src/ --include="*.ts"
# Must return nothing

# Language modules must NOT import each other (sideways dependency)
grep -rn "from '@vict/lang-app'" lang-ai/src/ lang-space/src/ --include="*.ts"
grep -rn "from '@vict/lang-ai'" lang-app/src/ lang-space/src/ --include="*.ts"
grep -rn "from '@vict/lang-space'" lang-app/src/ lang-ai/src/ --include="*.ts"
# Must return nothing
```

## Step 9: Final directory structure verification

The final structure must be:

```
Vict/
  engine/           ← @vict/engine
  grammar/          ← @vict/grammar
  lang-app/         ← @vict/lang-app
  lang-ai/          ← @vict/lang-ai
  lang-space/       ← @vict/lang-space
  runtime/          ← @vict/runtime
  agent/            ← @vict/agent
  docs/             ← design docs
  AGENTS.md
  PRINCIPLES.md
```

These directories must NOT exist:
```
  gateway/          ← DELETED
  app-flow/         ← RENAMED to lang-app
  pi-service/       ← RENAMED to lang-ai
  layout/           ← RENAMED to lang-space
  ara-studio/       ← DELETED
  cli/              ← never existed, but verify
```

## Step 10: Full test run

Run every package's tests. Record final counts.

```bash
cd engine && npm test
cd grammar && npm test
cd lang-app && npm test
cd lang-ai && npm test
cd lang-space && npm test
cd runtime && npm test
cd agent && npm test
```

All must pass. Zero failures. Zero skipped.

## Step 11: Update AGENTS.md and PRINCIPLES.md

Update the root project docs to reflect the new architecture:

### AGENTS.md changes
- Package names: `@vict/app-flow` → `@vict/lang-app`, etc.
- Directory map: `app-flow/` → `lang-app/`, etc.
- Dependency graph: update to reflect new package names and @vict/grammar
- Remove all references to `@vict/gateway`, `boot-factory`, `GrammarDefinition`, `BootableGrammar`
- Remove ara-studio from directory map
- Add `@vict/grammar` and `@vict/agent` to the architecture section
- Update test counts
- Update the "Read These First" table to reflect new file names and paths

### PRINCIPLES.md changes
- Update package references
- Add new principles: contracts, behaviors, delivery modes, error wires, live editing
- Remove principles that no longer apply (grammar-slot single-plug pattern, boot factories)
- Add the LanguageModule contract

## Step 12: Commit

Commit each package separately (they have independent git repos):

```bash
cd engine && git add -A && git commit -m "v4-B: clean up — remove GrammarSlot, add plug system"
cd grammar && git add -A && git commit -m "v4-B: initial package — validation + parsing extracted from language modules"
cd lang-app && git add -A && git commit -m "v4-B: rename from app-flow, rewrite module/processors, add behaviors/contracts"
cd lang-ai && git add -A && git commit -m "v4-B: rename from pi-service, remove duplicate validation/parsing"
cd lang-space && git add -A && git commit -m "v4-B: rename from layout, remove boot factory"
cd runtime && git add -A && git commit -m "v4-B: absorb gateway, boot from app.yaml, new HTTP surface"
cd agent && git add -A && git commit -m "v4-B: initial package — briefing + trace + protocols"
cd Vict && git add -A && git commit -m "v4-B: final clean up — delete ara-studio, update docs"
```

## What NOT to do

- Do NOT keep old files "just in case" — the git history has them
- Do NOT add backward compatibility shims — v4-B is a clean break
- Do NOT keep the old package names as aliases — rename means rename
- Do NOT leave TODO comments for "future cleanup" — this IS the cleanup
- Do NOT skip the import search (Step 8) — a single stale import will cause runtime failures
- Do NOT skip the test YAML rewrite (Step 5) — the old parser is deleted, old-format YAML will crash

## How to verify

After all steps:

```bash
# Zero dead imports
grep -rn "@vict/gateway\|@vict/app-flow\|@vict/pi-service\|@vict/layout" --include="*.ts" | grep -v node_modules | grep -v docs
# Must return nothing

# Zero old-format YAML in tests
grep -rn "fusion:" --include="*.test.ts" | grep -v node_modules
# Must return nothing

# Zero dead directories
for d in gateway app-flow pi-service layout ara-studio; do
  ls /Users/YBRJ/Desktop/RZ/Vict/$d/ 2>/dev/null && echo "FAIL: $d still exists" || echo "OK: $d gone"
done

# All tests pass
cd engine && npm test && cd ../grammar && npm test && cd ../lang-app && npm test && cd ../lang-ai && npm test && cd ../lang-space && npm test && cd ../runtime && npm test && cd ../agent && npm test
```

Write results in `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/phase10-results.md`
Include: final test counts per package, final dependency graph, files deleted, files renamed, commit hashes.
