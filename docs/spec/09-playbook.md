# @vict/lang-app — Playbooks

## Why This Exists

An agent building a Vict app from scratch makes hundreds of micro-decisions: which piece types, which wires, which behaviors, which error paths. Every graph follows recurring patterns — search + external call + error handling, store-then-read, parallel fan + join. Without guidance, the agent reinvents these patterns each time, producing fragile graphs that miss edge cases.

Playbooks solve this by encoding patterns as **reasoning packages**: YAML data that tells the agent *when* to use a pattern, *why* each piece exists, *what* the agent must decide, and *how* variants modify the base structure. The agent never builds a graph from a blank page — it reads a playbook, fills in variables, and calls `buildPlan`.

```
Without playbooks:  read grammar → read state → guess piece types → guess wires → test → debug → redo
With playbooks:    read catalog → pick pattern → read entry → fill variables → buildPlan → test
```

The agent reads playbooks. The framework delivers them. No templates, no code generation, no runtime dependency.

---

## The Model

A playbook is **YAML data, not code, not templates**. It contains:

- **`when`** — when to consider this pattern (decision context)
- **`reasoning`** — the decision tree (why each piece exists, what the agent must decide)
- **`graph`** — the base graph structure with `${variables}` as placeholders
- **`choices`** — what the agent must decide for each variable
- **`variants`** — named modifications that adapt the base graph

Key insight: `${variables}` like `${entry}`, `${lookup}`, `${output}` are **agent-resolved**, not template-merged. The framework never sees or processes `${...}` syntax. The agent reads the playbook, decides concrete values, fills them into a `GraphPlan`, and calls `buildPlan` with real piece IDs and wire definitions.

The playbook system has three surfaces:

1. **Catalog** (`GET /playbooks`, `vict playbooks`) — browse available patterns
2. **Detail** (`GET /playbooks/:name`, `vict playbook <name>`) — read full entry with reasoning
3. **Build** (`op.buildPlan(plan)`, `vict build-plan --plan <json>`) — apply a resolved plan

---

## Playbook Structure

Each YAML file in a `playbooks/` directory contains an **array** of playbook entries. A language module provides its own `playbooks/` directory. At boot, all directories are scanned and merged into a single `PlaybookStore`.

### Entry Format

```yaml
- name: my-pattern              # Unique identifier (required)
  tags: [source, function, sink] # Searchable type tags (required)
  when: |                        # When to consider this pattern (required)
    The task needs...
  reasoning: |                    # Decision tree (required)
    1. Input arrives → source
    2. Process → function
    Decision points:
    - Should X? → Y
  graph:                         # Base graph with ${variables} (required)
    pieces:
      - id: ${entry}
        type: source
        does: "${what triggers the flow}"
        kind: tap
        field: "${input field name}"
      - id: ${process}
        type: function
        does: "${what processing does}"
    wires:
      - from: ${entry}
        to: ${process}
  choices:                       # What the agent must decide (required)
    - "${entry}: what triggers the flow?"
    - "${process}: handler or behavior?"
  variants: []                   # Named modifications (optional)
```

### Field Reference

| Field | Type | Purpose |
|---|---|---|
| `name` | string | Unique identifier across all playbooks |
| `tags` | string[] | Type tags for catalog browsing and search |
| `when` | string | When to consider this pattern — helps the agent decide relevance |
| `reasoning` | string | Decision tree explaining why each piece exists and what to decide |
| `graph` | object | Base graph: `{ pieces: [...], wires: [...] }` |
| `graph.pieces` | PlaybookPiece[] | Piece definitions with `${variables}` in IDs and string fields |
| `graph.wires` | PlaybookWire[] | Wire definitions connecting pieces by `${variable}` IDs |
| `choices` | string[] | Questions the agent must answer, mapped to `${variables}` |
| `variants` | PlaybookVariant[] | Named modifications to the base graph |

### ${variables}

`${variables}` are placeholders that the agent resolves. They appear in:

