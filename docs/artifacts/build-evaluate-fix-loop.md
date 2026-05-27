# The Build → Evaluate → Fix Loop

## When to use

Any feature that claims to be "easy to use." Any API surface. Any system where the consumer is different from the builder. Any time someone says "this should work" without proof.

## The pattern

```
Build   → Hand to someone with zero context → Watch them use it → Fix what broke → Repeat
```

The evaluator must be fresh — no context from the building phase. If the evaluator knows how the system is supposed to work, the evaluation is compromised.

## The loop interface

This loop is a persistent prompt. Give it to an agent (or a person) and it produces an honest report. Feed the report to the builder. Repeat until clean.

### The evaluator prompt

```
You are evaluating [SYSTEM]. You have never seen it before.
Your job is to test whether [CAPABILITY] works — not by reading code,
but by using it as it's designed to be used.

What you can read:
- [PROJECT OVERVIEW DOC]
- [TYPE DEFINITIONS / API REFERENCE]

You may NOT read implementation source code.
If you feel you must read source to understand how something works,
that's a gap — write it down.

Your task:

1. Understand the landscape
   - What's available? List everything.
   - Does the output make sense? Is anything confusing?

2. Build something simple (same-domain)
   - Follow the happy path.
   - Does it work? Record every command and response.

3. Build something complex (cross-domain / composition)
   - Combine multiple capabilities.
   - Does it work without special handling?

4. Execute and verify
   - Run the full flow.
   - Does data reach the end? Any silent failures?

5. Debug across boundaries
   - Test in isolation. Trace. Diagnose.
   - Do the tools work across the full scope?

6. Validate the surface
   - Check the discovery/validation tooling.
   - Does it catch real problems? Are errors clear?

Report format:
- What worked (specific, with commands)
- What didn't work (specific, with commands and expected vs actual)
- Gaps discovered (anything that forced you to read source or guess)
- Overall assessment (ready / partially working / broken)
```

### The builder prompt

```
Read the latest evaluation report.
Close every gap. Not just the critical ones — all of them.
Run all tests after every change.
Verify against the evaluation checklist yourself.
If anything doesn't work, fix it and loop.
This is done when a fresh re-run of the evaluation passes clean.
```

## How to use it

1. Give the evaluator prompt to a fresh agent. Get a report.
2. Give the report + builder prompt to a fixing agent. Let it work.
3. Give the evaluator prompt to another fresh agent. Get a new report.
4. If clean → done. If gaps → back to step 2.

No document updates between iterations. The prompts stay the same. Only the results change.

## Why it works

- **Fresh eyes catch what builders can't see.** The builder knows how it's supposed to work. The evaluator discovers how it actually works.
- **Reports accumulate truth.** Each iteration closes gaps. The remaining gaps get smaller and more specific.
- **No theory.** You never predict what will break. You test. The failures are always specific, unexpected, and impossible to predict from design alone.
- **Honest density.** The evaluator can't read source code. If the surface doesn't explain itself, that's a real gap — not a documentation problem.

## Example from this project

| Iteration | What the evaluator found | What got fixed |
|---|---|---|
| Run 1 | No multi-language boot, no cross-language edges, edit broken | CLI multi-boot, MultiAppInstance parity |
| Run 2 | Package resolution broken, duplicate pieces, raw JS errors | Monorepo resolution, dedup, validation |
| Run 3 | Pass-through doesn't propagate, brief missing types | Lang-ai processor targets, brief attribution |
| Run 4 | Everything works. Clean pass. | Nothing. Done. |

Each run was a fresh agent. Each report was specific. Each fix was targeted. The loop converged in 4 iterations with zero theorizing.
