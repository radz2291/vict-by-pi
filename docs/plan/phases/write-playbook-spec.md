# Spec 09 — Playbook Specification

You are writing `docs/spec/09-playbook.md` — the authoritative specification for the Vict playbook system. Phase 13 passed evaluation (5/5 features, 0 source reads). The playbook system is built and working. This spec documents what exists.

## What You're Doing

Writing a new file: `docs/spec/09-playbook.md`. Follow the style of existing specs in `docs/spec/` (read `07-operator.md` or `08-cli.md` for format reference). The spec must be self-contained — an agent reading only this file can use playbooks effectively.

## Source of Truth

Read these files to understand the playbook system:

1. **`agent/src/types.ts`** (lines 190-275) — All playbook types: `PlaybookCatalogEntry`, `PlaybookEntry`, `PlaybookGraph`, `PlaybookPiece`, `PlaybookWire`, `PlaybookVariant`, `PlaybookVariantChange`, `PlaybookCatalog`, `GraphPlan`, `BuildPlanResult`
2. **`agent/src/operator.ts`** (lines 278-420) — Playbook methods: `playbooks()`, `playbook(name)`, `playbookWithVariant(name, variantName)`, `buildPlan(plan)`
3. **`agent/src/cli.ts`** — CLI commands: `playbooks`, `playbook <name>`, `build-plan --plan <json>`
4. **`runtime/src/playbook-loader.ts`** — Playbook loading: `loadPlaybooks(dirs)`, `PlaybookStore`, `COMPOSITION_GUIDE`, `CompositionHint`
5. **`runtime/src/http.ts`** — HTTP endpoints: `GET /playbooks`, `GET /playbooks/:name`
6. **`lang-app/playbooks/data-flow.yaml`** — 4 playbook entries (search-with-external-api, store-then-read, passthrough-pipeline, send-notification)
7. **`lang-app/playbooks/control-flow.yaml`** — 2 playbook entries (human-approval, parallel-processing)
8. **`lang-app/playbooks/error-handling.yaml`** — 2 playbook entries (error-to-external-service, error-to-local-store)

Read ALL of these files completely before writing the spec.

## Structure the Spec Like This

```
# @vict/lang-app — Playbooks

## Why This Exists
  (What problem do playbooks solve? Why not just let agents build graphs from scratch?)

## The Model
  (A playbook is a reasoning package: when to use it, how to reason about it,
   the graph structure, what the agent must decide, and optional variants)
  (Key insight: playbooks are YAML DATA, not code, not templates. The agent
   reads them, fills in ${variables}, and calls buildPlan to apply)

## Playbook Structure
  (The YAML format: name, tags, when, reasoning, graph, choices, variants)
  (Each field documented with purpose and format)
  (${variables} — how they work, who resolves them)
  (Graph format: pieces + wires, using ${variables} for IDs)

## Variants
  (What variants are: named modifications to the base graph)
  (Variant changes: remove pieces/wires, add pieces/wires)
  (Variant merging at read time via playbookWithVariant)
  (The agent resolves ${variables} AFTER variant merge)

## Composition Guide
  (How playbooks combine: composition hints returned with the catalog)
  (COMPOSITION_GUIDE structure: combine, when, hint)
  (Examples of composed patterns)

## Built-In Playbooks
  (Brief reference of all 8 playbooks with their variants:
    data-flow: search-with-external-api (2 variants), store-then-read (1 variant),
               passthrough-pipeline (4 variants), send-notification (2 variants)
    control-flow: human-approval (2 variants), parallel-processing (1 variant)
    error-handling: error-to-external-service (1 variant), error-to-local-store (1 variant)
  )
  (For each: name, tags, one-line summary, variant names)
  (Full YAML is the source of truth — this section is a quick reference, not a copy)

## Operator API
  (playbooks() → PlaybookCatalog)
  (playbook(name) → PlaybookEntry)
  (playbookWithVariant(name, variant) → PlaybookEntry + variantApplied)
  (buildPlan(plan) → BuildPlanResult)
  (For each: signature, parameters, returns, error handling, examples)

## CLI Surface
  (vict playbooks — catalog with composition hints)
  (vict playbook <name> [--variant <name>] — full entry)
  (vict build-plan --plan <json> — apply a plan)
  (For each: syntax, flags, output format, examples)

## Type Definitions
  (All playbook types from types.ts, documented with field descriptions)

## HTTP Endpoints
  (GET /playbooks → catalog + composition hints)
  (GET /playbooks/:name → full entry)

## How Agents Use Playbooks
  (Step-by-step workflow:
    1. vict playbooks → scan catalog, pick relevant pattern
    2. vict playbook <name> → read full entry, understand reasoning
    3. Optionally: vict playbook <name> --variant <name> → get merged graph
    4. Fill in ${variables} and choices → create GraphPlan
    5. vict build-plan --plan <json> → apply to running app
    6. vict execute to test the new flow)

## Design Decisions
  (Why playbooks are YAML data, not TypeScript)
  (Why ${variables} are resolved by the agent, not the framework)
  (Why build-plan has no variant awareness — agent resolves after merge)
  (Why write behavior pieces don't need separate wires to stores)
  (Why fan strips context and how to handle it)

## Field-Tested Evidence
  (Summary of Phase 13 evaluation — PASS, 5/5 features, 0 source reads)
```

## Key Details to Get Right

### ${variables} Are Agent-Resolved

The playbook YAML contains `${entry}`, `${lookup}`, `${output}` etc. These are NOT template-merged by the framework. The agent reads the playbook, decides the values, fills them into a `GraphPlan`, and calls `buildPlan`. The framework never sees `${variables}` — it receives concrete piece IDs and wire definitions.

### Variant Merging

`playbookWithVariant(name, variantName)` applies variant changes to the base graph:
1. Clone base pieces and wires
2. For each variant change: remove matching pieces/wires, add new pieces/wires
3. Return merged graph with `variantApplied: string`

The agent then fills in ${variables} on the MERGED graph and calls `buildPlan`.

### build-plan Validation

`buildPlan(plan)` validates `plan.sourcePlaybook` if provided. If the playbook doesn't exist, returns `{ errors: ["Source playbook not found"], allApplied: false }` — no changes applied.

### Write Behavior + Stores

When a function piece has `write` behavior targeting a store, the write happens automatically via the behavior. No separate wire from the function to the store is needed. Adding both a write behavior AND a wire would duplicate data.

### Fan Context Stripping

Fan strips parent context — when a payload passes through a fan, only the array elements are preserved. Top-level fields (including gate merge fields) are lost. If context is needed after a join, embed it in array items before the fan, or re-attach from a store after.

### Error Wire Convention

Error wires use `error: true` as an edge property. The processor catches handler throws and routes them through error wires as error signal objects: `{ pieceId, error, payload, timestamp }`.

## Verification

After writing the spec:

1. The file should be at `docs/spec/09-playbook.md`
2. Cross-reference against the actual code — every behavior described must match what the code does
3. No aspirational content — only document what exists NOW
4. The built-in playbook reference should match the actual YAML files
5. Commit:
```bash
cd /Users/YBRJ/Desktop/RZ/Vict
git add docs/spec/09-playbook.md
git commit -m "Add playbook spec (09-playbook.md) — Phase 13 PASS documentation"
```