- Piece `id` fields — e.g., `id: ${entry}` becomes `id: search-input`
- Piece `does` fields — e.g., `does: "${what triggers the search}"` becomes `does: "Search input from user"`
- Piece `handler` fields — e.g., `handler: "${classifier handler name}"`
- Wire `from` / `to` fields — e.g., `from: ${entry}`, `to: ${lookup}`
- Wire `condition` fields — e.g., `condition: "${needs-review branch}"`
- Behavior field values — e.g., `store: "${error-store}"`

The agent reads the playbook, decides concrete values for all `${variables}`, then constructs a `GraphPlan` with real piece IDs and wire definitions. The framework never processes `${...}` syntax — it receives only concrete values.

### Graph Format

The `graph` section uses the same piece and wire structure as `GraphPlan`, with two differences:

1. Piece and wire IDs contain `${variables}` — the agent resolves them
2. `does` fields contain `${variables}` — the agent fills in descriptions

```yaml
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
  wires:
    - from: ${entry}
      to: ${lookup}
```

When the agent resolves this, `${entry}` might become `search-input` and `${lookup}` might become `run-search`, producing a `GraphPlan` with concrete IDs.

---

## Variants

Variants are **named modifications** to the base graph. They let one playbook express multiple related patterns without duplicating the entire graph.

### Variant Structure

```yaml
variants:
  - name: my-variant          # Unique within this playbook
    when: "description of when to use this variant"
    changes:
      - remove: { piece: "${output}" }
      - remove:
          wire: { from: "${entry}", to: "${output}" }
      - add:
          pieces:
            - id: ${new-piece}
              type: function
              does: "New piece"
          wires:
            - from: ${entry}
              to: ${new-piece}
```

Each variant has:

| Field | Type | Purpose |
|---|---|---|
| `name` | string | Unique name within the playbook |
| `when` | string | When to use this variant |
| `changes` | PlaybookVariantChange[] | Ordered list of modifications |

### Variant Changes

Each change is either a **remove** or an **add**:

**Remove a piece:**
```yaml
- remove: { piece: "${output}" }
```
Removes the piece and any wire removes that reference it must be explicit.

**Remove a wire:**
```yaml
- remove:
    wire: { from: "${entry}", to: "${output}" }
```

**Add pieces:**
```yaml
- add:
    pieces:
      - id: ${new-piece}
        type: function
        does: "New piece"
```

**Add wires:**
```yaml
- add:
    wires:
      - from: ${entry}
        to: ${new-piece}
```

A single change can include both `remove` and `add`. Changes are applied in order: removals first, then additions.

### Variant Merging

`playbookWithVariant(name, variantName)` applies variant changes to produce a merged graph:

1. Clone the base pieces and wires
2. For each change in the variant:
   - If `remove.piece` → remove the piece with that ID from the cloned pieces
   - If `remove.wire` → remove the wire matching `{from, to}` from the cloned wires
   - If `add.pieces` → append new pieces to the cloned pieces
   - If `add.wires` → append new wires to the cloned wires
3. Return the entry with the merged graph and `variantApplied: "<variantName>"`

The agent then fills in `${variables}` on the **merged** graph and calls `buildPlan`. `buildPlan` itself has no variant awareness — the agent resolves variants at read time, before building.

---

## Composition Guide

The playbook catalog includes **composition hints** — guidance for combining multiple playbooks. These are static, authored by the framework, and returned alongside the catalog.

### COMPOSITION_GUIDE Structure

```ts
interface CompositionHint {
  combine: string[];  // Playbook names that work together
  when: string;       // When this composition is useful
  hint: string;       // How to combine them
}
```

### Built-In Composition Hints

