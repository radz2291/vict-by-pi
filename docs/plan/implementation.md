# Vict v4-B — Implementation Plan

## Status: Phase 15B passed. Language creation ahead.

Total tests across all packages: **909** (184 + 72 + 175 + 28 + 52 + 121 + 277)
All passing as of the current codebase.

---

## What Vict Is

Vict is an **agent-native development platform.** An agent builds apps by creating languages (reusable capability modules) and composing them into graphs. The framework is designed around how agents actually work — not how humans write code.

Every tool in the framework solves a specific agent problem:

| Agent problem | Framework solution |
|---|---|
| Agent can't see a codebase | `vict brief` — everything in one call |
| Agent can't read 50 files for context | grammar.yaml is the single source of truth |
| Agent works through commands | CLI for every operation |
| Agent loses context between sessions | `GET /state` — pick up where you left off |
| Agent doesn't know how to build a graph | Playbooks — reusable reasoning packages |
| Agent can't run a debugger | `vict diagnose` + `vict heal` |
| Agent needs new capabilities | Language creation process |
| Agent needs to compose capabilities | Multi-language app composition |

## The Fundamental Loop

Every app follows the same loop:

```
Human says "I want X"
        │
        ▼
Agent understands the need
        │
        ▼
Agent checks what exists (vict languages)
        │
        ├── Capability exists? → Use it
        │
        └── Capability missing? → Create it (language creation process)
                │
                ▼
Agent composes languages into an app
        │
        ▼
Agent builds the graph
        │
        ▼
Agent tests, debugs, iterates
```

This loop is the same whether there are 3 languages or 30. Whether building a messaging app, a trading platform, or an IoT dashboard. The languages change. The process doesn't.

The human steers. The agent executes. The framework provides the tools.

---

## Overview

This is a **refactor, not a greenfield build.** The engine is solid. The language modules work. The runtime boots real apps. We extracted shared code, added capabilities, and fixed names.

The work is organized into 17 phases. Each phase:
- Starts and ends with all tests green
- Produces independently useful output
- Can ship before the next phase begins
- Must pass its evaluation before the next phase starts (Phases 11–17)

---

## The Phases at a Glance

### Foundation (Completed)

| Phase | What | New package? | Tests added | Status |
|---|---|---|---|---|
| 0 | Explore, map, document | No | 0 | ✅ Done |
| 1 | Extract @vict/grammar | Yes | ~30 | ✅ Done |
| 2 | Type renames | No | 0 | ✅ Done |
| 3 | ShapeChecker + contracts | No | ~20 | ✅ Done |
| 4 | Seven behaviors | No | ~25 | ✅ Done |
| 5 | Delivery primitives + fan/join/gate | No | ~20 | ✅ Done |
| 6 | Error wires | No | ~15 | ✅ Done |
| 7 | Live editing | No | ~20 | ✅ Done |
| 8 | Runtime merge + HTTP | No | ~15 | ✅ Done |
| 9 | Agent package | Yes | ~10 | ✅ Done |
| 10 | Clean up | No | 0 | ✅ Done |

### Agent Acceptance (Completed)

| Phase | What | Tests added | Status |
|---|---|---|---|
| 11 | Agent acceptance test — 4 scenarios via HTTP | ~0 (scenario-based) | ✅ Done |
| 11.5 | Fix critical gaps from Phase 11 | ~10 | ✅ Done |
| 11.6 | Fix all remaining gaps | ~15 | ✅ Done |
| 11.7 | Fix join, call payload, grammar docs | ~10 | ✅ Done |

### Agent Capabilities (Completed)

| Phase | What | Tests added | Status |
|---|---|---|---|
| 12 | Agent operator — typed HTTP wrappers | ~15 | ✅ Done |
| 12.5a | Operator field test + fixes | — | ✅ Done |
| 12.5b | Operator polish + additional fixes | — | ✅ Done |
| 13 | Agent planner — playbooks + build-plan | ~15 | ✅ Done |
| 14 | Agent healer — diagnose + heal | ~15 | ✅ Done |

### Language Platform (Ahead)

| Phase | What | Tests added | Risk |
|---|---|---|---|
| **15** | Language surface — `/language` bucket | ~15 | Low–Medium |
| **15B** | Multi-language composition evaluation | 0 (scenario-based) | Low |
| **15C** | Multi-language app completion — fix all gaps from 15B | ~20 | High |
| **15-fix** | Fix lang-ai processors + brief attribution + vict reset | ~10 | Medium |
| **16** | Language creation guide — design wisdom document | 0 (documentation) | Low |
| **17** | Language creation acceptance test — agent creates a language from scratch | ~0 (scenario-based) | Medium |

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
         Phase 12.5 (operator field test + polish)
               │
               ▼
         Phase 13 (agent planner)
               │
               ▼
         Phase 14 (agent healer)
               │
               ├──────────────────────┐
               ▼                      ▼
         Phase 15                Phase 16
         (language surface)      (creation guide)
               │                      │
               ▼                      │
         Phase 15B                    │
         (composition eval)           │
               │                      │
               ▼                      │
         Phase 15C                    │
         (fix gaps, loop)             │
               │                      │
               └──────────┬───────────┘
                          ▼
                    Phase 17
              (acceptance test)
                          │
                          ▼
                    Platform complete.
