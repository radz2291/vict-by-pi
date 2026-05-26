# Playbook Authoring Guide

## What you're creating

A standalone guide at `docs/playbook-guide.md` that teaches playbook authors how to create patterns that AI agents can discover, understand, and use effectively. This is a craft guide, not a spec — it's about how to write good playbooks, not about the API.

## Who reads this

Two audiences:
1. **Framework developers** adding built-in playbooks to `lang-app/playbooks/`
2. **App developers** creating custom playbooks that the agent can discover via `vict playbooks`

The guide must be actionable — an author should be able to write a new playbook pattern after reading this.

## Source material

Read these files before writing:

```
lang-app/playbooks/data-flow.yaml      ← 4 patterns, multiple variants
lang-app/playbooks/control-flow.yaml   ← 2 patterns, variants with conditions
lang-app/playbooks/error-handling.yaml ← 2 patterns, composability focus
agent/src/types.ts                     ← PlaybookPiece, PlaybookWire, PlaybookVariant types
runtime/src/playbook-loader.ts          ← how playbooks are loaded and served
```

Also read these eval results for real agent interactions with playbooks:

```
docs/work/evals/phase13-results-v2.md   ← PASS: 5/5 features, best practices confirmed
docs/work/evals/phase13-results.md        ← latest eval: what worked, what friction
```

## Structure of the guide

### 1. What is a Playbook Pattern?

One paragraph. A reasoning package: when to use it, why it's structured that way, what the graph looks like, and what decisions the agent needs to make.

### 2. The YAML Structure

Document each field with examples:

```yaml
- name: pattern-name          # kebab-case, unique across all playbooks
  tags: [tag1, tag2, ...]     # for categorization and search
  when: |                     # WHEN to use this pattern — the agent's discovery hook
    Natural language description of the task shape this pattern solves.
  reasoning: |                # WHY the graph is structured this way
    Numbered decision steps.
    Decision points.
    Context notes.
  graph:                      # WHAT to build — the graph template
    pieces: [...]
    wires: [...]
  choices: [...]              # WHAT the agent needs to decide
  variants: [...]             # HOW to adapt the pattern
```

For each field, explain:
- **`name`**: kebab-case, descriptive, unique. Example: `search-with-external-api`, not `search` or `pattern1`.
- **`tags`**: pick from the set of grammar types and common patterns. Include the core types used (source, function, sink, store, fan, gate, join) plus any behavioral tags (error-handling, notification, branching).
- **`when`**: This is the agent's search query match. Write it as a description of the TASK, not the PATTERN. "The task needs to send a notification" not "This pattern sends notifications". The agent reads `when` to decide if this pattern matches its task.
- **`reasoning`**: The decision tree. Numbered steps. Every `${variable}` should be explained. Every connection should be justified. Decision points should surface the key choices. Context notes should warn about non-obvious behavior (fan strips context, write behavior vs wire).
- **`graph`**: The base structure using `${variables}` for IDs and descriptions. Every `${variable}` must appear in `choices`.
- **`choices`**: One entry per `${variable}`. Each is a question: `"${variable}: what is this piece?"` or a decision: `"${variable}: handler or behavior?"`. The agent fills these in.
- **`variants`**: Named modifications. Each has `when` (when to use this variant), and `changes` (add/remove pieces/wires).

### 3. Variable Naming

**Rules:**
- Use `${variable}` syntax for IDs, descriptions, behavior configs, and wire references
- Variable names should be descriptive: `${lookup}`, `${on-error}`, `${data-store}`, not `${x}`, `${fn1}`, `${s}`
- IDs use kebab-case: `${search-input}`, `${log-error}`, `${error-store}`
- Every `${variable}` in the graph must appear in `choices`
- Every `${variable}` in choices must appear in the graph

**Common variable patterns:**