| Combine | When | Hint |
|---|---|---|
| passthrough-pipeline + error-to-local-store | Pipeline steps need error storage | Add an error wire from the failing step to a function with write behavior targeting a local store. |
| passthrough-pipeline + error-to-external-service | Pipeline steps need external error reporting | Add an error wire from the failing step to a function with call behavior targeting an external API. |
| passthrough-pipeline + error-to-local-store + error-to-external-service | Different steps need different error strategies | Use the pipeline-with-per-step-errors variant, then attach error-to-local-store to validation errors and error-to-external-service to transform errors. |
| search-with-external-api + send-notification | Search results should trigger a notification | Connect the search output to the notification format-message piece. |
| human-approval + send-notification | Approval results should trigger notifications | Connect on-approved or on-rejected to the notification format-message piece. |

### Composition Examples

**Pipeline + local error storage:**
1. Start with `passthrough-pipeline` (variant: `pipeline-with-error-handling`)
2. Add `error-to-local-store` pattern for the error handler piece
3. The error wire from pipeline steps connects to the error logging function

**Search + notification:**
1. Start with `search-with-external-api`
2. Add `send-notification` pattern
3. Wire the search output piece to `${format-message}` from the notification pattern

---

## Built-In Playbooks

Playbooks are organized into three YAML files by domain:

### data-flow.yaml — Data flow patterns

| Name | Tags | Summary | Variants |
|---|---|---|---|
| `search-with-external-api` | source, function, call, sink, error-handling | Entry point → external lookup → results, with error handling | `search-with-local-store` (errors to local store via write behavior) |
| `store-then-read` | source, function, store, sink, write | Accept input, persist to store, read back for processing | `store-only-no-read` (data just needs storage, no read-back) |
| `passthrough-pipeline` | source, function, sink, transform | Input → multi-step transform chain → output | `single-step-pipeline`, `pipeline-with-error-handling`, `pipeline-with-per-step-errors`, `pipeline-to-store` |
| `send-notification` | function, call, sink, notification | Format and deliver a notification via external channel | `notification-with-error-handling`, `notification-to-store` |

### control-flow.yaml — Control flow patterns

| Name | Tags | Summary | Variants |
|---|---|---|---|
| `human-approval` | source, function, gate, sink, branching | Human review gate with approve/reject branches | `approval-with-timeout`, `conditional-gate-skip` |
| `parallel-processing` | source, fan, function, join, sink | Split collection, process items in parallel, collect results | `parallel-with-error-capture` |

### error-handling.yaml — Error handling patterns

| Name | Tags | Summary | Variants |
|---|---|---|---|
| `error-to-external-service` | function, call, error-handling, external | Route errors from any function to an external service | `error-with-transform` (transform error signal before sending) |
| `error-to-local-store` | function, store, write, error-handling | Route errors from any function to a local store | `error-store-with-notify` (also send to a sink) |

The full YAML is the source of truth — this section is a quick reference. Use `vict playbook <name>` or `GET /playbooks/:name` for the complete entry.

---

## Operator API

### playbooks(): Promise\<PlaybookCatalog\>

Returns the lightweight catalog for all loaded playbooks plus composition hints.

**Returns:** `{ patterns: PlaybookCatalogEntry[], composition: CompositionHint[] }`

```ts
const result = await op.playbooks();
// result.patterns → [{ name, tags, when }, ...]
// result.composition → [{ combine, when, hint }, ...]
```

**Error handling:** Returns an empty array if the server has no playbooks. Returns `{ _operatorError: true, ... }` on HTTP errors.

---

### playbook(name: string): Promise\<PlaybookEntry\>

Returns the full playbook entry by name.

**Parameters:**
- `name` (required) — playbook name (e.g., `"search-with-external-api"`)

**Returns:** `PlaybookEntry` — name, tags, when, reasoning, graph, choices, variants

```ts
const entry = await op.playbook('search-with-external-api');
// entry.name      → "search-with-external-api"
// entry.tags      → ["source", "function", "call", "sink", "error-handling"]
// entry.when      → "The task needs an entry point..."
// entry.reasoning → "1. User input → need a source..."
// entry.graph     → { pieces: [...], wires: [...] }
// entry.choices   → ["${entry}: what triggers the search?", ...]
// entry.variants  → [{ name, when, changes }, ...]
```

