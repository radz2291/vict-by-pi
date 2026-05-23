# Spec Audit + Playbook Update — Surgical

## What you're doing

Two tasks:

1. **Audit specs 01-06** — read each, compare against current code, fix what's stale
2. **Update specs 07-08** — add playbook methods/commands that don't exist yet in the specs

## Rules

- Specs are source of truth WHEN they match the code. When they disagree, code wins.
- Do NOT change code. Only change documentation.
- Do NOT add aspirational content — only document what actually exists.
- Each spec must stand alone — an agent reading only that spec can use the feature.

## Where files are

```
docs/spec/
  01-proposal.md        ← audit this
  02-principles.md      ← audit this
  03-architecture.md    ← audit this (directory map likely stale)
  04-agent.md           ← audit this (missing operator, CLI, playbooks)
  05-gateway.md         ← audit this (missing endpoints)
  06-templates.md       ← audit this

Source code to compare against:
  agent/src/operator.ts      ← source of truth for operator API
  agent/src/cli.ts            ← source of truth for CLI commands
  agent/src/types.ts          ← type definitions
  agent/src/briefing.ts       ← existing feature
  agent/src/trace.ts          ← existing feature
  agent/src/protocols.ts      ← existing feature
  runtime/src/http.ts         ← source of truth for HTTP endpoints
  runtime/src/playbook-loader.ts  ← playbook loading
  lang-app/playbooks/*.yaml  ← playbook content
```

---

## Task 1: Audit Specs 01-06

Read each spec file. Then compare against the actual code. Fix any divergence.

### 01-proposal.md

Quick read. Vision document. Check if anything proposed was NOT built, or anything built was NOT proposed.

### 02-principles.md

Quick read. Principles shouldn't have changed. Verify the engine still has zero dependencies, language modules still don't import from each other.

### 03-architecture.md

**Most likely to be stale.** Run:

```bash
find engine/src -name "*.ts" | sort
find grammar/src -name "*.ts" | sort
find lang-app/src -name "*.ts" | sort
find lang-ai/src -name "*.ts" | sort
find lang-space/src -name "*.ts" | sort
find runtime/src -name "*.ts" | sort
find agent/src -name "*.ts" | sort
```

Compare the directory map in the spec against actual files. Known gaps:
- The spec says `agent/` has: `briefing.ts, trace.ts, protocols.ts, types.ts, index.ts`
- Reality: also has `operator.ts`, `cli.ts`, `healer.ts`
- `lang-app/` now has `playbooks/` directory with YAML files
- `runtime/` may have new files (playbook-loader.ts, multi-runtime.ts, etc.)

### 04-agent.md

**Second most likely to be stale.** Read `agent/src/operator.ts` and `agent/src/cli.ts` carefully and verify that 04-agent.md accurately describes:
- The package structure (does it list operator.ts and cli.ts?)
- The CLI surface (does it list all 20+ commands including playbooks?)
- The operator API (does it list all methods including playbooks?)

### 05-gateway.md

Read `runtime/src/http.ts` and compare endpoints. Known gaps to check:
- Playbook endpoints: GET /playbooks, GET /playbooks/:name
- Check if POST /restart is implemented
- Check CLI command surface: is it `npx tsx runtime/src/cli.ts` or `npx vict`?
- Check /edit request format against what operator.ts sends
- Check /state response shape against OperatorAppState type

### 06-templates.md

Quick read. Blueprint format shouldn't have changed much. Verify the YAML format matches what the parser actually accepts.

### How to edit

- Surgical edits only. Don't rewrite files from scratch.
- For each change, add a brief comment noting what changed:
  ```
  <!-- Updated: added operator.ts and cli.ts to directory map -->
  ```
- Remove these comments before committing.

---

## Task 2: Update Specs 07-08

### What's missing

Both specs were written before Phase 13 (playbooks) and Phase 13 fixes. They're missing:

