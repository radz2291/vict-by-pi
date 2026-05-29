# Phase 23 — Consumption Fix

> **This is a spec, not a one-shot instruction.** It's written once and reused for every round of the fix loop. It reads whatever the latest validation report contains.

Read the latest validation report at `docs/work/evals/phase23-results.md`. If there are multiple rounds, always read the highest-numbered.

Close every gap. Not just the critical ones — all of them.

---

## Rules

1. **Read the report first.** Every item in "What Didn't Work" and "Gaps Discovered" is a task.

2. **Triage every item before fixing.**

   | Evaluator says... | Verdict | Action |
   |---|---|---|
   | "The guide doesn't explain X" | **Doc gap** | Add the explanation to `docs/spec/15-app-consumption.md` |
   | "The guide says X but Y happened" | **Doc inaccurate** | Fix the guide to match reality |
   | "`vict init` didn't generate X" | **Scaffold bug** | Fix `agent/src/scaffold.ts` |
   | "`vict init` generated wrong X" | **Scaffold bug** | Fix `agent/src/scaffold.ts` |
   | "Command X doesn't exist" | **Feature gap** | Add to `agent/src/cli.ts` or document as limitation |
   | "Playbook X is missing" | **Coverage gap** | Add playbook following spec 13 |
   | "Cross-language flow didn't work" | **Framework gap** | Document in `docs/spec/17-gap-documentation.md` |
   | "I had to read source code to understand X" | **Doc gap** | Add explanation to consumption guide |

   **The consumption guide is the primary fix target.** Most gaps are missing or unclear guidance. Scaffold bugs are secondary. Framework gaps are documented, not fixed.

3. **Fix in the right place.**
   - Doc gap/inaccurate → update `docs/spec/15-app-consumption.md`
   - Scaffold bug → fix `agent/src/scaffold.ts`
   - CLI feature → add to `agent/src/cli.ts`
   - Playbook coverage → create playbook in appropriate language's playbooks/
   - Framework gap → document in `docs/spec/17-gap-documentation.md`

4. **Run all tests after every change.**
   ```bash
   cd /Users/YBRJ/Desktop/RZ/Vict/agent && npm test
   ```
   Then run all packages:
   ```bash
   for pkg in engine grammar lang-app lang-ai lang-space lang-supabase runtime agent; do
     echo "=== $pkg ===" && cd /Users/YBRJ/Desktop/RZ/Vict/$pkg && npm test
   done
   ```

5. **Don't change the engine, grammar, or runtime packages.** Fix scope is:
   - `docs/spec/15-app-consumption.md`
   - `agent/src/scaffold.ts`
   - `agent/src/cli.ts`
   - Playbook files in language directories

6. **Document what you can't fix.** Framework gaps go to `docs/spec/17-gap-documentation.md`.

7. **Update the report.** Append a "Fix Summary" section listing what you fixed and what remains.

---

## This is done when

- Every "What Didn't Work" item is fixed or documented
- Every "Gaps Discovered" item is closed or documented
- All tests pass in all packages
- The consumption guide covers every scenario the evaluator attempted
- A fresh re-run of the validation would pass clean
