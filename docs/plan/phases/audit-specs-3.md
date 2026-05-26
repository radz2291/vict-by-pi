# Spec Audit — Surgical Updates to 01-10

You are auditing all spec files against the actual codebase. Specs 09 (playbook) and 10 (healer) were just written — verify them against code too. Specs 01-08 may be stale — fix what's diverged. No code changes — only documentation.

## Rules

- Do NOT change code. Only change documentation.
- Do NOT add aspirational content — only document what actually exists.
- Each spec must stand alone — an agent reading only that spec can use the feature.
- Surgical edits only — don't rewrite files from scratch.

## Where Files Are

```
docs/spec/
  01-proposal.md        ← audit
  02-principles.md      ← audit
  03-architecture.md    ← audit (directory map likely stale)
  04-agent.md           ← audit (missing operator, CLI, playbooks, healer)
  05-gateway.md         ← audit (missing endpoints)
  06-templates.md       ← audit
  07-operator.md        ← audit (missing playbook methods, healer methods, buildPlan)
  08-cli.md             ← audit (missing playbooks, build-plan, diagnose, heal commands)
  09-playbook.md        ← verify (just written, cross-reference against code)
  10-healer.md          ← verify (just written, cross-reference against code)
```

Source of truth files:
```
agent/src/operator.ts      ← operator API
agent/src/cli.ts           ← CLI commands
agent/src/healer.ts        ← healer implementation
agent/src/types.ts         ← type definitions
agent/src/briefing.ts      ← briefing feature
agent/src/trace.ts         ← trace feature
agent/src/protocols.ts     ← protocols feature
runtime/src/http.ts        ← HTTP endpoints
runtime/src/playbook-loader.ts  ← playbook loading
runtime/src/cli.ts         ← runtime CLI
lang-app/playbooks/*.yaml  ← playbook content
```

---

## Task 1: Audit Specs 01-06

Read each spec file. Compare against actual code. Fix divergence.

### 01-proposal.md

Quick read. Vision document. Check if anything proposed was NOT built, or anything built was NOT proposed.

### 02-principles.md

Quick read. Principles shouldn't have changed. Verify:
- Engine still has zero dependencies
- Language modules still don't import from each other
- No new principles were adopted during phases 12-14

### 03-architecture.md

**Most likely to be stale.** Run:

```bash
find engine/src -name "*.ts" | sort
find grammar/src -name "*.ts" | sort
find lang-app/src -name "*.ts" | sort
find pi-service/src -name "*.ts" | sort
find layout/src -name "*.ts" | sort
find runtime/src -name "*.ts" | sort
find agent/src -name "*.ts" | sort
```

Compare the directory map in the spec against actual files. Known likely gaps:
- `agent/` now has: `operator.ts`, `cli.ts`, `healer.ts`, `types.ts`, `briefing.ts`, `trace.ts`, `protocols.ts`, `index.ts`
- `lang-app/` has `playbooks/` directory with YAML files
- `runtime/` may have `playbook-loader.ts`, `multi-runtime.ts`, etc.
- Package names may differ from what the spec says (e.g., `lang-app` vs `app-flow`)

### 04-agent.md

**Second most likely to be stale.** Verify it accurately describes:
- Package structure (does it list all source files?)
- CLI surface (does it list all commands including playbooks, diagnose, heal?)
- Operator API (does it list all methods including playbooks, healer?)
- Healer existence (if 10-healer.md doesn't cover it, 04 should reference it)

### 05-gateway.md

Read `runtime/src/http.ts` and compare endpoints. Check:
- All HTTP endpoints documented
- Playbook endpoints: GET /playbooks, GET /playbooks/:name
- POST /restart status
- /state response shape matches OperatorAppState type
- /edit request format matches what operator.ts sends
- Event log endpoints (GET/DELETE)

### 06-templates.md

Quick read. Verify blueprint YAML format matches what the parser actually accepts.

---

## Task 2: Update Specs 07-08

### 07-operator.md — Missing Methods

Read `agent/src/operator.ts` carefully. Check for methods not documented in the spec:

**Known missing (from Phase 13):**
- `playbooks()` — returns playbook catalog
- `playbook(name)` — returns single playbook entry
- `playbookWithVariant(name, variant)` — returns merged playbook with variant
- `buildPlan(plan)` — builds graph from a plan

**Known missing (from Phase 14):**
- Any healer-related operator methods (test, readState, readEventLog used by healer — verify they're documented)

**Known missing types:**
- Playbook types: `PlaybookCatalog`, `PlaybookEntry`, `PlaybookGraph`, `PlaybookPiece`, `PlaybookWire`, `PlaybookVariant`, `PlaybookVariantChange`, `GraphPlan`, `BuildPlanResult`
- Healer types: `SymptomType`, `Symptom`, `Diagnosis`, `ProposedFix`, `FixActionType`, `FixAction`, `HealResult`

**Known fixes:**
- The `behavior.fields ?? {}` null guard in `toEngineBatch`

Read `agent/src/types.ts` to document all types accurately.

### 08-cli.md — Missing Commands

Read `agent/src/cli.ts` carefully. Check for commands not documented in the spec:

**Known missing (from Phase 13):**
- `playbooks` command — lists playbook catalog
- `playbook <name>` command — reads a playbook entry, `--variant` flag
- `build-plan` command — builds graph from JSON plan
- `--format compact` table view for playbooks
- Composition hints in playbooks output

**Known missing (from Phase 14):**
- `diagnose <piece>` command — runs healer diagnosis
- `heal --diagnosis '<json>'` command — applies healer fix
- The pipe pattern: `DIAGNOSIS=$(vict diagnose X); vict heal --diagnosis "$DIAGNOSIS"`

**Known missing flags/options:**
- `stores` command — lists all stores
- `pieces` command — lists all pieces
- `--compact` flag — compact output for pieces/stores
- `--cascade` flag on `remove-piece`
- Write behavior warning on `add-wire`

---

## Task 3: Verify 09-playbook.md

`docs/spec/09-playbook.md` was just written. Cross-reference against actual code:
- All 8 playbook entries listed in the quick reference
- PlaybookGraph/PlaybookPiece/PlaybookWire types match types.ts
- Variant merging logic matches operator.ts
- buildPlan validation behavior matches operator.ts
- CLI commands match cli.ts
- Composition guide matches playbook-loader.ts
- ${variables} documentation matches actual YAML usage
- Write behavior + store note is accurate
- Fan context stripping note is accurate

Fix any inaccuracies.

## Task 4: Verify 10-healer.md

`docs/spec/10-healer.md` was just written. Cross-reference against `agent/src/healer.ts`:
- All 7 symptom types documented
- All 7 fix action types documented (executable vs advisory split)
- Contract mismatch heuristics accurate (all 3, in order)
- Stop-word filter documented
- Upstream evidence enrichment documented
- Confidence calibration rules accurate
- Multi-condition gate behavior accurate
- No-rollback design documented
- CLI surface accurate (diagnose + heal)
- Type definitions accurate

Fix any inaccuracies.

---

## Verification

After completing all tasks:

1. **File count**: `docs/spec/` should have 10 files (01-10)
2. **No code changes**: only `docs/spec/` files should be modified
3. **No broken references**: AGENTS.md paths still work
4. **Commit**:
```bash
cd /Users/YBRJ/Desktop/RZ/Vict
git add docs/spec/
git commit -m "Audit specs 01-10 — surgical updates where code outgrew spec

01-06: directory maps, endpoint lists, type references updated
07: added playbook methods, healer methods, type definitions
08: added playbooks, build-plan, diagnose, heal commands + flags
09-10: verified against code, fixed inaccuracies"
```
