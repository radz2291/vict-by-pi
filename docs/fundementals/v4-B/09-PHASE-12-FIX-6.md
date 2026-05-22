# Phase 12 Fix 6 — Documentation Gaps (Behavior/Handler Precedence + Fan Context Loss)

## Two documentation gaps found in Phase 12 field test

### Gap 1: Behavior replaces handler (not additive)

**What happened:** The agent put both a handler AND a route behavior on one piece, expecting both to run. The behavior took over and the handler never ran. This caused a debugging loop in Step 5.

**Why it happened:** The guide says "One verb per behavior. Multiple steps = write a handler" — this reads as advice, not as a hard rule. The agent interpreted it as "behaviors are for simple things, handlers are for complex things" rather than "behaviors and handlers are mutually exclusive."

**The fix:** In `lang-app/grammar.yaml`, find the guide section and add an explicit rule.

Find the existing guide rules and add:

```yaml
- title: Behavior and handler precedence
  content: |
    A function piece can have a handler OR a behavior — never both.
    If both are specified, the behavior takes precedence and the handler will NOT execute.
    Use behaviors (map, call, write, route, pick, default, template) for built-in operations.
    Use handlers for custom logic that behaviors can't express.
    If you need both a built-in operation AND custom logic, use two function pieces in sequence.
```

Also check if the `brief()` response includes this rule. If the guide section is already included in `brief()`, this new rule will appear automatically. If not, ensure the guide rules are part of the briefing.

### Gap 2: Fan strips parent context

**What happened:** When a gate-resumed payload (with merged fields like `manager`, `approved`) passed through a fan, the top-level merge fields were lost because fan only wraps array elements.

**Why it happened:** This is expected behavior given fan's documented output format: `{[as]: element, __fanIndex, __fanTotal}`. But it's a subtle gotcha when composing gates with fan/join pipelines — the merged context from gate resume is silently dropped.

**The fix:** In `lang-app/grammar.yaml`, add a note to the guide about this composition pattern.

```yaml
- title: Gate + Fan composition
  content: |
    When a gate-resumed payload passes through a fan, only the array being split
    is preserved in each item. Top-level fields from the gate merge (like manager,
    approved, rejectedBy) are NOT carried through.
    If you need context from the gate merge in downstream pieces after a join,
    include the needed fields inside the array items before the fan, or use a
    function after the join to re-attach context from a store.
```

## Where to make the changes

Both changes go in `lang-app/grammar.yaml`, in the `guide` section.

1. Read the file and find the `guide:` section
2. Find the `rules:` array under guide
3. Add both new rules as new entries

## Also check: is the guide included in brief()?

Read `agent/src/briefing.ts` and verify the guide section is returned by `brief()`. If it's already included, the new rules will appear automatically when agents call `brief()`.

If the guide is NOT included in `brief()`, that's a separate gap — the guide rules should be part of the briefing so agents don't have to read grammar.yaml separately.

## Tests

No code tests needed — these are documentation changes. Verify by:

1. Starting a test server
2. Calling `GET /grammar` or `operator.brief()`
3. Checking that the new rules appear in the guide section
4. Reading grammar.yaml and confirming the rules are there

## What NOT to do

- Do NOT change the function processor behavior — behavior replacing handler is correct and intentional
- Do NOT change the fan processor to preserve context — that would change the output format contract
- Do NOT over-document — the two rules above are sufficient. Don't write a novel about edge cases.