**Error handling:** Throws `Error` with message from the server if playbook is not found.

---

### playbookWithVariant(name: string, variantName: string): Promise\<PlaybookEntry & { variantApplied: string }\>

Fetches a playbook and applies a variant's changes to produce a merged graph.

**Parameters:**
- `name` (required) — playbook name
- `variantName` (required) — variant name within that playbook

**Returns:** `PlaybookEntry & { variantApplied: string }` — the entry with the graph replaced by the variant-merged graph, plus `variantApplied` field.

**Merging process:**
1. Fetch the full entry via `playbook(name)`
2. Find the variant by name (throws if not found)
3. Clone base pieces and wires
4. Apply each variant change: remove matching pieces/wires, add new pieces/wires
5. Return entry with merged graph and `variantApplied` field

```ts
const merged = await op.playbookWithVariant('search-with-external-api', 'search-with-local-store');
// merged.variantApplied → "search-with-local-store"
// merged.graph.pieces → [...base pieces with ${on-error} removed, ${error-store} and ${log-error} added]
// merged.graph.wires → [...base wires adjusted accordingly]
```

**Error handling:**
- Throws if playbook name is not found
- Throws if variant name is not found in the playbook's variants

---

### buildPlan(plan: GraphPlan): Promise\<BuildPlanResult\>

Applies a resolved plan to the running graph. All `${variables}` must already be resolved to concrete values.

**Parameters:**
- `plan.task` (required) — description of the task
- `plan.sourcePlaybook` (required) — name of the playbook this plan was derived from (validated)
- `plan.pieces` (required) — array of `PieceDef` objects with concrete IDs
- `plan.wires` (required) — array of `WireDef` objects with concrete IDs
- `plan.choices` — record of `${variable}` → resolved value decisions
- `plan.questions` — any unanswered questions (for documentation)
- `plan.assumptions` — any assumptions made (for documentation)

**Returns:** `BuildPlanResult`
```ts
const result = await op.buildPlan({
  task: 'Search with local error logging',
  sourcePlaybook: 'search-with-external-api',
  pieces: [
    { id: 'search-input', type: 'source', does: 'Search input', kind: 'tap', field: 'query', output: 'search-query' },
    { id: 'run-search', type: 'function', does: 'Execute search', handler: 'searchCode', input: 'search-query', output: 'search-results' },
    { id: 'display-results', type: 'sink', does: 'Show results', input: 'search-results' },
    { id: 'error-store', type: 'store', does: 'Error log' },
    { id: 'log-error', type: 'function', does: 'Log errors to store', behavior: { type: 'write', fields: { store: 'error-store', intent: 'append' } }, input: 'error-signal' },
  ],
  wires: [
    { from: 'search-input', to: 'run-search', carries: 'search-query' },
    { from: 'run-search', to: 'display-results', carries: 'search-results' },
    { from: 'run-search', to: 'log-error', carries: 'error-signal', error: true },
  ],
  choices: { '${entry}': 'search-input', '${lookup}': 'run-search', '${output}': 'display-results', '${on-error}': 'log-error with write behavior' },
  questions: [],
  assumptions: [],
});
// result.pieces → [{ id: 'search-input', success: true }, ...]
// result.wires → [{ from: 'search-input', to: 'run-search', success: true }, ...]
// result.allApplied → true
```

**Validation:** If `sourcePlaybook` is provided, it's validated against the catalog. If the playbook doesn't exist, the plan is **not applied** and the result includes:
```ts
{
  pieces: [],
  wires: [],
  allApplied: false,
  warnings: [],
  errors: ["Source playbook \"<name>\" not found. Plan not applied."]
}
```

**Implementation:** Converts the plan into an `OperatorEditBatch` (`addPieces` + `addWires`) and passes it to `op.edit()`. Each piece and wire result maps back to the plan's items.

---

## CLI Surface

### vict playbooks

Browse the playbook catalog with composition hints.