| Purpose | Pattern | Example |
|---|---|---|
| Entry point | `${entry}` or `${trigger}` | `${search-input}`, `${webhook-receiver}` |
| Processing | `${verb-noun}` | `${run-search}`, `${validate-data}`, `${transform-record}` |
| Output | `${noun-output}` or `${adj-output}` | `${search-results}`, `${approved-output}` |
| Error handler | `${on-error}` or `${log-error}` | `${log-search-error}`, `${report-transform-error}` |
| Store | `${noun-store}` | `${error-store}`, `${search-store}`, `${notification-store}` |

### 4. Writing Good `when` Descriptions

The `when` field is how the agent discovers your pattern. Write it to match the TASK, not the pattern:

✅ Good: "The task needs to accept input, transform it through multiple processing steps, and output the result."
❌ Bad: "This pattern creates a source-function-function-sink pipeline."

✅ Good: "The task needs a workflow where a human must review and approve or reject something before it proceeds."
❌ Bad: "This pattern creates a gate with condition branches."

✅ Good: "A function in the graph may fail, and errors should be stored locally for later inspection."
❌ Bad: "This pattern adds a write-behavior function targeting an error store."

### 5. Writing Good Reasoning

Reasoning teaches the agent WHY. It's the most important field — it's what the agent reads to understand the pattern and make decisions.

**Structure:**
1. Numbered steps walking through the flow
2. Decision points marked explicitly
3. Context notes for non-obvious behavior
4. Composition hints when the pattern combines with others

**Example (error-to-local-store):**

```yaml
reasoning: |
  1. Any function that may fail → wrap it with an error wire
  2. Error wire → function with write behavior targeting a local store
  3. Error signals accumulate in the store for later retrieval

  The write behavior stores data automatically — do NOT add a separate wire
  from ${log-error} to ${error-store}. The write behavior is the storage mechanism.
  Adding a wire would duplicate every error entry.

  Decision points:
  - What store should hold errors? → store ID in write behavior (must match ${error-store} piece id)
  - Should errors append or replace? → write intent (append is typical)
```

**Key rules:**
- Explain every piece and wire
- Flag non-obvious behavior (fan strips context, write behavior replaces wire)
- Surface composition opportunities ("Compose with error-to-local-store for each handler")
- Never leave the agent guessing about HOW to fill in a variable

### 6. Variants

Variants are named modifications to the base pattern. They add, remove, or restructure pieces and wires.

**`when`** for variants should be specific about WHEN to use this variant instead of the base pattern:

```yaml
variants:
  - name: search-with-local-store
    when: "errors should be stored locally, not sent to an external service"
```

**`changes`** is an array of add/remove operations. Each operation affects pieces or wires:

```yaml
changes:
  - remove: { piece: "${on-error}" }
  - remove:
      wire: { from: "${lookup}", to: "${on-error}" }
  - add:
      pieces:
        - id: ${error-store}
          type: store
          does: "Error log store"
      wires:
        - from: ${lookup}
          to: ${log-error}
          error: true
```

**Variant rules:**
- Variants should be MINIMAL — only change what's different from the base
- Remove before add — removes are applied first, then adds
- `${variables}` in variants that don't exist in the base must appear in the variant's own pieces/wires
- Variants should compose — `pipeline-with-per-step-errors` doesn't specify WHICH error handler. Compose with `error-to-local-store` or `error-to-external-service`.
- Don't duplicate storage wires — if write behavior handles storage, don't add a wire to the same store

### 7. Composability

Playbook patterns compose. The agent combines multiple patterns to solve complex tasks.

**How composition works:**
1. Start with one base pattern (e.g., `passthrough-pipeline`)
2. Apply a variant if needed (e.g., `pipeline-with-per-step-errors`)
3. Add error handling patterns to specific pieces (e.g., `error-to-local-store` for validation)
4. Connect to another pattern (e.g., `send-notification` for approval results)

**Composition rules for authors:**
- Your `reasoning` should mention what other patterns this one composes with
- Use `${variable}` for pieces that come from ANOTHER pattern — the agent fills them in
- Composable patterns (like error-to-external-service) should NOT include a source piece — they're meant to be wired INTO an existing graph
- The `tags` field helps agents find composable patterns: `error-handling` tags group all error patterns

