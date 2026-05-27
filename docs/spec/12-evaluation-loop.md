# Vict — Language Module Evaluation Loop

A methodology for validating new language modules. After you build a language module following the creation guide (`11-language-creation.md`), you run this loop to find gaps the builder can't see.

**The builder is blind to their own assumptions.** The evaluation loop exists because the person who built something cannot evaluate it objectively — they know too much about how it's supposed to work. A fresh agent, using only the documented surface, reveals what's actually usable.

---

## The Loop

```
Build (following 11-language-creation.md)
  ↓
Evaluate (fresh agent, no source code access)
  ↓
Report (what worked, what didn't, what was missing)
  ↓
Triage (design decision vs gap vs bug)
  ↓
Fix (update grammar.yaml, code, or docs based on triage)
  ↓
Re-evaluate (another fresh agent)
  ↓
... repeat until clean ...
```

A "clean" evaluation: the fresh agent completes all test scenarios using only the documented surface, with no source code reads and no guesswork.

---

## Step 1: Build

Follow `docs/spec/11-language-creation.md` to build the language module. Run the validation checklist at the end of the guide. All items must pass before evaluation begins.

---

## Step 2: Prepare the Evaluation Environment

Before launching an evaluator, set up the test environment:

1. **Create a test app directory** (e.g., `test-lang-app/`) with empty blueprints. Do NOT pre-populate pieces — the evaluator builds everything from scratch.

2. **Create `app.yaml`** with all languages and their cross-connections. This is infrastructure, not something the evaluator should discover.

3. **Create `.env`** with any external service credentials. The evaluator needs real credentials to test real data flows.

4. **Prepare seed data** in the external service (database, API, etc.). Document exactly what data exists and where. The evaluator needs to verify results against known values.

5. **Verify the server boots** and `vict languages` shows all loaded languages.

6. **Remove any pre-made blueprints.** The evaluator must create pieces and wires themselves — this tests whether the creation guide + grammar.yaml surface is sufficient.

7. **Kill the server.** The evaluator starts it themselves.

The evaluator must NOT have access to a pre-configured app. They build from scratch using only the docs and the CLI/HTTP surface.

---

## Step 3: Create the Evaluator Prompt

Write a prompt for a fresh agent. The prompt is a **spec** — it's written once and reused for every round of the evaluation loop until the language passes clean. It must NOT be specific to a particular evaluation round.

The prompt has two parts: **structural** (reusable across any language) and **language-specific** (customized per language module).

### Structural (reusable, language-agnostic)

These constraints are the same for every evaluation:

- **Read boundaries.** The evaluator can read: `AGENTS.md`, `docs/spec/11-language-creation.md`, `engine/src/types.ts`, `grammar/src/types.ts`, the new language's `grammar.yaml`, the new language's `src/types.ts`, reference `grammar.yaml` files from other languages. They CANNOT read: any other source code, any test files, the builder's notes or gap docs.
- **"If you must read source code, that's a gap.**" This rule is structural — it forces the evaluator to rely on the documented surface.
- **Test scenarios.** Discovery, basic flows, all type properties, cross-language, error handling, contracts, edge properties. The specific type names and queries change per language, but the categories are always the same.
- **Clean up.** Delete test data, reset blueprints, kill the server.
- **Report format.** What Worked, What Didn't Work, Gaps Discovered, Overall Assessment. This format is always the same.

### Language-specific (customized per language module)

These change per language and must be written into the prompt:

- **Language name and types.** E.g. "`@vict/lang-supabase` with 5 types: query, mutation, realtime, auth-hook, storage"
- **What the evaluator can read.** E.g. `lang-supabase/grammar.yaml`, `lang-supabase/src/types.ts`
- **Known gaps to not re-report.** E.g. `docs/spec/17-gap-documentation.md`
- **Test environment.** How to start the server, what port, what CLI commands
- **Service credentials.** Env vars or `.env` instructions for any external services
- **Seed data.** What data exists in the external service (tables, rows, buckets) — exact values so the evaluator can verify results
- **Test scenarios.** Language-specific flows (e.g., query a Supabase table, insert a row). Each type's must-test list
- **Report path.** Where to write the report file

### What makes a good evaluator prompt

