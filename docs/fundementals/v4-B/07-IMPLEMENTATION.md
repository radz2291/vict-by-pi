# Vict v4-B — Implementation Plan

## Status: Pre-implementation

Total tests across all packages: **345** (91 + 105 + 40 + 9 + 64 + 36)
All passing as of the current codebase.

---

## Overview

This is a **refactor, not a greenfield build.** The engine is solid. The language modules work. The runtime boots real apps. We are extracting shared code, adding capabilities, and fixing names.

The work is organized into 10 phases. Each phase:
- Starts and ends with all tests green
- Produces independently useful output
- Can ship before the next phase begins

---

## The Phases at a Glance

| Phase | What | New package? | Tests added | Risk |
|---|---|---|---|---|
| 0 | Explore, map, document | No | 0 | None — documentation only |
| 1 | Extract @vict/grammar | Yes | ~30 | Medium — shared validation extraction |
| 2 | Type renames | No | 0 | Low — find and replace |
| 3 | ShapeChecker + contracts | No | ~20 | Medium — new validation system |
| 4 | Seven behaviors | No | ~25 | Low — additive, no existing code changes |
| 5 | Delivery primitives + fan/join/gate | No | ~20 | Medium — engine delivery loop changes |
| 6 | Error wires | No | ~15 | Low — additive error handling |
| 7 | Live editing | No | ~20 | High — engine mutation API |
| 8 | Runtime merge + HTTP | No | ~15 | Medium — boot sequence rewrite |
| 9 | Agent package | Yes | ~10 | Low — thin read layer |

---

## Phase Dependencies

```
Phase 0 (map)
    │
    ▼
Phase 1 (extract grammar) ──────────────────────────┐
    │                                                 │
    ▼                                                 │
Phase 2 (type renames)                               │
    │                                                 │
    ▼                                                 │
Phase 3 (ShapeChecker + contracts)                   │
    │                                                 │
    ├──────────────────────┐                          │
    ▼                      ▼                          │
Phase 4 (behaviors)    Phase 5 (fan/join/gate)       │
    │                      │                          │
    └──────────┬───────────┘                          │
               ▼                                      │
         Phase 6 (error wires)                        │
               │                                      │
               ▼                                      │
         Phase 7 (live editing)                       │
               │                                      │
               ▼                                      │
         Phase 8 (runtime + HTTP) ◄──────────────────┘
               │
               ▼
         Phase 9 (agent)
```

Phases 4 and 5 can run in parallel after Phase 3.
All other phases are strictly sequential.

---

## Document Map

Each phase has a separate document with the full prompt for the implementing agent:

| Document | Purpose |
|---|---|
| `08-MIGRATION-MAP.md` | Every current file → its v4-B destination |
| `09-PHASE-0.md` | Explore, map, scaffold |
| `09-PHASE-1.md` | Extract @vict/grammar |
| `09-PHASE-2.md` | Type renames |
| `09-PHASE-3.md` | ShapeChecker + contracts |
| `09-PHASE-4.md` | Seven behaviors |
| `09-PHASE-5.md` | Delivery primitives + fan/join/gate |
| `09-PHASE-6.md` | Error wires |
| `09-PHASE-7.md` | Live editing |
| `09-PHASE-8.md` | Runtime merge + HTTP |
| `09-PHASE-9.md` | Agent package |

---

## How to Use

1. Open a fresh agent session
2. Feed it the prompt from the next uncompleted phase
3. The agent reads the spec docs, explores the codebase, does the work
4. Verify: run tests, check the results doc
5. Move to the next phase

**Never skip Phase 0.** It produces the migration map that every subsequent phase references.

---

## Critical Assumptions to Validate

| Assumption | When validated | What if wrong |
|---|---|---|
| Grammar extraction is clean (no circular deps) | Phase 1 | Grammar needs different split |
| Behaviors cover 60%+ of common patterns | Phase 4 | Need more behaviors or different approach |
| Delivery primitives don't break sequential mode | Phase 5 | Sequential mode needs preservation tests first |
| Live editing doesn't corrupt running state | Phase 7 | Need more conservative mutation strategy |
| Boot from app.yaml covers all current use cases | Phase 8 | Need boot factory fallback |