**Maps to:** `op.playbooks()`

```bash
vict playbooks
vict playbooks --format compact
```

**Compact output:**
```
NAME                            TAGS                          WHEN
─────────────────────────────── ──────────────────────────── ────
search-with-external-api        source, function, call, sink  The task needs an entry point...
passthrough-pipeline             source, function, sink       The task needs to accept input...

5 playbooks. Use "vict playbook <name>" for details.

Composition hints:
  passthrough-pipeline + error-to-local-store:
    When: pipeline steps need error storage
    How: Add an error wire from the failing step to a function with write behavior...
```

**JSON output:** `{ patterns: PlaybookCatalogEntry[], composition: CompositionHint[] }`

---

### vict playbook \<name\>

Read a full playbook entry. Shows the complete graph, choices, and variants.

**Maps to:** `op.playbook(name)` or `op.playbookWithVariant(name, variant)`

```bash
vict playbook search-with-external-api
vict playbook search-with-external-api --variant search-with-local-store
```

**Positional args:**
- `name` (required) — playbook name

**Flags:**

| Flag | Purpose |
|---|---|
| `--variant <name>` | Apply a variant and return the merged graph |

**Without `--variant`:** Returns the full `PlaybookEntry` as JSON — name, tags, when, reasoning, graph, choices, variants.

**With `--variant`:** Returns the entry with the variant's changes applied to the graph. The response includes a `variantApplied` field with the variant name.

**Error case:** If the playbook or variant doesn't exist, prints `{ error: "..." }` to stderr and exits with code 1.

---

### vict build-plan --plan \<json\>

Build a graph from a resolved plan. Validates the source playbook and applies pieces and wires atomically.

**Maps to:** `op.buildPlan(plan)`

```bash
vict build-plan --plan '{"task":"...","sourcePlaybook":"...","pieces":[],"wires":[],"choices":{},"questions":[],"assumptions":[]}'
echo '<json>' | vict build-plan
```

**Flags:**

| Flag | Purpose |
|---|---|
| `--plan <json>` | JSON `GraphPlan` object |

**Input from stdin:** If `--plan` is not provided and stdin is not a TTY, reads JSON from stdin.

**Output:** `BuildPlanResult` as JSON — per-piece and per-wire success/error status, `allApplied` boolean.

**Error case:** If `sourcePlaybook` is not found, returns `{ pieces: [], wires: [], allApplied: false, errors: ["Source playbook not found"] }`.

---

## Type Definitions

### PlaybookCatalogEntry

```ts
interface PlaybookCatalogEntry {
  name: string;       // Unique playbook identifier
  tags: string[];     // Type tags for search and filtering
  when: string;       // When to consider this pattern
}
```

### PlaybookEntry

```ts
interface PlaybookEntry {
  name: string;              // Unique playbook identifier
  tags: string[];             // Type tags for search and filtering
  when: string;               // When to consider this pattern
  reasoning: string;          // Decision tree explaining the graph
  graph: PlaybookGraph;       // Base graph structure with ${variables}
  choices: string[];          // What the agent must decide
  variants: PlaybookVariant[]; // Named modifications to the base graph
}
```

### PlaybookGraph

```ts
interface PlaybookGraph {
  pieces: PlaybookPiece[];  // Piece definitions
  wires: PlaybookWire[];    // Wire definitions
}
```

### PlaybookPiece

```ts
interface PlaybookPiece {
  id: string;                               // Piece ID (may contain ${variables})
  type: string;                             // Piece type (source, function, etc.)
  does: string;                             // Description (may contain ${variables})
  input?: string;                           // Input contract name
  output?: string;                          // Output contract name
  handler?: string;                         // Handler name for function pieces
  behavior?: {                              // Behavior configuration
    type: string;
    fields: Record<string, any>;
  };
  properties?: Record<string, any>;         // Additional properties
  kind?: string;                            // Source-specific (tap, etc.)
  field?: string;                           // Source field name
  over?: string;                            // Fan over field
  as?: string;                              // Fan as field
}
```

