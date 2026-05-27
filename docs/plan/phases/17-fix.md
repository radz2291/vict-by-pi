# Phase 17 — Language Module Fix: @vict/lang-supabase

> **This is a spec, not a one-shot instruction.** It's written once and reused for every round of the evaluation loop. It reads whatever the latest evaluation report contains — it doesn't assume specific failures.
>
> **It's report-agnostic:** the prompt doesn't contain findings. The agent reads the report at runtime. The triage framework is the same regardless of what the report says.

Read the latest evaluation report. If no specific path is provided, ask the user. Reports are numbered per round: `docs/plan/phases/17-eval-report-1.md`, `17-eval-report-2.md`, etc. Always read the highest-numbered report.

Close every gap. Not just the critical ones — all of them.

---

## Rules

1. **Read the report first.** Every item in "What Didn't Work" and "Gaps Discovered" is a task.

2. **Triage every item before fixing.** Not everything the evaluator reports is a bug. Apply this decision framework:

   | Evaluator says... | Is it in grammar.yaml? | Verdict | Action |
   |---|---|---|---|
   | "X doesn't work" | Yes — guide/rules/descriptions explain why | **Design decision** | No fix needed. Add a note to the report: "By design, per grammar.yaml guide: <quote>" |
   | "X doesn't work" | No — not mentioned anywhere | **Gap** | Fix the code or add docs to grammar.yaml |
   | "I had to guess X" | Yes — it's in a type description or guide procedure | **Doc exists but unclear** | Improve the description in grammar.yaml so it's clearer |
   | "I had to guess X" | No — not documented | **Gap** | Add it to grammar.yaml (guide, rules, or type description) |
   | "X behaves wrong" | The behavior matches grammar.yaml but evaluator expected different | **Design decision** | No fix. Document the rationale if it's confusing |
   | "X behaves wrong" | The behavior contradicts grammar.yaml or contracts | **Bug** | Fix the processor code |
   | "X is impossible" | It requires engine/grammar/runtime changes | **Framework limitation** | Document in `docs/spec/17-gap-documentation.md` |

   **grammar.yaml is the contract.** It's the single source of truth for what the language is supposed to do. If grammar.yaml says one thing and the code does another, that's a bug in the code. If grammar.yaml doesn't say anything and the evaluator stumbled, that's a gap in grammar.yaml. If grammar.yaml says something the evaluator didn't like, that's a design decision.

3. **Fix in the right place based on the triage.**
   - Design decision → no code change, add rationale note to report
   - Doc unclear → update `lang-supabase/grammar.yaml` (descriptions, guide procedures, rules, edge-properties)
   - Doc missing (gap) → update `lang-supabase/grammar.yaml` and/or `src/types.ts`
   - Bug → fix the processor in `lang-supabase/src/processors/<type>.ts` or `grammar.ts`
   - Framework limitation → document in `docs/spec/17-gap-documentation.md`

4. **Run all tests after every change.**
   ```
   cd /Users/YBRJ/Desktop/RZ/Vict/lang-supabase && npx vitest run
   ```
   70 tests must pass. If you break one, fix it before moving on.

5. **Verify against the real database.** After fixing, start the server and re-test the failing scenario:
   ```
   cd /Users/YBRJ/Desktop/RZ/Vict && npx tsx runtime/src/cli.ts ./test-lang-app --port=4321
   cd /Users/YBRJ/Desktop/RZ/Vict/agent && npx tsx src/cli.ts --port=4321 execute <piece> --payload '<json>'
   ```
   The Supabase project has real data (7 messages, 3 conversations, 3 profiles). Use it.

6. **Also run framework tests** to confirm no regressions:
   ```
   cd /Users/YBRJ/Desktop/RZ/Vict/grammar && npm test
   cd /Users/YBRJ/Desktop/RZ/Vict/engine && npm test
   ```

7. **Don't add new capabilities.** Only fix what the report says is broken or missing. No gold-plating.

8. **Document what you can't fix.** If a gap requires framework changes (engine, grammar, runtime) that are out of scope, add it to `docs/spec/17-gap-documentation.md` with a clear explanation of what's needed.

9. **Clean up.** Delete any test rows you insert. The database should end with 7 messages, 3 conversations, 3 profiles. Reset blueprints to empty when done. Kill the server when done.

10. **Update the report.** When you're done, append a "Fix Summary" section to the same report file you read. List what you fixed and what remains. The next evaluator will write a new numbered report, so this summary stays with the round it fixes.

---

## This is done when

- All items in "What Didn't Work" are fixed or documented as framework gaps
- All items in "Gaps Discovered" are closed or documented as framework gaps
- All 70+ lang-supabase tests pass
- Engine and grammar tests pass (no regressions)
- A fresh re-run of the evaluation would pass clean