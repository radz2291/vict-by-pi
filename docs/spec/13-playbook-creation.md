# Vict — Playbook Creation Guide

A guide for creating playbooks for a new language module. Read this after you've built and evaluated your language module following `docs/spec/11-language-creation.md`.

**The format reference** (field types, YAML structure, variant mechanics) lives in `docs/spec/09-playbook.md`. This document is *how to design and create* good playbooks — not how they work mechanically.

---

## The Model

A language module gives agents types. Playbooks give agents patterns.

Without playbooks, an agent reads `grammar.yaml`, sees `query` and `mutation`, and guesses: "I'll wire source → query → sink." That works. But what about error handling? What about realtime events that trigger queries? What about upload → metadata insertion?

Playbooks encode these decisions so the agent doesn't reinvent them. The playbook says *why* each piece exists, *what* the agent must decide, and *how* variants modify the pattern. The agent fills in `${variables}` and calls `buildPlan`.

```
Without playbooks:  read grammar → guess combinations → debug → redo
With playbooks:    read catalog → pick pattern → fill variables → buildPlan → test
```

---

## Section 1: When to Create Playbooks

Not every language needs playbooks. The test: **will agents build the same flows repeatedly using your types?**

### Decision matrix

| Language characteristic | Playbooks? | Why |
|---|---|---|
| Types that combine into common flows (query → transform → output) | **Yes** | Agents repeat these patterns across apps |
| Types that wrap an external API with multiple operations | **Yes** | The API surface is large; patterns narrow it |
| Simple linear pipeline (entry → process → output) | **Maybe** | If the pipeline is obvious from grammar types alone, playbooks add little |
| Declarative or structural language (layout, config) | **No** | No flow patterns to encode |

### Real examples

| Language | Playbooks? | Reasoning |
|---|---|---|
| `@vict/lang-app` | ✅ 8 patterns | 8 types with many combinations: search, pipeline, store, notification, approval, parallel, error routing |
| `@vict/lang-ai` | ❌ | 4 types in a simple pipeline (chat-input → agent → chat-store). Obvious from grammar. |
| `@vict/lang-supabase` | ✅ needed | 5 types with non-obvious combinations: query filters, mutation operations, realtime event routing, storage upload chains |
| `@vict/lang-space` | ❌ | Declarative layout language. No execution flow. |

---

## Section 2: The General Path

The default approach. Start here. Use other paths only if this demonstrably isn't enough.

### One playbook per decision

A playbook captures one *decision an agent would otherwise guess at*. Not per table. Not per schema. Per meaningful architectural choice.

**Good playbook:** "query a table, handle errors, output results" — the agent would need to decide: error wire or no error wire? Sink or downstream function? This playbook makes that decision for them.

**Bad playbook:** "query the messages table where conversation_id equals the payload's conversationId" — this is specific to one schema. Not reusable across projects.

### The structure

```yaml
- name: descriptive-pattern-name    # kebab-case, search-friendly
  tags: [query, sink, error-handling]  # all types used, plus cross-cutting concerns
  when: |
    Plain English: when should an agent consider this pattern?
    Be specific enough to distinguish from other patterns.
  reasoning: |
    Step-by-step: why does each piece exist?
    What must the agent decide at each step?
    This is the decision tree — the agent reads it before filling variables.
  graph:
    pieces:
      - id: ${variable-name}       # semantic role, not concrete value
        type: source                # concrete type from grammar.yaml
        does: "${human-readable description}"
      # ... one piece per role in the pattern
    wires:
      - from: ${entry}
        to: ${query}
  choices:
    - "${variable-name}: what should the agent decide here?"
  variants:
    - name: common-modification
      when: "when does this variant apply?"
      changes: [ ... ]
```

### Rules for the general path

**`${variables}` are roles, not values.** `${entry}`, `${query}`, `${output}` describe *what the piece does in the pattern*, not what specific thing it will become. The agent decides: `${entry}` → `search-input`.

**One variant for the most common fork.** If there's a second common modification, add a variant. If there are three or more, consider whether the pattern should be two playbooks instead.

**Tags reference types plus cross-cutting concerns.** Include all types from the graph, plus tags like `error-handling`, `cross-language`, `realtime`, `storage` — anything an agent might search for.

