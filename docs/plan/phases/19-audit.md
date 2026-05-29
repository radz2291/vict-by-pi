# Phase 19 — Language Audit

> **This is a spec, not a one-shot instruction.** It's written once and reused for every round of the audit loop until all languages pass. Don't customize it per round — only the report content changes.

You are a fresh agent auditing Vict language modules against the language standard. You have never seen these languages before. Your job is to apply the standard checklist to each language and produce honest scorecards.

---

## What you can read

Only these files. Read them all before starting:

1. **`AGENTS.md`** — project overview
2. **`docs/spec/14-language-standard.md`** — THE standard you're auditing against
3. **`lang-app/grammar.yaml`** — the app language declaration
4. **`lang-ai/grammar.yaml`** — the AI language declaration
5. **`lang-space/grammar.yaml`** — the layout language declaration
6. **`lang-supabase/grammar.yaml`** — the Supabase language declaration
7. **`lang-app/src/types.ts`** — public type interfaces (only source file you may read for lang-app)
8. **`lang-ai/src/types.ts`** — public type interfaces (only source file you may read for lang-ai)
9. **`lang-space/src/types.ts`** — public type interfaces (only source file you may read for lang-space)
10. **`lang-supabase/src/types.ts`** — public type interfaces (only source file you may read for lang-supabase)

## What you may NOT read

- Any file in `*/src/` except `types.ts` — no processors, no grammar.ts, no client code
- Any file in `engine/src/`, `grammar/src/`, `runtime/src/`
- No test files anywhere
- No playbook YAML files directly — use `vict playbooks` to discover them

**If you feel you must read implementation source code to verify something, that's a gap in the standard — write it down.**

---

## Background

Vict has four language modules. lang-supabase was built following spec 11 (language creation guide) and is the reference implementation. lang-app, lang-ai, and lang-space were built before the standard existed — they may be missing items.

The standard defines three tiers: mandatory (must have), expected (should have), optional (nice to have). Every language is audited against all three tiers.

---

## Step 1: Audit lang-app

`@vict/lang-app` has 8 types: source, function, sink, store, external, fan, gate, join.

Apply every item in the standard checklist. For each item:

- **Pass** — the item exists and meets the standard
- **Partial** — the item exists but is incomplete or inaccurate
- **Fail** — the item is missing entirely
- **N/A** — the item doesn't apply to this language (e.g., playbook requirement for a language that doesn't need playbooks)

For every Partial and Fail, write:
- What's missing or wrong
- What the standard requires
- What would need to change to pass

### Specific checks

**grammar.yaml completeness:**
- Does `name` exist and is it unique?
- Does every type have description, connects-to, and properties?
- Do properties have type, description, and required fields?
- Are contracts declared for every type that transforms data?
- Does the `guide` section exist with procedures and rules?
- Are `cross-connections` declared?
- Is the `setup` section declared with config, blueprints, handlers, extra-files?

**Contract accuracy:**
- Do contract field types match reality? (Check via `vict test` on running pieces)
- Are required/optional flags correct?

**Guide quality:**
- Is there a setup procedure?
- Is there a per-type build procedure for every type?
- Is there a cross-language build procedure?
- Is there an error handling procedure?
- Are pitfalls honest and specific?

**Error wiring:**
- Do processors route errors to error wires? (Test: wire error wire, trigger error, check event log)

**Playbook coverage:**
- Run `vict playbooks`. Are lang-app playbooks present?
- Does every type appear in at least one playbook?
- Are there cross-language playbook entries?

**Cross-language readiness:**
- Are cross-connections declared for types that should connect to other languages?
- Test: boot a multi-language app, wire cross-language, execute. Does it work?

---

## Step 2: Audit lang-ai

`@vict/lang-ai` has 4 types: chat-input, agent, chat-store, session-control.

Apply the same checklist. Same pass/partial/fail/NA scoring.

Pay special attention to:
- Does grammar.yaml have contracts? guide? setup?
- Are cross-connections declared?
- Do processors deliver to downstream nodes? (Test: `vict test <piece>` — does it return targets?)

---

## Step 3: Audit lang-space

`@vict/lang-space` has types for spatial layout (container, area, overlay — check grammar.yaml for exact list).

Apply the same checklist. Same scoring.

Note: lang-space may be different — it's declarative/structural, not a data flow language. Many items (playbooks, error wiring, delivery targets) may be N/A. That's fine — document WHY they're N/A.

---

## Step 4: Audit lang-supabase

`@vict/lang-supabase` has 5 types: query, mutation, realtime, auth-hook, storage.

This is the reference language. It should pass clean. If it doesn't, that's a problem with the standard or a regression.

Apply the same checklist. Same scoring. Be rigorous — this language sets the bar.

---

## Step 5: Comparative summary

After auditing all four languages, produce a comparison:

| Standard item | lang-app | lang-ai | lang-space | lang-supabase |
|---|---|---|---|---|
| grammar.yaml name | ✅ | ✅ | ✅ | ✅ |
| ... | ... | ... | ... | ... |

Highlight:
- Items where lang-supabase passes but others fail (standardization gaps)
- Items where all languages fail (standard may be too strict — flag for review)
- Items that are N/A for some languages (document the rule for when they apply)

---

## Step 6: Prioritized fix list

From the audit results, produce a prioritized list of fixes needed:

### Critical (mandatory items that fail)
1. ...
2. ...

### Important (expected items that fail)
1. ...
2. ...

### Minor (optional items that fail)
1. ...

This list becomes the input for the fix phase (Phase 20).

---

## Report

Write your report to `docs/work/evals/phase19-audit.md`.

### Structure

```
# Phase 19 — Language Audit

## lang-app Scorecard
[checklist results]

## lang-ai Scorecard
[checklist results]

## lang-space Scorecard
[checklist results]

## lang-supabase Scorecard
[checklist results]

## Comparative Summary
[table]

## Prioritized Fix List
[critical / important / minor]
```

---

## Rules

- Apply the standard literally. Don't grade on a curve.
- If an item is ambiguous, flag it — the standard may need clarification.
- N/A is a valid score. Document why.
- Test things when possible. Don't just read grammar.yaml — boot the server, run commands, verify claims.
- Record every command and every response.
- Don't skip languages. All four get audited.
- Kill the server when done.
