# Playbook Authoring Guide

A playbook pattern is a reasoning package: when to use it, why the graph is structured that way, what the graph looks like, and what decisions the agent needs to make. This guide teaches you how to write patterns that AI agents can discover, understand, and compose.

---

## 1. The YAML Structure

Each pattern is a YAML document inside a `playbooks/*.yaml` file. The file contains an array of patterns:

```yaml
- name: search-with-external-api
  tags: [source, function, call, sink, error-handling]
  when: |
    The task needs an entry point that receives user input,
    looks something up from an external system,
    and returns results. Errors should be handled separately.
  reasoning: |
    1. User input → source as entry point
    2. Lookup → function that calls an external API (call behavior)
    3. Results → sink to output them
    4. External calls fail → error wire to handling function

    Decision points:
    - Is the lookup a simple API call? → call behavior (no handler)
    - Is the lookup complex logic? → handler
    - Should errors go to an external service? → call behavior on error function
    - Should errors go to a local store? → write behavior on error function
  graph:
    pieces:
      - id: ${entry}
        type: source
        does: "${what triggers the search}"
        kind: tap
        field: "${input field name}"
      - id: ${lookup}
        type: function
        does: "${what the lookup does}"
      - id: ${output}
        type: sink
        does: "${what happens with results}"
      - id: ${on-error}
        type: function
        does: "${error handling}"
    wires:
      - from: ${entry}
        to: ${lookup}
      - from: ${lookup}
        to: ${output}
      - from: ${lookup}
        to: ${on-error}
        error: true
  choices:
    - "${entry}: what triggers the search?"
    - "${lookup}: simple API call (behavior: call) or complex logic (handler)?"
    - "${output}: what format should results take?"
    - "${on-error}: external service (call behavior) or local store (write behavior)?"
  variants:
    - name: search-with-local-store
      when: "errors should be stored locally"
      changes:
        - remove: { piece: "${on-error}" }
        - remove:
            wire: { from: "${lookup}", to: "${on-error}" }
        - add:
            pieces:
              - id: ${error-store}
                type: store
                does: "Error log store"
              - id: ${log-error}
                type: function
                does: "Log errors to local store"
                behavior:
                  type: write
                  fields:
                    store: "${error-store}"
                    intent: append
            wires:
              - from: ${lookup}
                to: ${log-error}
                error: true
```

### Field reference

| Field | Type | Required | Purpose |
|---|---|---|---|
| `name` | string | yes | Unique kebab-case identifier |
| `tags` | string[] | yes | Piece types + behavioral categories for discovery |
| `when` | string (multiline) | yes | Task description — the agent's discovery hook |
| `reasoning` | string (multiline) | yes | Decision tree explaining why the graph is structured this way |
| `graph` | object | yes | Base graph template with `${variables}` |
| `graph.pieces` | array | yes | Piece definitions with `${variable}` IDs |
| `graph.wires` | array | yes | Wire definitions connecting pieces |
| `choices` | string[] | yes | One question per `${variable}` the agent must fill in |
| `variants` | array | no | Named modifications that adapt the base pattern |

---

## 2. Naming

Pattern names are **kebab-case** and unique across all playbook files. They should describe what the pattern DOES, not what types it uses:

```yaml
# ✅ Good — describes the task
- name: search-with-external-api
- name: human-approval
- name: error-to-local-store

# ❌ Bad — describes the structure
- name: source-function-sink
- name: gate-pattern
- name: error-handler
```

Variable names are also kebab-case and descriptive:

```yaml
# ✅ Good — clear purpose
- id: ${search-input}
- id: ${log-error}
- id: ${error-store}

# ❌ Bad — cryptic
- id: ${x1}
- id: ${fn}
- id: ${s}
```

Common variable patterns:

| Purpose | Pattern | Example |
|---|---|---|
| Entry point | `${entry}` or `${trigger}` | `${search-input}`, `${webhook-receiver}` |
| Processing | `${verb-noun}` | `${run-search}`, `${validate-data}` |
| Output | `${noun-output}` or `${adj-output}` | `${search-results}`, `${approved-output}` |
| Error handler | `${on-error}` or `${log-error}` | `${report-search-error}`, `${log-transform-error}` |
| Store | `${noun-store}` | `${error-store}`, `${notification-store}` |

---

## 3. Writing `when`

The `when` field is how the agent discovers your pattern. Write it to match the **task**, not the pattern structure:

```yaml
# ✅ Good — describes the task shape
when: |
  The task needs to accept input, transform it through
  multiple processing steps, and output the result.

# ❌ Bad — describes the graph structure
when: |
  This pattern creates a source-function-function-sink pipeline.
```

```yaml
# ✅ Good — describes the need
when: |
  A function in the graph may fail, and errors should be
  stored locally for later inspection.

# ❌ Bad — describes the mechanism
when: |
  This pattern adds a write-behavior function targeting an error store.
```

The agent reads `when` fields to decide which pattern matches its current task. If you describe the mechanism instead of the need, the agent can't match tasks to patterns.

---

## 4. Writing `reasoning`

Reasoning is the most important field. It teaches the agent WHY the graph is structured this way. A good reasoning section:

1. Walks through the flow in numbered steps
2. Marks decision points explicitly
3. Warns about non-obvious behavior
4. Surfaces composition opportunities

### Structure

```
1. What happens first → piece type + what it does
2. What happens next → piece type + what it does
3. ...
4. What happens on error → error wire + handling

Decision points:
- What should X do? → how to fill ${variable}
- Should Y happen? → variant or composition

Context notes:
- Non-obvious behavior warnings
```

### Write behavior warning

If any piece uses `write` behavior targeting a store, **you must warn that no separate wire should connect the piece to the store**:

```yaml
reasoning: |
  1. Any function that may fail → wrap it with an error wire
  2. Error wire → function with write behavior targeting a local store
  3. Error signals accumulate in the store for later retrieval

  The write behavior stores data automatically — do NOT add a separate wire
  from ${log-error} to ${error-store}. The write behavior is the storage mechanism.
  Adding a wire would duplicate every error entry.
```

This warning is critical. Two eval rounds confirmed it as the #1 mistake agents make when composing patterns.

### Fan context warning

If your pattern uses a fan, **warn that fan strips parent context**:

```yaml
reasoning: |
  ...
  Context note: Fan strips parent context. Each item leaving the fan only
  carries the fanned field. If downstream pieces need fields from the original
  payload (like orderId), embed them in each array item before the fan using
  a map or write behavior, or re-attach them after join.
```

### Source field vs fan

If your pattern has both a source and a fan, explain the relationship:

```yaml
reasoning: |
  ...
  Source field vs fan: the source piece's `field` property is informational.
  The fan's `over` must match a top-level key in the actual payload.
  Send the payload with the fan's `over` key at the top level,
  not nested inside the source's `field`.
```

---

## 5. Wiring Rules

### The write behavior rule

**When a piece has `write` behavior targeting a store, do NOT add a separate wire from that piece to the store.**

The write behavior IS the storage mechanism. A wire would duplicate every entry.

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
    to: ${error-store}   # This will duplicate every error entry
```

**Exception:** If the handler needs to send data somewhere AFTER writing to the store, add a wire to the NEXT piece in the chain — but not back to the store.

### Error wires

Mark error wires with `error: true`:

```yaml
wires:
  - from: ${lookup}
    to: ${on-error}
    error: true
```

This is how the engine knows to route errors instead of normal output.

### Condition wires

Mark conditional wires from gates with `condition:`:

```yaml
wires:
  - from: ${wait-for-review}
    to: ${on-approved}
    condition: approved
  - from: ${wait-for-review}
    to: ${on-rejected}
    condition: rejected
```

---

## 6. Variables

Every `${variable}` in the graph must appear in `choices`, and every `${variable}` in `choices` must appear in the graph. This is a bidirectional contract — it ensures the agent knows what to fill in and that nothing is left hanging.

```yaml
# ✅ Good — every variable in the graph has a matching choice
graph:
  pieces:
    - id: ${entry}
    - id: ${lookup}
choices:
  - "${entry}: what triggers the search?"
  - "${lookup}: simple API call or complex logic?"

# ❌ Bad — variable in graph but not in choices
graph:
  pieces:
    - id: ${entry}
    - id: ${lookup}
choices:
  - "${entry}: what triggers the search?"
  # Where's the choice for ${lookup}?