**`when` distinguishes this pattern from others.** If two playbooks have similar `when` descriptions, they're probably the same pattern. Merge them or differentiate clearly.

---

## Section 3: Specific and Complex Paths (Optional)

Escape hatches. Only use when the general path demonstrably isn't enough.

### Specific path: one playbook per use case

For languages with very narrow, well-known patterns where the schema is predictable.

```yaml
# Example: an IoT language where every sensor has the same pattern
- name: temperature-threshold-alert
  tags: [sensor, threshold, alert]
  when: "Monitor a temperature sensor and alert when it exceeds a threshold"
  graph:
    pieces:
      - id: ${sensor}
        type: sensor
        does: "Temperature reading"
      - id: ${check-threshold}
        type: function
        does: "Check if temperature exceeds limit"
      - id: ${alert}
        type: function
        does: "Send alert"
```

Use when: the domain has a fixed vocabulary of well-known scenarios and agents need exact matches, not adaptable templates.

Risk: proliferation. Ten schemas × five operations = fifty playbooks. Maintenance burden.

### Complex path: deep variant trees

For languages where one base pattern genuinely has many common modifications.

```yaml
- name: data-access
  variants:
    - name: single-table
    - name: joined-tables
    - name: with-realtime
    - name: with-auth
    - name: with-error-handling
    - name: with-error-handling-and-realtime
```

Use when: the base graph is identical but agents consistently need different modifications, and the number of combinations is manageable (under 8 variants).

Risk: navigation complexity. The agent reads the variant list and must choose correctly. Each variant adds a decision point.

### When to switch paths

Start with the general path. If evaluators report:
- "I couldn't find a pattern for my specific use case" → consider specific path for that use case
- "I had to modify the pattern heavily" → consider adding a variant
- "There are too many variants to choose from" → split into separate playbooks

The evaluation loop tells you which path is needed.

---

## Section 4: Designing a Playbook

### Variant vs separate playbook

| Situation | Decision | Why |
|---|---|---|
| Graph structure is the same, one piece changes | **Variant** | Same reasoning, same decision tree, one modification |
| Graph structure changes significantly (different entry type, different flow direction) | **Separate playbook** | Different reasoning, different decisions |
| The `when` descriptions diverge | **Separate playbook** | They serve different use cases |
| An agent would search for these by different tags | **Separate playbook** | Discovery is different |

**Rule of thumb:** if you can't describe the variant's `when` without referencing the base playbook, it's a variant. If the variant stands on its own, it's a separate playbook.

### How many `${variables}`

**Minimum:** one per piece in the graph. The agent must name every piece.

**Maximum:** enough that the pattern is reusable across projects, not so many that the agent can't fill them all.

**Good variable count:** 3–6 for a typical pattern. More than 8 suggests the pattern is too complex — split it.

**Each variable appears in choices:** every `${variable}` must have a corresponding entry in `choices` that tells the agent what to decide. No orphan variables.

### What makes a good `reasoning` section

The `reasoning` section is the decision tree. An agent reads it and knows *why* each piece exists and *what* to decide.

**Good reasoning:**
```
1. Data arrives from outside the graph → need an entry point (source)
2. Query the database → need a query piece with table and filter
3. Results need to go somewhere → sink for display, or function for further processing
4. Database queries can fail (RLS, connection) → add error wire if failures are expected

Decision points:
- What table? → set query.table
- Dynamic filters? → use {{payload.field}} templates
- Error handling? → add error wire to a function with write behavior
```

**Bad reasoning:**
```
1. Source produces data
2. Query processes it
3. Sink outputs it
```

The bad version tells the agent *what* happens (they can see that from the graph). The good version tells them *why* and *what to decide*.

### When NOT to create a playbook

- The flow is obvious from the grammar types alone (source → function → sink is self-evident)
- The types don't combine in interesting ways (a declarative language with no execution flow)
- Every use case is unique — there are no repeating patterns
- The language has fewer than 3 types and only one obvious combination

If the evaluation loop shows agents building correct flows without playbooks, you don't need them.

---

## Section 5: Cross-Language Playbooks

### Where cross-language playbooks live

**In the language that contributes the domain expertise.**