**07-operator.md missing:**
- `playbooks()` method — returns playbook catalog
- `playbook(name)` method — returns single playbook entry
- `playbookWithVariant(name, variant)` method — returns merged playbook with variant
- `buildPlan(plan)` method — builds graph from a plan
- Playbook-related types: `PlaybookCatalog`, `PlaybookEntry`, `PlaybookGraph`, `PlaybookPiece`, `PlaybookWire`, `PlaybookVariant`, `PlaybookVariantChange`, `GraphPlan`, `BuildPlanResult`
- The `behavior.fields ?? {}` null guard (applies to `toEngineBatch`)

**08-cli.md missing:**
- `playbooks` command — lists playbook catalog
- `playbook <name>` command — reads a playbook entry, `--variant` flag
- `build-plan` command — builds graph from JSON plan
- `--format compact` table view for playbooks
- Composition hints in playbooks output
- `stores` and `pieces` commands (may already be in 08, verify)
- `--cascade` flag on `remove-piece`
- Write behavior warning on `add-wire`

### How to update

Read the current specs, then read the source code. Add the missing methods/commands in the same style as existing entries:

For 07-operator.md: Add each method under a `## Playbook methods` section, following the same format as existing methods (signature, parameters, returns, examples).

For 08-cli.md: Add each command under the existing command reference, following the same format (syntax, maps to, flags, output, examples).

**Key detail for playbook types** — read `agent/src/types.ts` starting from the `Playbook Types` section. The types are:

```ts
PlaybookCatalogEntry
PlaybookEntry
PlaybookGraph
PlaybookPiece
PlaybookWire
PlaybookVariant
PlaybookVariantChange
PlaybookCatalog
GraphPlan
BuildPlanResult
```

Document these in the Type Definitions section of 07-operator.md.

**Key detail for build-plan** — the method:
1. Validates `sourcePlaybook` if provided (error if not found)
2. Converts `plan.pieces` and `plan.wires` into an edit batch
3. Applies the batch via `edit()`
4. Returns piece and wire results with success/error status
5. Returns `{ errors: ["Source playbook not found"] }` if source playbook doesn't exist

**Key detail for playbookWithVariant** — the method:
1. Fetches the playbook
2. Finds the variant by name
3. Applies variant changes (removes and adds) to produce a merged graph
4. Returns the merged entry with `variantApplied` field

**Key detail for playbooks catalog** — the HTTP endpoint returns `{ patterns: [...], composition: [...] }` where composition is an array of `{ combine, when, hint }` objects. The CLI displays this in compact mode.

### Playbook YAML structure

Read the playbook YAML files to document the structure accurately:

```bash
cat lang-app/playbooks/data-flow.yaml
cat lang-app/playbooks/control-flow.yaml
cat lang-app/playbooks/error-handling.yaml
```

Each playbook entry has:
- `name` — unique identifier
- `tags` — for categorization and search
- `when` — when to use this pattern
- `reasoning` — the decision tree (authored, not generated)
- `graph` — base structure with `${variables}`
- `choices` — what the agent needs to decide (list of strings)
- `variants` — named modifications with `when`, `changes` (add/remove pieces/wires)

### Update the "Planned Additions" section in 08-cli.md

The current spec lists future commands. Update to reflect reality:

- Phase 13 (DONE): `playbooks`, `playbook`, `build-plan` — these now exist
- Phase 14 (NEXT): `diagnose`, `heal` — still planned
- Phase 16 (FUTURE): `build`, `debug`, `iterate` — still planned

---

## Verification

After completing both tasks:

1. **File count**: `docs/spec/` should still have 8 files
2. **No code changes**: `git diff --stat` should show only docs/spec/ changes
3. **No broken references**: Verify AGENTS.md paths still work
4. **Commit**:
```bash
cd /Users/YBRJ/Desktop/RZ/Vict/docs/spec
git add .
git commit -m "Audit specs 01-06 + update 07-08 with playbook methods/commands

01-06: surgical updates where code outgrew spec
07: added playbook methods, types, buildPlan, playbookWithVariant
08: added playbooks, playbook, build-plan commands, compact output, composition hints"
```