### PlaybookWire

```ts
interface PlaybookWire {
  from: string;              // Source piece ID (may be ${variable})
  to: string;                // Target piece ID (may be ${variable})
  carries?: string;          // Contract name carried
  flow?: string;             // Flow scope
  error?: boolean;           // Error wire flag
  condition?: string;        // Gate condition value
}
```

### PlaybookVariant

```ts
interface PlaybookVariant {
  name: string;                      // Unique variant name within playbook
  when: string;                       // When to use this variant
  changes: PlaybookVariantChange[];   // Ordered list of modifications
}
```

### PlaybookVariantChange

```ts
interface PlaybookVariantChange {
  remove?: {
    piece?: string;                           // Remove piece by ID
    wire?: { from: string; to: string };       // Remove wire by endpoints
  };
  add?: {
    pieces?: PlaybookPiece[];                // Add new pieces
    wires?: PlaybookWire[];                  // Add new wires
  };
}
```

### PlaybookCatalog

```ts
type PlaybookCatalog = PlaybookCatalogEntry[];
```

### CompositionHint

```ts
interface CompositionHint {
  combine: string[];   // Playbook names that work together
  when: string;        // When this composition is useful
  hint: string;        // How to combine them
}
```

### GraphPlan

```ts
interface GraphPlan {
  task: string;                        // Description of the task
  sourcePlaybook: string;              // Playbook name this plan derives from
  pieces: PieceDef[];                  // Resolved piece definitions (no ${variables})
  wires: WireDef[];                    // Resolved wire definitions (no ${variables})
  choices: Record<string, string>;     // ${variable} → resolved value decisions
  questions: string[];                 // Unanswered questions (documentation)
  assumptions: string[];               // Assumptions made (documentation)
}
```

### BuildPlanResult

```ts
interface BuildPlanResult {
  pieces: Array<{                     // Per-piece result
    id: string;
    success: boolean;
    error?: string;
  }>;
  wires: Array<{                      // Per-wire result
    from: string;
    to: string;
    success: boolean;
    error?: string;
  }>;
  allApplied: boolean;                // true only if all pieces and wires succeeded
  warnings?: string[];                // Non-fatal warnings
  errors?: string[];                  // Fatal errors that prevented application
}
```

---

## HTTP Endpoints

### GET /playbooks

Returns the playbook catalog plus composition hints.

**Response:**
```json
{
  "patterns": [
    { "name": "search-with-external-api", "tags": ["source", "function", "call", "sink", "error-handling"], "when": "The task needs an entry point..." },
    ...
  ],
  "composition": [
    { "combine": ["passthrough-pipeline", "error-to-local-store"], "when": "pipeline steps need error storage", "hint": "Add an error wire..." },
    ...
  ]
}
```

**Error:** Returns `{ error: "playbooks not supported by this app" }` if the app doesn't provide playbooks.

---

### GET /playbooks/:name

Returns the full playbook entry by name.

**Response:** Full `PlaybookEntry` JSON — name, tags, when, reasoning, graph, choices, variants.

**Error:** Returns `{ error: "Playbook not found: <name>" }` with HTTP 500 if the name doesn't exist.

---

## How Agents Use Playbooks

The playbook workflow is a five-step process. Agents should follow it in order:

### Step 1: Scan the catalog

```bash
vict playbooks --format compact
```

Read the names, tags, and `when` descriptions. Identify which playbook matches the task. The composition hints suggest how multiple playbooks combine.

### Step 2: Read the full entry

```bash
vict playbook search-with-external-api
```

Read the `reasoning`, `graph`, `choices`, and `variants`. Understand the decision tree. Identify which `${variables}` need concrete values.

### Step 3: Optionally apply a variant

If a variant matches the task better than the base graph:

```bash
vict playbook search-with-external-api --variant search-with-local-store
```

This returns the merged graph — base pieces/wires with variant changes applied. The `variantApplied` field confirms which variant was used. Fill in `${variables}` on the **merged** graph.

