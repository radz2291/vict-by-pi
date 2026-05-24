# @vict/agent — CLI

## Why This Exists

An AI agent working in a shell needs to interact with a running Vict app. The Operator provides a programmatic API, but agents that work through bash can't call TypeScript methods directly.

The CLI is a thin shell over the Operator. One command per operator method. No logic, no validation, no transformation. Argument parsing → operator call → print JSON.

```
The product is Vict. The command is vict.
Agent types:  const result = await op.addPiece({...})
Agent shells:  vict add-piece my-src source --does "Entry"
```

Same capability. Different interface.

Field-tested across 9 features (90+ commands, 0 scripts written, 0 guesses, 0 source code reads).

---

## The Package

```
agent/
  src/
    cli.ts              ← CLI implementation (this spec)
    operator.ts         ← what the CLI wraps
```

### Dependencies

Zero external dependencies. No argument parsing library. Native Node.js APIs only.

### Running

```bash
npx tsx agent/src/cli.ts <command> [options]
```

---

## Global Options

| Flag | Default | Purpose |
|---|---|---|
| `--port <number>` | 4321 | Server port |
| `--host <string>` | localhost | Server host |
| `--format <json\|compact>` | json | Output format |
| `--help` | — | Show help text |

```bash
vict brief --port=8080 --host=production.example.com
vict pieces --format compact
vict --help
```

---

## Commands — Complete Reference

### brief

Learn the app in one call. Types, behaviors, connections, guide, pieces, stores, events.

**Maps to:** `op.brief()`

```bash
vict brief
vict brief --format compact
```

**Compact output:**
```
Types: source, function, sink, store, external, fan, gate, join
Behaviors: map, call, write, route, pick, default, template
Connection rules: 28
Guide rules: 6
Guide procedures: add-handler, add-piece, add-error-path, resume-gate
```

**JSON output:** Full `Briefing` object (see `07-operator.md`).

---

### state

Full app state. Pieces, stores, events, flows, errors.

**Maps to:** `op.readState()`

```bash
vict state
vict state --format compact
```

**Compact output:**
```
Pieces: 5
  search-input (source)
  run-search (function)
  display-results (sink)
  search-store (store)
  log-error (function)
Stores: 2
  search-store: 3 entries
  error-store: 1 entries
Events: 12
Errors: 0
```

---

### pieces

List pieces only. Cleaner than `vict state` for quick checks.

**Maps to:** `op.readState()` (extracts `pieces` field)

```bash
vict pieces
```

**Output:** JSON array of piece objects.

---

### stores

Show store data only. Cleaner than `vict state` for checking store contents.

**Maps to:** `op.readState()` (extracts `dataStores` field)

```bash
vict stores
```

**Output:** JSON object with store names as keys, arrays of entries as values.

---

### graph

Current live graph as YAML. Round-trippable with `add-piece`/`add-wire`.

**Maps to:** `op.readGraph()`

```bash
vict graph
```

**Output:** Raw YAML (not JSON). Always YAML, regardless of `--format`.

---

### trace \<id\>

Follow the graph from a piece. Shows all reachable nodes and edges.

**Maps to:** `op.trace(id)`

```bash
vict trace search-input
```

**Output:** `OperatorTraceResult` as JSON.

**Error case:** `{ pieceId: "nonexistent", nodes: [], edges: [], error: "Piece not found: nonexistent" }`

---

### add-piece \<id\> \<type\>

Add a new piece to the live graph.

**Maps to:** `op.addPiece(...)`

```bash
vict add-piece <id> <type> [options]
```

**Positional args:**
- `id` (required) — piece identifier
- `type` (required) — piece type (source, function, sink, store, external, fan, gate, join)

**Flags:**

| Flag | Purpose |
|---|---|
| `--does <desc>` | Human-readable description |
| `--handler <name>` | Handler name (for function pieces) |
| `--behavior <json>` | Behavior config as JSON object |
| `--input <contract>` | Input contract name |
| `--output <contract>` | Output contract name |
| `--kind <value>` | Source kind (tap, etc.) |
| `--field <value>` | Source field |
| `--over <value>` | Fan over field |
| `--as <value>` | Fan as field |

**Examples:**

```bash
# Source piece
vict add-piece search-input source --does "Search input" --kind tap --field query --output search-query

# Function with handler
vict add-piece run-search function --does "Execute search" --handler searchCode --input search-query --output search-results

# Function with behavior
vict add-piece log-error function --does "Log errors" --behavior '{"type":"call","fields":{"url":"https://logs.example.com","method":"POST"}}' --input error-signal

# Store
vict add-piece search-store store --does "Search results"

# Fan
vict add-piece charge-each fan --does "Charge each order" --over items --as order --input order-list --output charge-result
```

