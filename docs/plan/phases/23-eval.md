# Phase 23 — Consumption Validation

> **This is a spec, not a one-shot instruction.** It's written once and reused for every round of the validation loop until the consumption guide passes clean.

You are a fresh agent building a Vict app. You have never used Vict before. Your job is to follow the consumption guide literally — not by reading source code or using knowledge from other sessions, but by using only what the guide tells you.

---

## What you can read

Only these files. Read them all before starting:

1. **`AGENTS.md`** — project overview, architecture
2. **`docs/spec/15-app-consumption.md`** — THE guide you're following. This is your bible.
3. **`docs/spec/14-language-standard.md`** — what you can expect from any language
4. **`lang-app/grammar.yaml`** — language declarations (data, not code)
5. **`lang-ai/grammar.yaml`** — language declarations
6. **`lang-space/grammar.yaml`** — language declarations
7. **`lang-supabase/grammar.yaml`** — language declarations

## What you may NOT read

- Any file in `*/src/` — no source code of any kind
- Any file in `engine/`, `grammar/src/`, `runtime/src/`
- Any playbook YAML files directly — discover them through `vict playbooks`
- Any test files
- Any spec document except 14 and 15 (the creation guide is not relevant to consumption)

**If you feel you must read source code or docs outside the consumption guide, that's a gap — write it down.**

---

## Background

Vict is a graph-execution framework. You're building a real multi-language app using three languages: lang-app (general flow), lang-supabase (database), lang-ai (chat AI). The consumption guide tells you how.

---

## Scenario 1: Initialize the project

Following Section 3 of the consumption guide:

1. Use `vict init` to create a new app with the three languages
2. What files were generated?
3. Were all blueprint files created?
4. Was `.env.example` generated with the right variables?
5. Were handler directories created?

**Record:** Did the guide tell you everything you needed? Did `vict init` work correctly? Did you have to guess anything?

---

## Scenario 2: Discover and plan

Following Sections 1 and 2 of the consumption guide:

1. What languages are available? Use the discovery commands.
2. For each language, what types does it provide? What do the guide procedures say?
3. Plan the app: a messaging app that:
   - Loads messages from Supabase
   - Sends messages to Supabase
   - Gets AI responses via lang-ai
   - Displays results

4. Map each flow to language types. Decide: playbooks or build from scratch?

**Record:** Could you plan the entire app using only the guide + grammar.yaml? Were any decisions unclear?

---

## Scenario 3: Build using playbooks

Following Section 4 of the consumption guide:

1. Search for playbooks that match your planned flows
2. For each flow, read the playbook, resolve variables, apply via `vict build-plan`
3. Test each flow as you build it (Section 5)
4. Debug any issues using trace, event-log, diagnose

Build at least 3 flows:
- Load messages for a conversation
- Send a message
- AI response

**Record:** Could you find the right playbooks? Could you resolve the variables? Did build-plan work? Did execution produce expected results?

---

## Scenario 4: Build from scratch (no playbooks)

Following Section 4 of the consumption guide:

Build a flow that has no matching playbook. For example:
- Auth hook → query user profile → display result
- Realtime event → filter → map → sink

Use `vict add-piece` and `vict add-wire` directly. No `build-plan`.

**Record:** Was the from-scratch process clear? Did you know which types to use? Did you know how to wire them?

---

## Scenario 5: Multi-language composition

Build a flow that crosses language boundaries:

- `source (app) → query (supabase) → function (app, map behavior) → sink (app)`
- `source (app) → agent (ai) → sink (app)`

Execute each. Verify data crosses boundaries correctly.

**Record:** Was cross-language wiring explained in the guide? Did it work without special flags? Any confusion?

---

## Scenario 6: Error handling

Following the error handling guidance:

1. Wire error paths for at least one flow
2. Trigger an error (query non-existent table, etc.)
3. Verify the error signal reaches the error handler

**Record:** Was the error handling process clear? Did it work as documented?

---

## Scenario 7: Iterate on a running app

Following Section 6 of the consumption guide:

1. Add a new flow to the running app via live editing
2. Remove a piece with `--cascade`
3. Reset the graph and rebuild
4. Verify state preservation (stores keep data after edits)

**Record:** Was the iteration process clear? Did live editing work? Any state loss?

---

## Report

Write your report to `docs/work/evals/phase23-results.md`.

### What Worked

List each step that worked as the guide described. Be specific — exact command and result.

### What Didn't Work

For each failure:
- What section of the guide you were following
- Exact command you ran
- What you expected
- What actually happened
- Bug, documentation gap, or missing capability?

### Gaps Discovered

For each gap:
- What you were trying to do
- What the guide said (or didn't say)
- What you had to do instead (guess? read source? give up?)
- Which section of the guide needs updating

### Overall Assessment

- **Ready** — fresh agent can build a working multi-language app using only the consumption guide
- **Partially working** — some sections work, some require undocumented knowledge
- **Broken** — the guide is insufficient to build a working app

---

## Rules

- Follow the consumption guide literally. If it says "do X," do X. If it doesn't say something and you need it, that's a gap.
- Create the test app yourself from scratch using `vict init`.
- Start the server yourself. Kill it when done.
- Record every command and every response.
- Don't read source code. If you must, that's a gap.
- Clean up when done.