```

Variables can appear in these fields:
- `piece.id` — the piece identity
- `piece.does` — the description
- `piece.behavior.fields.store` — store target ID
- `piece.behavior.fields.intent` — write mode
- `piece.over`, `piece.as` — fan configuration
- `piece.kind`, `piece.field` — source configuration
- `wire.from`, `wire.to` — wire endpoints
- `wire.carries` — wire label
- `wire.condition` — gate condition

---

## 7. Variants

Variants are named modifications to the base pattern. They should be **minimal** — only change what differs from the base.

### Structure

```yaml
variants:
  - name: variant-name
    when: "specific condition for using this variant"
    changes:
      - remove: { piece: "${piece-to-remove}" }
      - remove:
          wire: { from: "${from-piece}", to: "${to-piece}" }
      - add:
          pieces:
            - id: ${new-piece}
              type: function
              does: "What this piece does"
          wires:
            - from: ${some-piece}
              to: ${new-piece}
```

### Variant rules

**Remove before add.** The loader applies removes first, then adds. This means you can remove a base piece and add a replacement with the same variable name.

**Remove dangling wires.** When a variant removes a piece, it must also explicitly remove all wires pointing to that piece. The engine does not auto-remove dangling wires.

```yaml
# ✅ CORRECT — remove piece AND its wires
changes:
  - remove: { piece: "${on-error}" }
  - remove:
      wire: { from: "${lookup}", to: "${on-error}" }
  - add:
      pieces: [...]

# ❌ WRONG — piece removed but wire dangles
changes:
  - remove: { piece: "${on-error}" }
  # Missing: wire from ${lookup} to ${on-error} is now dangling!
```

**Don't duplicate storage.** If a variant adds a piece with `write` behavior targeting a store, do NOT add a wire from that piece to the store:

```yaml
# ✅ CORRECT — write behavior + no wire
changes:
  - add:
      pieces:
        - id: ${log-error}
          type: function
          does: "Log errors to local store"
          behavior:
            type: write
            fields:
              store: "${error-store}"
              intent: append
      wires:
        - from: ${lookup}
          to: ${log-error}
          error: true
        # NO wire from ${log-error} to ${error-store}
```

**Variants should compose with other patterns.** The `pipeline-with-per-step-errors` variant creates separate error handlers but doesn't prescribe WHICH error strategy each handler uses. That's intentional — the agent composes `error-to-local-store` or `error-to-external-service` for each handler.

---

## 8. Composability

Patterns compose. When an agent faces a task that needs multiple patterns, it combines them:

1. Start with one base pattern (e.g., `passthrough-pipeline`)
2. Apply a variant if needed (e.g., `pipeline-with-per-step-errors`)
3. Attach error handling patterns to specific pieces (e.g., `error-to-local-store`)
4. Connect to another pattern (e.g., `send-notification` for approval results)

### Rules for composable patterns

**Composable patterns should NOT include a source piece.** They're meant to be wired INTO an existing graph. Error patterns (`error-to-external-service`, `error-to-local-store`) are composable — they start with `${failing-function}`, which is a variable the agent fills with an existing piece ID.

**Use `${variable}` for pieces that come from another pattern.** The agent fills in the variable when composing.

**The `tags` field helps discovery.** Use `error-handling` for all error patterns so agents searching for "how to handle errors" find them together. Use `notification` for notification patterns. Use `branching` for gate patterns.

### The composition guide

The runtime includes a `COMPOSITION_GUIDE` that lists common combinations:

```ts
{ combine: ['passthrough-pipeline', 'error-to-local-store'],
  when: 'pipeline steps need error storage',
  hint: 'Add an error wire from the failing step to a function with write behavior targeting a local store.' }
```

When you create a pattern that composes with others, add entries to `COMPOSITION_GUIDE` in `runtime/src/playbook-loader.ts`.

---

## 9. Tags

Tags serve two purposes: discovery and categorization. Pick tags from two categories:

1. **Grammar types** used in the pattern: `source`, `function`, `sink`, `store`, `external`, `fan`, `join`, `gate`
2. **Behavioral tags** describing what the pattern does: `error-handling`, `notification`, `branching`, `write`, `call`, `transform`

```yaml
# ✅ Good — covers all piece types and adds a behavioral tag
tags: [source, function, call, sink, error-handling]

# ❌ Bad — missing piece types, no behavioral tag
tags: [search, api, error]
```

Every piece type in the graph should appear in `tags`. Add behavioral tags for anything that helps discovery: error-handling for error patterns, notification for notification patterns, branching for gate patterns, write for write-behavior patterns.

---

## 10. Piece Properties Reference

### `behavior`

Behaviors configure how a function processes data without writing a handler:

```yaml
- id: ${lookup}
  type: function
  does: "Look up data from external API"
  behavior:
    type: call
    fields:
      url: "${api-url}"
      method: GET