**`--behavior` JSON format:** Single-quoted JSON string in bash. Keys: `type` (required) + `fields` (object). `{ type: "route", fields: { field: "x" } }`.

**Output:** `OperatorEditResult` as JSON.

---

### add-wire \<from\> \<to\>

Connect two pieces with a wire.

**Maps to:** `op.addWire(...)`

```bash
vict add-wire <from> <to> [options]
```

**Positional args:**
- `from` (required) — source piece ID
- `to` (required) — target piece ID

**Flags:**

| Flag | Default | Purpose |
|---|---|---|
| `--carries <name>` | data | Contract name carried by wire |
| `--flow <name>` | — | Flow scope |
| `--error` | false | Mark as error wire |
| `--condition <value>` | — | Gate condition |

**Examples:**

```bash
# Standard wire
vict add-wire search-input run-search --carries search-query

# Error wire
vict add-wire run-search log-error --carries error-signal --error

# Conditional wire (gate branch)
vict add-wire wait-for-manager approve --carries manager-response --condition approved
vict add-wire wait-for-manager reject --carries manager-response --condition rejected
```

**Write behavior warning:** If the source piece has `write` behavior targeting the same store as the target, the response includes a warning about duplicate data. The wire is still applied — the agent decides whether to act on the warning.

**Output:** `OperatorEditResult` as JSON.

---

### remove-piece \<id\>

Remove a piece from the graph.

**Maps to:** `op.removePiece(id)`

```bash
vict remove-piece <id> [options]
```

**Positional args:**
- `id` (required) — piece ID to remove

**Flags:**

| Flag | Purpose |
|---|---|
| `--cascade` | Auto-remove all connected wires before removing the piece |

**Examples:**

```bash
# Remove piece (fails if wires connected)
vict remove-piece old-fn

# Remove piece and all its wires
vict remove-piece old-fn --cascade
```

**`--cascade` behavior:** Traces the piece, finds all edges where `from` or `to` matches the piece, removes each wire, then removes the piece. Returns:

```json
{
  "applied": true,
  "changes": { "added": [], "removed": ["old-fn", "__edge_3__", "__edge_7__"] },
  "errors": [],
  "warnings": [],
  "cascade": { "wiresRemoved": 2 }
}
```

Without `--cascade`, fails if the piece has connected wires.

---

### remove-wire \<from\> \<to\>

Remove a wire between two pieces.

**Maps to:** `op.removeWire(from, to)`

```bash
vict remove-wire <from> <to>
```

**Positional args:**
- `from` (required) — source piece ID
- `to` (required) — target piece ID

```bash
vict remove-wire search-input run-search
```

**Edge ID resolution is transparent.** The operator resolves the real engine edge ID (`__edge_N__`) via trace. The agent passes piece IDs only.

---

### test \<id\>

Test a piece in isolation. No side effects. No state mutation.

**Maps to:** `op.test(id, payload)`

```bash
vict test <id> [--payload <json>]
```

**Positional args:**
- `id` (required) — piece ID to test

**Flags:**

| Flag | Purpose |
|---|---|
| `--payload <json>` | JSON payload (or pipe via stdin) |

**Examples:**

```bash
# Payload as flag
vict test run-search --payload '{"query":"hello"}'

# Payload from stdin
echo '{"query":"hello"}' | vict test run-search
```

**Output:** `OperatorTestResult` as JSON — includes output, targets, contract validation, duration.

---

### execute \<id\>

Run a full flow starting from a piece. Data flows through the entire graph.

**Maps to:** `op.execute(id, payload)`

```bash
vict execute <id> [--payload <json>]
```

**Positional args:**
- `id` (required) — starting piece ID

**Flags:**

| Flag | Purpose |
|---|---|
| `--payload <json>` | JSON payload (or pipe via stdin) |

**Examples:**

```bash
# Simple execution
vict execute search-input --payload '{"query":"hello"}'

# Piped payload
echo '{"query":"hello"}' | vict execute search-input
```

**Output:** `OperatorExecutionResult` as JSON. If a gate is hit, `suspended: true` and `suspendedAt` contains the gate ID.

---

### check

Validate a blueprint YAML without loading it. Dry run.

**Maps to:** `op.check(yaml)`

```bash
vict check [--yaml <yaml-string>]
```

**Flags:**

| Flag | Purpose |
|---|---|
| `--yaml <string>` | YAML string (or pipe via stdin) |

**Examples:**

