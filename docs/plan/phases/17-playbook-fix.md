# Phase 17 — Playbook Fix: @vict/lang-supabase

> **This is a spec, not a one-shot instruction.** It's written once and reused for every round of the playbook evaluation loop. It reads whatever the latest playbook evaluation report contains — it doesn't assume specific failures.
>
> **It's report-agnostic:** the prompt doesn't contain findings. The agent reads the report at runtime. The triage framework is the same regardless of what the report says.

Read the latest playbook evaluation report. If no specific path is provided, ask the user. Reports are numbered per round: `docs/plan/phases/17-playbook-eval-report-1.md`, `17-playbook-eval-report-2.md`, etc. Always read the highest-numbered report.

Close every gap. Not just the critical ones — all of them.

---

## Rules

1. **Read the report first.** Every item in "What Didn't Work" and "Gaps Discovered" is a task.

2. **Triage every item before fixing.** Not everything the evaluator reports is a bug. Apply this decision framework:

   | Evaluator says... | Is it in the playbook YAML? | Verdict | Action |
   |---|---|---|---|
   | "The reasoning didn't explain X" | X is covered but unclear | **Doc unclear** | Improve the reasoning section |
   | "I couldn't fill ${variable}" | The variable is in choices but not explained | **Doc unclear** | Improve the choices entry |
   | "The graph is wrong" | Graph matches design intent | **Design decision** | No fix. Document if confusing |
   | "The graph is wrong" | Graph contradicts the types in grammar.yaml | **Bug** | Fix the playbook graph |
   | "buildPlan failed" | The plan JSON was wrong — variable resolution issue | **User error** | Check if choices/reasoning could be clearer |
   | "buildPlan failed" | The plan JSON was correct — framework rejected it | **Framework gap** | Investigate and document |
   | "I needed a pattern that doesn't exist" | Not covered by any playbook | **Coverage gap** | Create a new playbook |
   | "I couldn't find a playbook by tag" | Tag is present but evaluator didn't see it | **Discovery issue** | Check tag naming, improve `when` descriptions |
   | "Variant produced broken graph" | Variant changes are correct per spec | **Design decision** | No fix. Document if confusing |
   | "Variant produced broken graph" | Variant changes produce invalid graph | **Bug** | Fix the variant changes |

   **The playbook YAML is the contract.** It's the single source of truth for what the pattern should produce. If the YAML says one thing and `buildPlan` does another, that could be a playbook bug or a framework gap. If the YAML doesn't explain something and the evaluator stumbled, that's a doc gap. If the evaluator didn't like a design decision, that's not a bug.

3. **Fix in the right place based on the triage.**
   - Doc unclear → update the playbook's `reasoning` or `choices` in the YAML file
   - Bug (playbook) → fix the graph, wires, or variant changes in the YAML file
   - Bug (processor) → fix the processor in `lang-supabase/src/processors/<type>.ts`
   - Coverage gap → create a new playbook entry in the appropriate YAML file
   - Framework gap → document in `docs/spec/17-gap-documentation.md`

4. **Run all tests after every change.**
   ```
   cd /Users/YBRJ/Desktop/RZ/Vict/lang-supabase && npx vitest run
   ```
   76 tests must pass. If you break one, fix it before moving on.

5. **Verify against the real database.** After fixing, start the server and re-test the failing scenario:
   ```
   cd /Users/YBRJ/Desktop/RZ/Vict && npx tsx runtime/src/cli.ts ./test-lang-app --port=4321
   cd /Users/YBRJ/Desktop/RZ/Vict/agent && npx tsx src/cli.ts --port=4321 playbooks
   npx tsx src/cli.ts --port=4321 playbook <name>
   npx tsx src/cli.ts --port=4321 build-plan --plan '<json>'
   ```
   The Supabase project has real data (7 messages, 3 conversations, 3 profiles). Use it.

6. **Also run framework tests** to confirm no regressions:
   ```
   cd /Users/YBRJ/Desktop/RZ/Vict/runtime && npx vitest run
   ```

7. **Don't add new playbooks unless the report identifies a coverage gap.** Only fix what the report says is broken or missing. No gold-plating.

8. **Document what you can't fix.** If a gap requires framework changes (engine, grammar, runtime) that are out of scope, add it to `docs/spec/17-gap-documentation.md` with a clear explanation of what's needed.

9. **Clean up.** Delete any test rows you insert. The database should end with 7 messages, 3 conversations, 3 profiles. Reset blueprints to empty when done. Kill the server when done.

10. **Update the report.** When you're done, append a "Fix Summary" section to the same report file you read. List what you fixed and what remains. The next evaluator will write a new numbered report, so this summary stays with the round it fixes.

---

## This is done when

- All items in "What Didn't Work" are fixed or documented as framework gaps
- All items in "Gaps Discovered" are closed or documented as framework gaps
- All 76+ lang-supabase tests pass
- Runtime tests pass (no regressions)
- Playbook YAML files parse correctly (`vict playbooks` lists all entries)
- A fresh re-run of the playbook evaluation would pass clean
