# Vict v4-B — Implementation Plan

## Status: Pre-implementation

Total tests across all packages: **345** (91 + 105 + 40 + 9 + 64 + 36)
All passing as of the current codebase.

---

## Overview

This is a **refactor, not a greenfield build.** The engine is solid. The language modules work. The runtime boots real apps. We are extracting shared code, adding capabilities, and fixing names.

The work is organized into 17 phases. Each phase:
- Starts and ends with all tests green
- Produces independently useful output
- Can ship before the next phase begins
- Must pass its evaluation before the next phase starts (Phases 11-16)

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
| 10 | Clean up | No | 0 | Low — deletions, renames, test rewrites |
| 11 | Agent acceptance test | No | ~0 (scenario-based) | Medium — validates actual consumer experience |
| 11.5 | Fix critical gaps from Phase 11 | No | ~10 | High — live edit processors, gate resume, edit format |
| 11.6 | Fix all remaining gaps | No | ~15 | High — join merge, gate branches, suspension indicator, edit persistence |
| 11.7 | Fix join, call payload, grammar docs | No | ~10 | Medium — behavior completion and API discoverability |
| 12 | Agent operator | No | ~15 | Low — typed HTTP wrappers |
| 13 | Agent planner | No | ~15 | Medium — task → graph reasoning |
| 14 | Agent healer | No | ~15 | Medium — diagnose + fix broken flows |
| 15 | Agent multi-language | No | ~10 | Medium — cross-language planner + healer |
| 16 | Agent master | No | ~10 | Medium — autonomous build/debug/iterate loop |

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
               │
               ▼
         Phase 10 (clean up)
               │
               ▼
         Phase 11 (agent acceptance test)
               │
               ▼
         Phase 11.5 (fix critical gaps)
               │
               ▼
         Phase 11.6 (fix all remaining gaps)
               │
               ▼
         Phase 11.7 (fix join, call, grammar docs)
               │
               ▼
         Phase 12 (agent operator)
               │
               ▼
         Phase 13 (agent planner)
               │
               ▼
         Phase 14 (agent healer)
               │
               ▼
         Phase 15 (agent multi-language)
               │
               ▼
         Phase 16 (agent master)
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
| `09-PHASE-10.md` | Clean up — delete dead code, rename packages, rewrite test YAML, update docs |
| `09-PHASE-11.md` | Agent acceptance test — 4 scenarios validating agent can build, debug, iterate, use hard patterns via HTTP API |
| `09-PHASE-11.5.md` | Fix critical gaps from Phase 11 — live edit processors, gate resume, edit format |
| `09-PHASE-11.6.md` | Fix all remaining gaps — join merge, gate branch filtering, resume payload, suspension indicator, handler discovery, edit persistence |
| `09-PHASE-11.7.md` | Fix join merge, call payload forwarding, grammar behavior schemas, fan output format, edge property docs |
| `09-PHASE-11.6.md` | Fix all remaining gaps — join merge, gate branch filtering, resume payload, suspension indicator, handler discovery, edit persistence |
| `09-PHASE-12.md` | Agent operator — typed HTTP wrappers, repeat Phase 11 with operator |
| `09-PHASE-13.md` | Agent planner — task → graph plan, planner + operator build without manual design |
| `09-PHASE-14.md` | Agent healer — diagnose + fix broken flows, healer + operator automate debugging |
| `09-PHASE-15.md` | Agent multi-language — planner + operator + healer across language boundaries |
| `09-PHASE-16.md` | Agent master — autonomous build/debug/iterate loop, task in → working app out |

---

## How to Use

1. Open a fresh agent session
2. Feed it the prompt from the next uncompleted phase
3. The agent reads the spec docs, explores the codebase, does the work
4. Verify: run tests, check the results doc
5. Move to the next phase

**Never skip Phase 0.** It produces the migration map that every subsequent phase references.

**Never skip Phase 10.** It deletes dead code, renames packages, rewrites test YAML to v4-B format, and removes ara-studio. Without it, the codebase has both old and new files coexisting indefinitely.

**Never skip Phase 11.** It is the only phase that tests the framework from its intended consumer's perspective. Every other phase tests internals. Phase 11 tests whether an agent can actually build, debug, and iterate on a graph app using only the HTTP API. If the agent can't do it, the framework has a design problem that no unit test will catch.

**Never skip Phase 11.7.** It fixes the last runtime bugs (join not merging, call not forwarding payload) and the last documentation gaps (behavior field schemas, fan output format, edge properties). Without these, Phase 12's operator will have to guess behavior fields and fan output format — the exact problem Phase 11 was designed to eliminate.

**Phases 12-16 are gated by evaluation.** Each phase has a self-evaluation with a PASS/RETRY verdict. Do NOT proceed to the next phase until the current phase's verdict is PASS. If the eval fails, fix the code and loop back. This is non-negotiable — the agent package grows one verified capability at a time.

**Phase 16 is the final gate.** The v4-B migration is not complete until Phase 16 passes. An agent must be able to take a task, build a working multi-language app, debug it when it breaks, and iterate on it — all autonomously. If it can't, the framework isn't done.

---

## Critical Assumptions to Validate

| Assumption | When validated | What if wrong |
|---|---|---|
| Grammar extraction is clean (no circular deps) | Phase 1 | Grammar needs different split |
| Behaviors cover 60%+ of common patterns | Phase 4 | Need more behaviors or different approach |
| Delivery primitives don't break sequential mode | Phase 5 | Sequential mode needs preservation tests first |
| Live editing doesn't corrupt running state | Phase 7 | Need more conservative mutation strategy |
| Boot from app.yaml covers all current use cases | Phase 8 | Need boot factory fallback |
| Agent can build a working graph from scratch via HTTP | Phase 11 | API surface needs redesign |
| Operator eliminates all API friction from Phase 11 | Phase 12 | Operator needs more convenience methods |
| Planner produces correct graphs from task descriptions | Phase 13 | Planner needs grammar-level reasoning improvements |
| Healer correctly diagnoses and fixes broken flows | Phase 14 | Healer needs more diagnosis patterns |
| Agent works across multiple language boundaries | Phase 15 | Cross-language wiring needs better modeling |
| Master agent delivers working apps autonomously | Phase 16 | Master loop needs better recovery strategies |