```bash
# YAML as flag
vict check --yaml 'pieces:
  - id: test
    type: source
    does: Test'

# YAML from stdin
cat blueprint.yaml | vict check
```

**Output:** `OperatorCheckResult` — `{ success, errors, nodeCount, edgeCount }`.

---

### resume-gate \<id\>

Resume a suspended gate by injecting an external signal.

**Maps to:** `op.resumeGate(id, payload, condition?)`

```bash
vict resume-gate <id> [--payload <json>] [--condition <value>]
```

**Positional args:**
- `id` (required) — gate piece ID

**Flags:**

| Flag | Purpose |
|---|---|
| `--payload <json>` | JSON payload to inject (or stdin) |
| `--condition <value>` | Which branch to activate |

**Examples:**

```bash
# Resume with approval
vict resume-gate wait-for-manager --condition approved --payload '{"manager":"Alice"}'

# Resume with rejection
vict resume-gate wait-for-manager --condition rejected --payload '{"reason":"Insufficient funds"}'
```

**Output:** `OperatorResumeResult` — `{ resumed, gateId, branch, events }`.

**Branch matching:** Only wires whose `--condition` matches the resume condition fire.

---

### event-log

Read recorded engine events.

**Maps to:** `op.readEventLog()`

```bash
vict event-log
```

**Output:** JSON array of event objects with timestamps.

---

### clear-log

Clear the event log.

**Maps to:** `op.clearEventLog()`

```bash
vict clear-log
```

**Output:** `{ cleared: true }`

---

### playbooks

Browse the playbook catalog. Lists all available patterns with names, tags, and when-to-use descriptions.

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

**JSON output:** Full `PlaybookCatalog` array (each entry has `name`, `tags`, `when`). The HTTP response also includes a `composition` array of `{ combine, when, hint }` objects.

---

### playbook <name>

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

**With `--variant`:** Returns the entry with the variant's changes applied to the graph. The response includes `variantApplied` field with the variant name.

**Error case:** If the playbook or variant doesn't exist, prints `{ error: "..." }` and exits 1.

---

### build-plan

Build a graph from a JSON plan. Validates the source playbook (if specified) and applies pieces and wires atomically.

**Maps to:** `op.buildPlan(plan)`

```bash
vict build-plan --plan '<json>'
echo '<json>' | vict build-plan
```

**Flags:**

| Flag | Purpose |
|---|---|
| `--plan <json>` | JSON GraphPlan object |

**Input from stdin:** If `--plan` is not provided and stdin is not a TTY, reads JSON from stdin.

**GraphPlan structure:**
```json
{
  "task": "Search with external API",
  "sourcePlaybook": "search-with-external-api",
  "pieces": [
    { "id": "search-input", "type": "source", "does": "Search input", "kind": "tap", "field": "query", "output": "search-query" },
    { "id": "run-search", "type": "function", "does": "Execute search", "handler": "searchCode", "input": "search-query", "output": "search-results" }
  ],
  "wires": [
    { "from": "search-input", "to": "run-search", "carries": "search-query" }
  ],
  "choices": {},
  "questions": [],
  "assumptions": []
}
```

**Output:** `BuildPlanResult` as JSON — per-piece and per-wire success/error status, `allApplied` boolean.

**Error case:** If `sourcePlaybook` is not found, returns `{ pieces: [], wires: [], allApplied: false, errors: ["Source playbook not found"] }`.

### diagnose \<piece-id\>

Diagnose a broken piece. Tests, traces, reads state and events, identifies root cause.

**Maps to:** `healer.diagnose(id)` (creates a `Healer` instance internally)

```bash
vict diagnose <piece-id>
```

**Positional args:**
- `piece-id` (required) — piece ID to diagnose

**Output:** `Diagnosis` as JSON — symptoms, root cause, fix proposal, confidence level.

```json
{
  "pieceId": "broken-handler",
  "symptoms": [
    { "type": "handler-error", "pieceId": "broken-handler", "detail": "...", "evidence": {...} },
    { "type": "missing-error-wire", "pieceId": "broken-handler", "detail": "...", "evidence": {...} }
  ],
  "rootCause": "handler-error",
  "fix": {
    "description": "Handler on 'broken-handler' throws: ...",
    "actions": [
      { "type": "add-wire", "pieceId": "broken-handler", "detail": { "from": "broken-handler", "to": "log-error", "carries": "error-signal", "error": true } },
      { "type": "replace-handler", "pieceId": "broken-handler", "detail": { "note": "..." } }
    ],
    "risk": "safe"
  },
  "confidence": "high"
}
```

---

### heal --diagnosis \<json\>