```

Phases 4 and 5 can run in parallel after Phase 3.
Phases 15 and 16 can run in parallel after Phase 14.
Phase 15B runs after Phase 15 (fresh agent evaluates composition).
Phase 15C runs after 15B (fix all gaps, loop until clean).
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
| `09-PHASE-11.md` | Agent acceptance test — 4 scenarios via HTTP API |
| `09-PHASE-11.5.md` | Fix critical gaps from Phase 11 |
| `09-PHASE-11.6.md` | Fix all remaining gaps |
| `09-PHASE-11.7.md` | Fix join merge, call payload forwarding, grammar behavior schemas |
| `09-PHASE-12.md` | Agent operator — typed HTTP wrappers |
| `09-PHASE-13.md` | Agent planner — playbooks + build-plan |
| `09-PHASE-14.md` | Agent healer — diagnose + fix broken flows |
| `15.md` | Language surface — `/language` bucket |
| `15b.md` | Multi-language composition evaluation — fresh agent tests cross-language flows |
| `15c.md` | Multi-language app completion — fix all gaps, loop until 15B passes clean |
| `16.md` | Language creation guide — design wisdom document |
| `17.md` | Language creation acceptance test — agent creates a language from scratch |

---

## How to Use

1. Open a fresh agent session
2. Feed it the prompt from the next uncompleted phase
3. The agent reads the spec docs, explores the codebase, does the work
4. Verify: run tests, check the results doc
5. Move to the next phase

**Phases 0–14 are complete.** The foundation, agent acceptance, and agent capabilities are done.

**Phase 15B passed clean.** Multi-language composition works fully: boot, build, wire, execute, trace, test, state, graph, reset — all seamless across language boundaries. See `docs/work/evals/phase15b-results-final.md`.

**Phase 16 is next.** The language creation guide is already written at `docs/spec/11-language-creation.md`. It may need a review pass to ensure it matches the current framework state.

**Phase 16 can run alongside Phase 15.** It's documentation — the language creation guide. No code changes to the framework.

**Phase 17 needs both 15 and 16.** It's the acceptance test — an agent creates a complete language from scratch using only the guide + the `/language` surface.

**Phases 15–17 are gated by evaluation.** Each phase has a self-evaluation with a PASS/RETRY verdict. Do NOT proceed to the next phase until the current phase's verdict is PASS.

**Phase 17 is the final gate.** The v4-B platform is not complete until Phase 17 passes. An agent must be able to take a domain, create a working language module, load it into an app alongside other languages, and build a working cross-language graph — all without reading source code or guessing. If it can't, the language platform isn't done.

**After Phase 17: the platform is ready.** Real app building starts here. The agent uses the fundamental loop — check what exists, create what's missing, compose, build, test, debug, iterate. No more numbered phases. Just building apps.

---

## What Was Rethought

The original Phase 15 (multi-language agent awareness) and Phase 16 (master loop) were replaced. Here's why:

| Original | Replaced by | Reason |
|---|---|---|
| Phase 15: `--language` flags, healer cross-language tracing | Phase 15: `/language` surface + Phase 15B: composition eval | The merged grammar surface should make languages invisible to the agent. No flags needed. Healer traces the graph naturally. |
| Phase 16: Master loop (`vict build`, `vict debug`, `vict iterate`) | Removed. Orchestration is an agent concern, not framework code. | The framework provides tools. Agents provide judgment. Build/debug/iterate protocols already exist in `protocols.ts` as step lists — they guide agents without baking judgment into the CLI. |

The core principle: **the framework provides tools with defined contracts. Agents provide judgment. The framework never bakes judgment into tools.**

---

## Critical Assumptions to Validate

| Assumption | When validated | What if wrong |
|---|---|---|
| Grammar extraction is clean (no circular deps) | Phase 1 ✅ | — |
| Behaviors cover 60%+ of common patterns | Phase 4 ✅ | — |
| Delivery primitives don't break sequential mode | Phase 5 ✅ | — |
| Live editing doesn't corrupt running state | Phase 7 ✅ | — |
| Boot from app.yaml covers all current use cases | Phase 8 ✅ | — |
| Agent can build a working graph from scratch via HTTP | Phase 11 ✅ | — |
| Operator eliminates all API friction | Phase 12 ✅ | — |
| Planner produces correct graphs from task descriptions | Phase 13 ✅ | — |
| Healer correctly diagnoses and fixes broken flows | Phase 14 ✅ | — |
| Merged grammar surface makes cross-language flows invisible to the agent | Phase 15B | Fix runtime's grammar merging, not the agent |
| Language creation guide gives agents enough context to design languages | Phase 17 | Guide needs more design patterns or reference examples |
| Agent can create a working language module from scratch | Phase 17 | Framework needs more validation or the guide needs more structure |