### Step 4: Fill in ${variables} and create the plan

The agent resolves all `${variables}` to concrete values based on the task, the `choices` list, and the running app's grammar. Construct a `GraphPlan`:

```json
{
  "task": "Search with local error logging",
  "sourcePlaybook": "search-with-external-api",
  "pieces": [
    { "id": "search-input", "type": "source", "does": "Search input", "kind": "tap", "field": "query", "output": "search-query" },
    { "id": "run-search", "type": "function", "does": "Execute search", "handler": "searchCode" },
    { "id": "display-results", "type": "sink", "does": "Show results" }
  ],
  "wires": [
    { "from": "search-input", "to": "run-search", "carries": "search-query" },
    { "from": "run-search", "to": "display-results", "carries": "search-results" }
  ],
  "choices": {},
  "questions": [],
  "assumptions": []
}
```

### Step 5: Apply the plan and test

```bash
vict build-plan --plan '<GraphPlan JSON>'
vict execute search-input --payload '{"query":"hello"}'
```

If `allApplied` is `true`, the pieces and wires are in the graph. Test by executing from the entry point. If errors occur, use `vict diagnose` or `vict trace` to debug.

---

## Design Decisions

### Why playbooks are YAML data, not TypeScript

Playbooks are authored by framework developers who understand the graph patterns. They live alongside grammar YAML files in `playbooks/` directories. YAML is the same format as the grammar definition and blueprint — no new syntax to learn. The agent reads YAML, reasons over it, and produces a `GraphPlan` with concrete values. No code generation, no eval, no runtime interpretation.

### Why ${variables} are resolved by the agent, not the framework

The framework doesn't know what the agent is building. `${entry}`, `${lookup}`, `${output}` are semantic names that describe *roles*, not values. The agent decides: "`${entry}` should be `search-input` because the task says users search by name." The framework's job is to validate and apply the plan — it shouldn't need to understand what each variable means. This separation keeps playbooks language-agnostic and agent-flexible.

### Why build-plan has no variant awareness

`buildPlan` receives a `GraphPlan` with all `${variables}` already resolved. If the agent used a variant, it already called `playbookWithVariant` and got the merged graph. The variant's changes are baked into the resolved plan. `buildPlan` validates `sourcePlaybook` as a sanity check, but doesn't need to know about variants — it just applies pieces and wires.

### Why write behavior pieces don't need separate wires to stores

When a function piece has `write` behavior targeting a store (e.g., `{ type: "write", fields: { store: "error-store", intent: "append" } }`), the write happens automatically during processing. Adding both a `write` behavior and a wire from the function to the same store would **duplicate every entry** — once from the behavior, once from the wire. The playbook comments explicitly note this: `# No wire from log-error to error-store — write behavior handles it`.

### Why fan strips context

Fan distributes array items to parallel processing. When a payload like `{ orderId: "123", items: [...] }` enters a fan with `over: items`, each downstream piece receives only `{ order: <item>, __fanIndex: 0, __fanTotal: 3 }`. The `orderId` field is lost. If context is needed after the join, either embed it in each array item before the fan (using a `map` behavior), or re-attach it from a store after the join. The parallel-processing playbook's reasoning notes this explicitly.

---

## Field-Tested Evidence

Phase 13 evaluation: **PASS**. 5/5 features working, 0 source code reads required.

| Feature | Result |
|---|---|
| Playbook catalog via CLI (`vict playbooks`) | PASS |
| Playbook detail via CLI (`vict playbook <name>`) | PASS |
| Variant merging (`--variant` flag) | PASS |
| Build plan application (`vict build-plan`) | PASS |
| Playbook reasoning (agent makes decisions without reading source) | PASS |

The agent successfully built a multi-piece graph using the `search-with-external-api` playbook, applied the `search-with-local-store` variant, resolved all `${variables}`, and executed the resulting flow — all without reading any source code beyond the playbook catalog and entry.