Apply a diagnosis and fix. Executes safe actions (add-wire, remove-wire, resume-gate), reports advisory actions (replace-handler, replace-piece, clear-store) for the agent to act on.

**Maps to:** `healer.heal(diagnosis)` (creates a `Healer` instance internally)

```bash
vict heal --diagnosis '<json>'
```

**Flags:**

| Flag | Purpose |
|---|---|
| `--diagnosis <json>` | JSON Diagnosis object (or stdin) |

**Input from stdin:** If `--diagnosis` is not provided and stdin is not a TTY, reads JSON from stdin.

**The pipe pattern:**

```bash
DIAGNOSIS=$(vict diagnose broken-piece)
vict heal --diagnosis "$DIAGNOSIS"
```

This separation lets the agent inspect the diagnosis before healing. The agent can modify the diagnosis JSON before passing it to `heal`.

**Output:** `HealResult` as JSON — applied, verified, action results, post-fix test.

```json
{
  "applied": true,
  "verified": true,
  "diagnosis": { ... },
  "actions": [
    { "action": { "type": "add-wire", ... }, "success": true }
  ],
  "postFixTest": {
    "output": { ... },
    "error": null,
    "contract": { "declared": "", "valid": true }
  }
}
```

---

## Input Patterns

### Payload input

Three ways to pass payload data:

**1. `--payload` flag:**
```bash
vict execute search-input --payload '{"query":"hello"}'
```

**2. Stdin pipe:**
```bash
echo '{"query":"hello"}' | vict execute search-input
```

**3. Empty payload (default):**
```bash
vict execute search-input
# payload = {}
```

Stdin is only read if it's not a TTY (i.e., data is piped). 100ms timeout on stdin read. If no data arrives, empty object is used.

### YAML input

For `vict check`:

```bash
# Flag
vict check --yaml 'pieces: [...]'

# Stdin
cat blueprint.yaml | vict check
```

---

## Output Format

### Default: JSON

Pretty-printed JSON (`JSON.stringify(result, null, 2)`). Structured, parseable, complete.

```json
{
  "applied": true,
  "changes": {
    "added": ["search-input"],
    "removed": []
  },
  "errors": [],
  "warnings": []
}
```

### Compact: `--format compact`

Key-value pairs for quick scanning. Not JSON — plain text.

```bash
vict brief --format compact
```

```
Types: source, function, sink, store, external, fan, gate, join
Behaviors: map, call, write, route, pick, default, template
Connection rules: 28
Guide rules: 6
Guide procedures: add-handler, add-piece, add-error-path, resume-gate
```

```bash
vict state --format compact
```

```
Pieces: 5
  search-input (source)
  run-search (function)
Stores: 2
  search-store: 3 entries
Events: 12
Errors: 0
```

### Graph: always YAML

`vict graph` always outputs raw YAML, regardless of `--format`.

---

## Typical Agent Workflow

```bash
# 1. Learn the app
vict brief

# 2. Build the graph
vict add-piece search-input source --does "Search" --kind tap --field query --output search-query
vict add-piece run-search function --does "Search" --handler searchCode --input search-query --output search-results
vict add-piece display sink --does "Show results" --input search-results
vict add-wire search-input run-search --carries search-query
vict add-wire run-search display --carries search-results

# 3. Test
vict test run-search --payload '{"query":"hello"}'

# 4. Execute
vict clear-log
vict execute search-input --payload '{"query":"hello"}'
vict event-log

# 5. Debug if needed
vict trace run-search
vict stores

# 6. Iterate
vict graph
vict add-piece error-log function --does "Log errors" --behavior '{"type":"write","fields":{"store":"error-store","intent":"append"}}' --input error-signal
vict add-wire run-search error-log --carries error-signal --error
vict execute search-input --payload '{"query":""}'
```

---

## Planned Additions

These commands are planned for future phases.

| Phase | Commands | Status | Purpose |
|---|---|---|---|
| 13 | `playbooks`, `playbook <name>`, `build-plan` | **DONE** — shipped in Phase 13 | Reusable workflow templates |
| 14 | `diagnose <id>`, `heal --diagnosis <json>` | **DONE** — shipped in Phase 14 | Automated debugging and repair |
| 16 | `build --plan`, `debug --piece`, `iterate --plan` | Planned | Full agent orchestration |

---

## Summary

```
21 commands. 1 command per operator method + diagnose and heal via Healer.
No logic. No validation. No transformation.
Argument parsing → operator/healer call → print.

The agent types commands. The CLI calls the Operator.
The Operator calls HTTP. The results print as JSON.

Zero external dependencies. Zero source code reads needed.
```