A "query a table and return results" playbook lives in `lang-supabase/playbooks/` because Supabase owns the `query` type. Even though the graph uses `source` and `sink` from `lang-app`.

```yaml
# lang-supabase/playbooks/data-access.yaml
- name: query-with-error-handling
  tags: [source, query, sink, error-handling, cross-language]
  graph:
    pieces:
      - id: ${entry}
        type: source          # from lang-app
        does: "${what triggers the query}"
      - id: ${query}
        type: query           # from lang-supabase
        does: "${what data to fetch}"
      - id: ${output}
        type: sink            # from lang-app
        does: "${what happens with results}"
```

**Why this works:** The runtime scans all languages' `playbooks/` directories and merges them into one catalog. An agent searching for `query` finds this pattern regardless of which language contributes it.

**What if the other language isn't loaded?** `buildPlan` fails with a type validation error — "type `source` not found." This is correct: the pattern can't work without `lang-app`. The agent either loads the missing language or picks a different pattern.

### Tagging for cross-language discovery

Add `cross-language` as a tag on any playbook that uses types from multiple languages. This lets agents filter: "show me patterns that cross language boundaries."

Don't tag which languages are required — the types themselves make that clear. An agent who sees `source` + `query` in the tags knows they need `lang-app` and `lang-supabase`.

### Same-language playbooks

Patterns that only use types from one language are the common case. `lang-app`'s existing playbooks (search, pipeline, store, notification, etc.) only use `lang-app` types. No `cross-language` tag needed.

---

## Section 6: Coverage

How do you know when you have enough playbooks? Four coverage categories.

### 1. Per-type coverage

Every type in `grammar.yaml` must appear in at least one playbook's graph.

**Why:** If `storage` never shows up in any playbook, agents have no starting point for file operations. They must build from scratch, defeating the purpose of playbooks.

**Test:** list all type names in `grammar.yaml`. For each, search `vict playbooks` for that type in the tags. Any type with zero matches is a coverage gap.

### 2. Entry point coverage

Every entry-point type (types that can receive data from outside the graph) must have a playbook showing what to wire downstream.

**Why:** Entry points trigger flows. If `realtime` is an entry point but no playbook shows `realtime → query` or `realtime → mutation`, agents don't know what to do after receiving an event.

**Test:** for each entry-point type, check that at least one playbook has that type as the first piece in the graph (or as a piece with no incoming wires).

### 3. Error handling coverage

For types that can fail (external calls, database operations, API requests), at least one playbook must show the error path.

**Why:** Error handling is the most common thing agents get wrong. If `query` can fail (RLS denial, connection error) but no playbook shows `query → error-handler`, agents will build flows that silently swallow errors.

**Test:** for each type with `sideEffects: full`, check that at least one playbook either includes an error piece in the base graph or has an error-handling variant.

### 4. Cross-language coverage

If your language is designed to compose with other languages, at least one playbook must demonstrate a cross-language flow.

**Why:** `lang-supabase` is useless alone — it needs `source` from `lang-app` to trigger queries. Without a cross-language playbook, agents don't know how to bridge the languages.

**Test:** if your `grammar.yaml` has `connectsTo` rules that reference types from other languages, at least one playbook must use types from both languages.

### Coverage is not completeness

Meeting all four categories means agents have a starting point for every type. It does NOT mean you've covered every possible combination. `query + mutation` might be a common pattern that's not in any playbook — that's fine. Coverage means *every type has at least one example flow*, not *every combination is encoded*.

New patterns get added when evaluators report "I couldn't find a pattern for X" — that's a coverage gap to fill.

---

## Section 7: Evaluating Playbooks

The same evaluation loop methodology from `docs/spec/12-evaluation-loop.md` applies to playbooks.

### What changes for playbook evaluation

| Aspect | Language evaluation | Playbook evaluation |
|---|---|---|
| Agent can read | grammar.yaml, types.ts, creation guide | grammar.yaml, playbook YAML entries |
| Agent builds with | `vict add-piece`, `vict add-wire` | `vict playbooks`, `vict build-plan` |
| Agent cannot read | any source code | any source code |
| The contract | grammar.yaml | playbook YAML (when, reasoning, graph, choices) |
| What's tested | every type, every property, every flow | every playbook, every variant, every ${variable} |

### Evaluation scenarios

