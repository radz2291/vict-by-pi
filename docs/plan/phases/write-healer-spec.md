# Spec 10 — Healer Specification

You are writing `docs/spec/10-healer.md` — the authoritative specification for the Vict healer. Phase 14 passed evaluation (5/5 breaks diagnosed, healer stable). The healer is built and working. This spec documents what exists.

## What You're Doing

Writing a new file: `docs/spec/10-healer.md`. Follow the style of existing specs in `docs/spec/` (read `07-operator.md` or `08-cli.md` for format reference). The spec must be self-contained — an agent reading only this file can use the healer effectively.

## Source of Truth

Read these files to understand what the healer actually does:

1. **`agent/src/healer.ts`** — The healer implementation (944 lines). Read it fully. This is the source of truth.
2. **`agent/src/types.ts`** (lines 276-341) — Healer type definitions: `SymptomType`, `Symptom`, `Diagnosis`, `ProposedFix`, `FixActionType`, `FixAction`, `HealResult`
3. **`agent/src/cli.ts`** — CLI commands `diagnose` and `heal` that expose the healer
4. **`agent/src/operator.ts`** — The operator methods the healer calls internally
5. **`agent/tests/healer.test.ts`** — Test patterns showing expected behavior

## Structure the Spec Like This

```
# @vict/agent — Healer

## Why This Exists
  (What problem does the healer solve? Why can't the agent just read event logs?)

## The Model
  (The healer's mental model: symptoms → diagnosis → fix → verify)
  (Key insight: error wires make handler errors look like normal output)

## Symptom Detection
  (All 7 symptom types, how each is detected, what evidence is collected)
  - handler-error (explicit + hidden)
  - contract-mismatch (3 detection heuristics)
  - missing-error-wire
  - gate-stuck
  - store-full
  - dead-letter
  - join-timeout

## Diagnosis
  (How symptoms are ranked, how root cause is selected)
  (The 7 root cause types and their fix templates)

## Fix Actions
  (The 7 action types, split into executable vs advisory)
  (Executable: add-wire, remove-wire, resume-gate — healer applies these)
  (Advisory: replace-handler, replace-piece, clear-store — healer reports these)

## Heal Flow
  (Step-by-step: separate actions → check multi-condition gates → apply → verify → report)
  (No rollback — applied actions stay)
  (Multi-condition gates: healer reports conditions, doesn't auto-choose)

## Confidence Calibration
  (When each level fires: high, medium, low)
  (Store-full is always low — accumulation might be intentional)

## Contract Mismatch Detection
  (The 3 detection heuristics in order:
    1. Property-access regex on error message
    2. Input/output contract cross-reference
    3. Field extraction from error message + upstream evidence check
  )
  (The stop-word filter: NON_FIELD_WORDS)
  (Upstream evidence enrichment when no contract-mismatch found)

## CLI Surface
  (vict diagnose <piece> — returns Diagnosis JSON)
  (vict heal --diagnosis '<json>' — applies fix, returns HealResult JSON)
  (The pipe pattern: DIAGNOSIS=$(vict diagnose X); vict heal --diagnosis "$DIAGNOSIS")

## Type Definitions
  (All healer types from types.ts, documented with field descriptions)

## Design Decisions
  (Why no rollback, why advisory vs executable split, why store-full is low confidence,
   why multi-condition gates don't auto-resume, why field extraction uses regex patterns)

## Field-Tested Evidence
  (Summary of Phase 14 evaluation results — 7 runs, final PASS, 5/5 breaks, 0 source reads)
```

## Key Details to Get Right

### The 3 Contract Mismatch Heuristics (in order)

1. **Property-access regex**: Error message matches `/cannot read propert.*?'(\w+)'/i` or `/undefined.*\.(\w+)/i` or `/property.*?'(\w+)'.*?not exist/i` → extract field → check if it exists in upstream output → if missing, contract-mismatch.

2. **Input/output contract cross-reference**: Piece declares input contract, upstream declares output contract → compare fields → if mismatched, contract-mismatch. Only works when BOTH pieces declare contracts.

3. **Field extraction + upstream evidence**: Extract field name from error message using patterns like `"X is empty"`, `"X is required"`, `"X not found"` → check against upstream output keys in event log → if field doesn't exist, contract-mismatch. Stop-word filter rejects error circumstances like "database", "server", "timeout".

If none of the 3 produce a contract-mismatch, the handler-error symptom gets enriched with `upstreamPieceId` and `upstreamOutputFields` as evidence. This is the safety net.

### Error Signal Detection

When error wires exist, the processor catches handler throws and returns them as normal output:
```ts
{ pieceId: string, error: string, payload: object, timestamp: string }
```
The healer detects these "hidden errors" via `isErrorSignal()`. This is critical — without it, the healer would see a successful test and miss the handler error entirely.

### Error Wire Target Selection

When `missing-error-wire` is detected, the healer needs to know where to route the error wire. `findOrCreateErrorTarget()` (read the implementation in healer.ts) checks:
1. Existing error-handling pieces (sinks with error-related formats)
2. Stores that could receive errors
3. Falls back to a suggested piece name

### Multi-Condition Gates

When a gate has multiple outgoing conditions (e.g., `approved` and `rejected`), the healer does NOT auto-resume. It returns `applied: false` with a message listing available conditions. The agent must choose.

### No Rollback

The healer never rolls back applied actions. `add-wire` and `resume-gate` are safe operations. If the wrong wire was added, the agent can `remove-wire` manually.

## Verification

After writing the spec:

1. The file should be at `docs/spec/10-healer.md`
2. Cross-reference against the actual code — every behavior described must match what the code does
3. No aspirational content — only document what exists NOW
4. Commit:
```bash
cd /Users/YBRJ/Desktop/RZ/Vict
git add docs/spec/10-healer.md
git commit -m "Add healer spec (10-healer.md) — Phase 14 PASS documentation"
```