**The composition guide** in the runtime (`COMPOSITION_GUIDE` in `playbook-loader.ts`) lists common combinations. Add entries there when you create patterns that compose with others.

### 8. The Write Behavior Rule

This is the #1 mistake in playbook authoring, confirmed by two eval rounds.

**Rule:** When a piece has `write` behavior targeting a store, do NOT add a separate wire from that piece to the store. The write behavior IS the storage mechanism. A wire would duplicate every entry.

```yaml
# ✅ CORRECT — write behavior handles storage
pieces:
  - id: ${log-error}
    type: function
    does: "Log errors to store"
    behavior:
      type: write
      fields:
        store: "${error-store}"
        intent: append
wires:
  - from: ${failing-function}
    to: ${log-error}
    error: true
  # NO wire from log-error to error-store

# ❌ WRONG — wire duplicates write behavior
wires:
  - from: ${log-error}
    to: ${error-store}   # This will duplicate every error
```

Exception: if the handler needs to do something AFTER writing to the store (like send a notification), add a wire to the NEXT piece in the chain — but not back to the store.

### 9. Fan Context Stripping

When a fan splits a collection into individual items, the parent context is stripped. Each item only carries the fanned field.

**If downstream pieces need parent context** (like `orderId` in each processed item):
- Embed the context inside each array item BEFORE the fan (using map or write behavior)
- Or re-attach context after join

**Document this in your reasoning if your pattern uses a fan:**

```yaml
reasoning: |
  ...
  Context note: Fan strips parent context. Each item leaving the fan only
  carries the fanned field. If downstream pieces need fields from the original
  payload (like orderId), embed them in each array item before the fan.
```

### 10. Testing Your Playbook

After writing a playbook YAML:

1. **Validate the YAML** — make sure it parses without errors
2. **Start the server** and verify it appears in `vict playbooks`
3. **Read the playbook** — `vict playbook <name>` — verify reasoning, choices, and variants display correctly
4. **Read with variant** — `vict playbook <name> --variant <variant>` — verify the merged graph makes sense
5. **Build a plan** — fill in `${variables}` with real IDs and use `vict build-plan`
6. **Execute the flow** — verify it works end-to-end
7. **Check the composition** — combine with another pattern and verify the connected flow works

### 11. Playbook File Location

Built-in playbooks live in package directories:

```
lang-app/playbooks/
  data-flow.yaml        ← search, store, pipeline, notification patterns
  control-flow.yaml     ← approval, parallel processing patterns
  error-handling.yaml   ← error-to-external-service, error-to-local-store
```

Each YAML file contains an array of playbook entries. The `playbook-loader` scans all `playbooks/` directories across loaded grammar packages.

Future: app developers can add custom playbooks by placing YAML files in the app directory. The loader will discover them automatically.

### 12. Checklist for New Playbooks

Before submitting a new pattern, verify:

- [ ] `name` is kebab-case and unique across all playbooks
- [ ] `tags` include all piece types used AND a behavioral category tag
- [ ] `when` describes the TASK (not the pattern)
- [ ] `reasoning` explains every piece, wire, and decision point
- [ ] Every `${variable}` in the graph appears in `choices`
- [ ] Every `${variable}` in `choices` appears in the graph
- [ ] No write-behavior-plus-wire duplication (see Section 8)
- [ ] Fan patterns mention context stripping (see Section 9)
- [ ] Variants have specific `when` descriptions
- [ ] Variant changes are minimal — only what differs from the base
- [ ] Composable patterns don't include a source piece
- [ ] Error patterns can compose with pipeline and approval patterns
- [ ] The YAML parses without errors
- [ ] `vict playbook <name>` displays correctly
- [ ] `vict playbook <name> --variant <variant>` merges correctly

## Writing style

- Direct and practical — no fluff, no philosophy
- Example-heavy — every rule should have a correct example and (where helpful) a wrong example
- Use real playbook YAML, not pseudocode
- Sections are self-contained — an author can jump to any section
- The "Write Behavior Rule" and "Fan Context Stripping" sections are the most important — make them prominent