For each playbook, the evaluator tests:

1. **Discovery** — can they find the playbook by searching tags? Does the `when` description match their task?
2. **Understanding** — does the `reasoning` section explain why each piece exists? Can they fill in `${variables}` without guessing?
3. **Building** — does `vict build-plan` apply cleanly? Do all pieces and wires get created?
4. **Executing** — does the built flow work with real data? Does the output match expectations?
5. **Variants** — if a variant exists, can they apply it? Does the merged graph make sense?
6. **Cross-language** — if the playbook crosses languages, does the flow work when both languages are loaded?
7. **Coverage gaps** — is there a type or pattern they expected to find but couldn't?

### Report format

Same structure as language evaluation:

- **What Worked** — exact playbook names, exact `buildPlan` commands, exact results
- **What Didn't Work** — what the evaluator expected, what actually happened
- **Gaps Discovered** — what was missing from the playbook surface
- **Overall Assessment** — Ready / Partially Working / Broken

### Triage framework

Same triage as language evaluation, with the playbook YAML as the contract:

| Evaluator says... | Is it in the playbook YAML? | Verdict | Action |
|---|---|---|---|
| "The reasoning didn't explain X" | X is covered but unclear | **Doc unclear** | Improve the reasoning section |
| "I couldn't fill ${variable}" | The variable is in choices but not explained | **Doc unclear** | Improve the choices entry |
| "The graph is wrong" | Graph matches design intent | **Design decision** | No fix. Document if confusing |
| "The graph is wrong" | Graph contradicts the types in grammar.yaml | **Bug** | Fix the playbook graph |
| "buildPlan failed" | Types from another language not loaded | **Expected behavior** | Note in playbook `when` that both languages are needed |
| "I needed a pattern that doesn't exist" | Not covered by any playbook | **Coverage gap** | Create a new playbook |

### Convergence

Same as language evaluation: 2–3 rounds typically converge. Each round closes gaps, adds coverage, improves reasoning. The loop ends when a fresh evaluator can build a working app for every test scenario using only playbooks.

---

## Section 8: File Organization

### Directory structure

```
lang-<domain>/
  playbooks/
    <category>.yaml       ← group related patterns in one file
```

### Grouping by category

Each YAML file contains an array of playbook entries. Group by domain or flow type:

- `data-access.yaml` — patterns for reading and writing data
- `realtime.yaml` — patterns for event-driven flows
- `error-handling.yaml` — patterns for error routing
- `storage.yaml` — patterns for file operations

**Rule of thumb:** 3–8 playbooks per file. If a file grows beyond 10 entries, consider splitting by sub-domain.

### Naming conventions

- **File names:** kebab-case, domain-descriptive (`data-access.yaml`, not `patterns.yaml`)
- **Playbook names:** kebab-case, pattern-descriptive (`query-with-error-handling`, not `pattern-1`)
- **Variable names:** role-descriptive (`${entry}`, `${query}`, `${output}`, not `${x1}`, `${x2}`)
- **Variant names:** modification-descriptive (`with-error-handling`, `with-realtime`, not `variant-a`)

---

## Section 9: Quick Reference

### "Should I create a playbook for this?"

```
"Is this a pattern agents will repeat?"         → Yes, create it
"Is this obvious from the grammar types?"        → No, skip it
"Is this specific to one schema/project?"        → No, generalize or skip
"Does the graph use types from one language?"     → Standard playbook
"Does the graph use types from two languages?"    → Cross-language playbook, tag it
```

### "How many playbooks should my language have?"

| Language size | Expected playbook count |
|---|---|
| 2–3 types, simple flows | 0–3 (or none if obvious) |
| 4–6 types, moderate complexity | 4–8 |
| 7+ types, complex combinations | 8–15 |

More than 15 playbooks suggests either the language is too broad or some playbooks should be merged.

### "What's the evaluation checklist?"

```
[ ] Every type in grammar.yaml appears in at least one playbook
[ ] Every entry-point type has a downstream pattern
[ ] Every type with sideEffects:full has an error-handling playbook or variant
[ ] Cross-language types have at least one cross-language playbook
[ ] Fresh evaluator builds working flows using only playbooks + grammar.yaml
[ ] No evaluator needed to read source code
```