```

Available behavior types:

| Type | Purpose | Key fields |
|---|---|---|
| `call` | HTTP call to external service | `url`, `method`, `headers` |
| `write` | Write to a store | `store` (piece ID), `intent` (append/replace-all/upsert) |
| `map` | Transform each item | `expression` |
| `pick` | Select fields | `fields` |
| `route` | Conditional branching | `field`, `branches` |
| `template` | String template | `template` |
| `default` | Provide default values | `values` |

### `kind` and `field` (source-specific)

Sources use `kind` to define how they receive input and `field` to specify which payload key holds the data:

```yaml
- id: ${entry}
  type: source
  does: "Webhook receiver"
  kind: tap
  field: "${input field name}"
```

### `over` and `as` (fan-specific)

Fans use `over` to specify which payload key holds the array and `as` to name each item:

```yaml
- id: ${split}
  type: fan
  does: "Split collection into items"
  over: "${array field}"
  as: "${item name}"
```

### Piece `does`

The `does` field describes what the piece does. Use `${variable}` syntax for agent-fillable parts:

```yaml
- id: ${lookup}
  type: function
  does: "${what the lookup does}"
```

If `does` contains a colon or other YAML-special character, it will be automatically quoted when serialized back to YAML by the runtime.

---

## 11. Testing Your Playbook

After writing a playbook YAML file:

1. **Validate the YAML** — `vict playbook <name>` should display it without errors
2. **Check the catalog** — `vict playbooks` should list your pattern
3. **Verify variant merges** — `vict playbook <name> --variant <variant>` should produce a clean merged graph
4. **Build a plan** — Fill in `${variables}` with real IDs and use `vict build-plan --plan '<json>'`
5. **Execute the flow** — Start the server and `vict execute` to verify end-to-end
6. **Test composition** — Combine with another pattern and verify the connected flow works

### Common issues

| Symptom | Cause | Fix |
|---|---|---|
| `Cannot convert undefined or null to object` | `behavior.fields` is missing | Add `fields: {}` or use `{ type: "map" }` without fields |
| YAML parse error after restart | `does` field contains unquoted colon | The runtime quotes these automatically, but check your source YAML |
| Dangling wire after variant merge | Removed a piece but not its wires | Add `remove: { wire: { from: ..., to: ... } }` for each dangling wire |
| Duplicate entries in a store | Both write behavior AND a wire to the same store | Remove the wire; the write behavior handles storage |
| Lost context after fan | Fan strips parent payload | Embed needed fields in each array item before the fan |

---

## 12. File Location

Built-in playbooks live in package directories:

```
lang-app/playbooks/
  data-flow.yaml        ← search, store, pipeline, notification patterns
  control-flow.yaml     ← approval, parallel processing patterns
  error-handling.yaml   ← error-to-external-service, error-to-local-store
```

Each YAML file contains an array of playbook entries. The `playbook-loader` scans all `playbooks/` directories across loaded grammar packages.

The loader discovers files by scanning `<grammar-dir>/playbooks/*.yaml`. Each file is parsed as a YAML array. Entries without a `name` field are skipped silently.

---

## 13. Checklist

Before submitting a new playbook pattern, verify:

- [ ] `name` is kebab-case and unique across all playbooks
- [ ] `tags` include all piece types used AND a behavioral category tag
- [ ] `when` describes the TASK (not the pattern)
- [ ] `reasoning` explains every piece, wire, and decision point
- [ ] Every `${variable}` in the graph appears in `choices`
- [ ] Every `${variable}` in `choices` appears in the graph
- [ ] No write-behavior-plus-wire duplication (Section 5)
- [ ] Fan patterns mention context stripping (Section 4)
- [ ] Variants have specific `when` descriptions
- [ ] Variant changes are minimal — only what differs from the base
- [ ] Variant removes include dangling wires
- [ ] Composable patterns don't include a source piece
- [ ] Error patterns can compose with pipeline and approval patterns
- [ ] The YAML parses without errors (`vict playbook <name>`)
- [ ] `vict playbook <name> --variant <variant>` merges correctly
- [ ] Build-plan with real IDs produces a working graph