1. **The evaluator builds from scratch.** No pre-made test app, no pre-populated blueprints. Step 0 is always "create the test app yourself."
2. **The evaluator has real data.** The external service has known seed data. The evaluator can verify results against specific expected values.
3. **The evaluator cleans up.** Any mutations are reversed. The service ends in the same state it started.
4. **The evaluator is forbidden from reading source code.** If they must, that's a documented gap.
5. **The prompt does NOT contain the answer.** No hints about which properties exist, what the correct query format is, or how to structure a blueprint. The evaluator discovers these from `grammar.yaml` and `vict language <id>` — that's the whole point.

---

## Step 4: Run the Evaluator

Launch a fresh agent with the evaluator prompt. The agent has zero context from the build phase. It reads only the allowed docs, builds the test app from scratch, and attempts every test scenario.

Save the evaluator's report to `docs/plan/phases/<phase>-eval-report-<N>.md` where `<N>` is the round number (starting at 1). Each round gets its own numbered report so you can track convergence across rounds.

If no path convention exists, ask the user where to save the report, or suggest `docs/plan/phases/<phase>-eval-report-<N>.md`.

---

## Step 5: Triage

For every item in "What Didn't Work" and "Gaps Discovered", apply this decision framework:

| Evaluator says... | Is it in grammar.yaml? | Verdict | Action |
|---|---|---|---|
| "X doesn't work" | Yes — guide/rules/descriptions explain why | **Design decision** | No fix. Note in report: "By design, per grammar.yaml guide: \<quote>" |
| "X doesn't work" | No — not mentioned anywhere | **Gap** | Fix the code or add docs to grammar.yaml |
| "I had to guess X" | Yes — it's in a type description or guide procedure | **Doc exists but unclear** | Improve the description in grammar.yaml |
| "I had to guess X" | No — not documented | **Gap** | Add it to grammar.yaml (guide, rules, or type description) |
| "X behaves wrong" | Behavior matches grammar.yaml but evaluator expected different | **Design decision** | No fix. Document the rationale if it's confusing |
| "X behaves wrong" | Behavior contradicts grammar.yaml or contracts | **Bug** | Fix the processor code |
| "X is impossible" | Requires engine/grammar/runtime changes | **Framework limitation** | Document in gap documentation, don't fix in the language module |

**grammar.yaml is the contract.** It's the single source of truth. If grammar.yaml says one thing and the code does another, that's a bug in the code. If grammar.yaml doesn't say anything and the evaluator stumbled, that's a gap in grammar.yaml. If grammar.yaml says something the evaluator didn't like, that's a design decision.

---

## Step 6: Fix

The fix prompt is a **spec** — written once and reused for every round of the evaluation loop. It's **report-agnostic**: it reads whatever the latest evaluation report contains, applies the triage framework, and fixes accordingly. You don't write a new fix prompt per round.

### How the loop works at the prompt level

```
┌─────────────┐     ┌──────────────┐     ┌─────────────┐
│  EVAL PROMPT ├────►│  EVAL REPORT ├───►│  FIX PROMPT  │
│  (written once)    │  (changes per     │  (written once)
│                   │   round — the     │
│                   │   only variable)   │
└─────────────┘     └──────────────┘     └────┬────────┘
                                               │
                                    triage + fix + update report
                                               │
                                               ▼
                                     ┌──────────────┐
                                     │  UPDATED REPORT ◄── fix summary appended
                                     └──────┬───────┘
                                            │
                              ┌──────────────┘
                              │
                              ▼  new round: same eval prompt, fresh agent
                         ┌─────────────┐
                         │  EVAL PROMPT ├───► new report (hopefully fewer gaps)
                         └─────────────┘
```

The eval prompt and fix prompt are **permanent specs**. The report is the **only thing that changes between rounds**. Round 1's report has many gaps. The fix agent triages and closes them, appends a fix summary. Round 2's fresh evaluator tests again — the report should have fewer gaps. The same fix prompt runs on round 2's report. The loop continues until a fresh evaluator produces a clean report.

### What the fix prompt tells the agent

1. **Read the latest evaluation report.** The fix prompt should point to a specific file path and round number, e.g., `docs/plan/phases/17-eval-report-2.md`. If the path isn't in the prompt, ask the user which report to read. The report contains whatever the evaluator found — the fix prompt doesn't assume specific failures.

2. **Triage every item** using the decision framework (grammar.yaml is the contract).

3. **Fix in the right place** based on the triage:
   - Design decision → note in report, no code change
   - Doc unclear → update `grammar.yaml` descriptions/procedures/rules
   - Doc missing (gap) → add to `grammar.yaml` and/or `src/types.ts`
   - Bug → fix processor code in `src/processors/<type>.ts`
   - Framework limitation → document in gap docs, don't fix in the language module

4. **Run all tests** after every change. The specific test command and count changes per language — write it into the prompt.

5. **Verify against real data** (start server, execute failing scenario, confirm fix).

6. **Don't add new capabilities.** Only fix what the report says is broken or missing. No gold-plating.

7. **Document what you can't fix.** Framework gaps go in gap docs, not in the language module.

8. **Append a fix summary** to the evaluation report when done. List what was fixed, what remains, and what was classified as a design decision. This summary is what the next evaluator will see (and know not to re-report).

   When the next round runs, the evaluator writes a **new numbered report** (e.g., `17-eval-report-3.md`). The previous round's report with its fix summary stays for reference. The evaluator should be told where previous reports are so they can check what was already fixed and not re-report known design decisions.

### What makes a good fix prompt

1. **It references the report by path, not content.** The agent reads the report at runtime. The prompt doesn't contain the report's findings.
2. **It's language-specific only in paths and commands.** E.g., "run tests in `lang-supabase/`" — not "fix the query processor's filter template resolution."
3. **It uses the triage framework.** Every finding goes through the same decision tree regardless of what it is.
4. **It preserves the spec nature.** The same prompt works for round 1, round 2, and round 3 of the loop. Only the report content changes between rounds.
5. **It appends a fix summary to the report.** This is how the loop converges — the next evaluator sees what was already fixed and doesn't re-report it. The fix summary becomes part of the report for the next round.

---

## Step 7: Re-evaluate

Launch another fresh agent with the same evaluator prompt. If the previous round found and fixed gaps, this round should pass clean. If new gaps appear, repeat the loop.

A typical language module needs 2–3 evaluation rounds before passing clean.

**The loop converges because:**
- Each round closes gaps, making the remaining gaps smaller and more specific
- Fresh agents can't carry assumptions from previous rounds
- Design decisions get documented, reducing confusion
- The grammar.yaml surface gets richer each round

---

## Step 8: Final Sign-off

The language module is ready when:

1. ✅ A fresh evaluator completes all test scenarios with no source code reads
2. ✅ No "gaps discovered" items remain
3. ✅ All "what didn't work" items are resolved or documented as design decisions
4. ✅ All tests pass (language module test suite + engine + grammar)
5. ✅ Real data flows work end-to-end (not just offline/mock)
6. ✅ Cross-language composition works (data crosses language boundaries)

---

## Applies to Playbooks Too

The same evaluation loop methodology applies to playbook creation. After building playbooks for a language module (following `docs/spec/13-playbook-creation.md`), run the loop with one key difference: the evaluator builds using **playbooks** (`vict playbooks`, `vict build-plan`) instead of raw commands (`vict add-piece`, `vict add-wire`).

The playbook YAML is the contract — same role as grammar.yaml for language evaluation. If the playbook's `reasoning` section doesn't explain something the evaluator needed, that's a doc gap. If the graph structure contradicts the types in grammar.yaml, that's a bug.

See `docs/spec/13-playbook-creation.md` Section 7 for the full playbook evaluation guide.

---

## Anti-patterns

**Don't let the builder evaluate their own work.** The builder knows too much. They'll skip steps, use undocumented knowledge, and miss gaps that a fresh agent hits immediately.

**Don't skip the triage step.** Not every evaluator finding is a bug. Some are design decisions. Fixing a design decision "because the evaluator didn't like it" creates inconsistency between the code and grammar.yaml.

**Don't add capabilities during the fix phase.** The fix phase closes gaps, not adds features. If the evaluator wants something that doesn't exist, that's a feature request for the next version, not a gap.

**Don't skip the re-evaluation.** The fix phase can introduce new gaps. Only a fresh agent can verify that fixes didn't break anything.

**Don't give the evaluator a pre-configured app.** The evaluator builds from scratch. If the creation guide and grammar.yaml can't get them there, that's a gap.

---

## File Locations

| File | Purpose |
|---|---|
| `docs/spec/11-language-creation.md` | How to build a language module |
| `docs/spec/12-evaluation-loop.md` | This document — how to evaluate one |
| `docs/spec/13-playbook-creation.md` | How to create playbooks for a language module |
| `docs/plan/phases/<N>-eval.md` | Evaluator prompt for phase N |
| `docs/plan/phases/<N>-eval-report-<R>.md` | Evaluator report for phase N, round R (numbered per round) |
| `docs/plan/phases/<N>-fix.md` | Fix prompt for phase N |
| `docs/spec/<N>-gap-documentation.md` | Framework gaps found during evaluation |