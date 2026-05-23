# Spec Audit + New Docs — 01-06 Update, 07-08 Creation

## What you're doing

Three tasks, in order:

1. **Audit specs 01-06** — read each spec, compare against current code, fix what's stale
2. **Write `docs/spec/07-operator.md`** — spec for the Operator HTTP client
3. **Write `docs/spec/08-cli.md`** — spec for the `vict` CLI surface

## Rules

- Specs are source of truth WHEN they match the code. When they disagree, code wins.
- Do NOT change code. Only change documentation.
- Do NOT add aspirational content — only document what actually exists.
- Follow the writing style of existing specs: clear headers, code examples, tables, no fluff.
- Each spec must stand alone — an agent reading only that spec can use the feature.
- After editing, verify that `AGENTS.md` references still point to valid paths.

## Where files are

```
docs/
  spec/
    01-proposal.md       ← audit this
    02-principles.md     ← audit this
    03-architecture.md   ← audit this
    04-agent.md          ← audit this (heavily stale)
    05-gateway.md        ← audit this (missing endpoints)
    06-templates.md      ← audit this

Source code to compare against:
  agent/src/
    operator.ts          ← source of truth for 07-operator.md
    cli.ts               ← source of truth for 08-cli.md
    types.ts             ← type definitions for both
    briefing.ts          ← existing feature, referenced in 04-agent.md
    trace.ts             ← existing feature, referenced in 04-agent.md
    protocols.ts         ← existing feature, referenced in 04-agent.md

Eval results (architectural decisions discovered during testing):
  docs/work/evals/phase12-eval-fresh.md     ← operator field test (7 scenarios)
  docs/work/evals/phase12.5-results.md       ← CLI field test (5 features)

Fix prompts (bugs found and fixed during evals — contain architectural insights):
  docs/plan/phases/12-fix-1.md through 12-fix-6.md
  docs/plan/phases/12.5-fix-1.md through 12.5-fix-3.md
```

---

## Task 1: Audit Specs 01-06

Read each spec file, then read the relevant source code, and list every divergence. Then fix the spec.

### What to read for each spec

**01-proposal.md** — Read it. This is the vision document. Likely fine as-is. Check if anything was proposed but not built, or built but not proposed.

**02-principles.md** — Read it. Principles shouldn't have changed. Quick check only.

**03-architecture.md** — Read it, then compare against actual file structure:
```bash
# Run these to get current reality
find engine/src -name "*.ts" | sort
find grammar/src -name "*.ts" | sort
find app-flow/src -name "*.ts" | sort
find lang-ai/src -name "*.ts" | sort
find lang-space/src -name "*.ts" | sort
find runtime/src -name "*.ts" | sort
find agent/src -name "*.ts" | sort
```
Known divergences to check:
- `03-architecture.md` says agent/ has: `briefing.ts, trace.ts, protocols.ts, types.ts, index.ts`
- Reality: agent/ also has `operator.ts` and `cli.ts`
- Directory map section under `@vict/agent` is missing operator.ts and cli.ts
- Boot sequence section may be slightly wrong — check against `runtime/src/cli.ts`

**04-agent.md** — This is the most stale spec. Read it carefully, then read:
- `agent/src/operator.ts`
- `agent/src/cli.ts`
- `agent/src/types.ts`
- `docs/work/evals/phase12-eval-fresh.md`
- `docs/work/evals/phase12.5-results.md`

Current 04-agent.md says the agent package does: briefing, trace, protocols. It doesn't mention:
- The Operator class (16 methods for HTTP communication)
- The CLI (`vict` commands — 16 commands)
- The eval-confirmed architecture: agent never reads source code, only uses Operator methods or CLI commands
- Edge ID resolution (operator resolves `from->to` to `__edge_N__` via trace)
- Error handling pattern (errors as values, never thrown)

**Update 04-agent.md to:**
- Keep the briefing/trace/protocols sections (they're still accurate)
- Add a section for the Operator — what it is, why it exists, how agents use it
- Add a section for the CLI — what it is, why it exists, the command surface
- Update the "What the Agent Actually Sees" section to reflect current HTTP responses
- Update the package directory listing to include operator.ts and cli.ts
- Update the dependency section if needed

**05-gateway.md** — Read it, then read:
- `runtime/src/http.ts` — actual endpoints served
- `agent/src/operator.ts` — how the operator calls each endpoint

Known divergences to check:
- Missing `POST /restart` endpoint (documented in `docs/plan/phases/12.5-fix-3.md` — may or may not be implemented yet, CHECK THE CODE)
- The CLI section in 05-gateway.md says `npx vict ./my-app --port 4321` but the actual CLI is `npx tsx runtime/src/cli.ts ./my-app --port 4321`
- Missing mention of the `vict` CLI as a separate surface (it's in agent/src/cli.ts, not runtime)
- The /edit request format may have drifted — compare spec examples against what operator.ts actually sends
- Check if `GET /state` response shape matches what operator.ts expects (`OperatorAppState`)

**06-templates.md** — Read it. Blueprint format shouldn't have changed. Quick check.

### How to present the audit

Before making changes, produce a divergence report as a comment block at the top of each modified file (you'll remove this before committing):

```markdown
<!-- AUDIT NOTES — remove before commit
## Divergences found in 04-agent.md:
1. Section X says Y, but code does Z → FIXED
2. Missing operator.ts from directory listing → ADDED
3. Missing CLI surface section → ADDED
-->
```

This gives the reviewer a quick summary of what changed and why.

### How to edit

- Use surgical edits. Don't rewrite files from scratch unless the divergence is so extensive that patches are harder than a rewrite.
- For 04-agent.md, the changes are large enough that a rewrite is probably cleaner. Follow the existing style.

---

## Task 2: Write `docs/spec/07-operator.md`

### Source material

Read these files carefully before writing:

1. `agent/src/operator.ts` — the entire implementation
2. `agent/src/types.ts` — all type definitions (PieceDef, WireDef, OperatorEditBatch, etc.)
3. `docs/work/evals/phase12-eval-fresh.md` — field test results (7 scenarios, all passed)
4. `docs/plan/phases/12-fix-2.md` — edge ID resolution architecture decision
5. `docs/plan/phases/12-fix-3.md` — monotonic edge counter decision

### What the spec must cover

**1. What the Operator is**
- A typed HTTP client that wraps every Vict endpoint
- One class, one method per endpoint
- Errors as values, never thrown (`{ _operatorError: true, status, message }`)
- The agent never formats HTTP requests directly — the operator handles all of it

**2. Constructor**
- `new Operator(baseUrl: string)` — e.g. `http://localhost:4321`
- Strips trailing slash

**3. Methods — complete API reference**

For each method, document:
- Method signature
- What it does (one sentence)
- Parameters with types
- Return type with field descriptions
- Edge cases and error returns
- Usage example

The 16 methods (in order of the file):

| Method | Endpoint | Purpose |
|---|---|---|
| `brief()` | `GET /grammar` + `GET /state` | Merged briefing (both calls in parallel) |
| `readState()` | `GET /state` | Live pieces, stores, events |
| `readGraph()` | `GET /graph` | Current graph as YAML string |
| `trace(id)` | `GET /trace/:id` | Follow graph from a piece |
| `addPiece(piece)` | `POST /edit` | Add a piece (builds batch internally) |
| `addWire(wire)` | `POST /edit` | Add a wire (builds batch internally) |
| `removePiece(id)` | `POST /edit` | Remove a piece |
| `removeWire(from, to)` | `POST /edit` | Remove a wire (resolves real edge ID via trace) |
| `edit(batch)` | `POST /edit` | Raw batch access for complex operations |
| `test(id, payload)` | `POST /test/:id` | Test piece in isolation |
| `execute(nodeId, payload)` | `POST /execute` | Run full flow |
| `check(yaml)` | `POST /check` | Validate blueprint YAML |
| `resumeGate(id, payload, condition?)` | `POST /resume/:id` | Resume suspended gate |
| `readEventLog()` | `GET /event-log` | Read event history |
| `clearEventLog()` | `DELETE /event-log` | Clear event history |
| *(none)* | `POST /restart` | **NOT YET IMPLEMENTED** — do not document |

**4. Key architectural decisions (from eval results)**

These were discovered during field testing and are now permanent:

- **Edge ID resolution**: `removeWire(from, to)` calls `trace(from)` to find the real edge ID (`__edge_N__` format), not `from->to`. The engine generates monotonic edge IDs. The operator handles this transparently.
- **Behavior flattening**: `addPiece` flattens `{ type: "route", fields: { field: "x" } }` into `properties.behavior = "route"` + `properties.field = "x"` before sending to the engine. The function processor reconstructs the config.
- **Error shape**: All methods return `{ _operatorError: true, status, message }` on HTTP errors instead of throwing. The agent checks `result._operatorError` to detect failures.
- **Briefing is a merged call**: `brief()` fires `GET /grammar` and `GET /state` in parallel and merges the results. The agent gets types, contracts, behaviors, connections, guide, pieces, stores, and events in one call.

**5. The convenience methods vs raw edit**

Document the two levels:
- **Convenience methods** (`addPiece`, `addWire`, `removePiece`, `removeWire`) — build the edit batch internally. The agent passes simple objects.
- **Raw edit** (`edit(batch)`) — for complex multi-step operations (add 3 pieces + 2 wires in one atomic batch).

Show both approaches in an example.

**6. Type definitions**

Include the key types from `types.ts` that the agent uses:
- `PieceDef` — what you pass to `addPiece`
- `WireDef` — what you pass to `addWire`
- `OperatorEditBatch` — what you pass to `edit`
- `OperatorEditResult` — what edit operations return
- `OperatorTestResult` — what `test` returns
- `OperatorExecutionResult` — what `execute` returns
- `OperatorTraceResult` — what `trace` returns
- `OperatorResumeResult` — what `resumeGate` returns
- `Briefing` — what `brief` returns

Do NOT include internal implementation types. Only what the agent sends and receives.

### Writing style

Follow the pattern of `04-agent.md`:
- Start with "Why This Exists" — one paragraph on the problem it solves
- Then "The Package" — directory listing with file descriptions
- Then the main content organized by feature
- Include code examples for every method
- Use tables for quick reference
- End with a summary section

### Example format for a method

```markdown
### addPiece(piece: PieceDef): Promise\<OperatorEditResult\>

Adds a single piece to the live graph. Internally builds an edit batch with one node addition.

**Parameters:**
- `piece.id` (required) — unique piece identifier
- `piece.type` (required) — piece type from grammar (source, function, sink, etc.)
- `piece.does` — human-readable description
- `piece.input` — input contract name
- `piece.output` — output contract name
- `piece.handler` — handler name (for function pieces)
- `piece.behavior` — `{ type: string, fields: Record<string, any> }`

**Returns:** `OperatorEditResult`

**Example:**
\`\`\`ts
const result = await op.addPiece({
  id: 'search-input',
  type: 'source',
  does: 'User search query',
  output: 'search-query',
  kind: 'tap',
  field: 'query',
});

// result = {
//   applied: true,
//   changes: { added: ['search-input'], removed: [] },
//   errors: [],
//   warnings: [],
//   state: { storesPreserved: true, gatesPreserved: true, joinsPreserved: true }
// }
\`\`\`
```

---

## Task 3: Write `docs/spec/08-cli.md`

### Source material

Read these files carefully before writing:

1. `agent/src/cli.ts` — the entire implementation
2. `agent/src/operator.ts` — what the CLI wraps (for understanding, not documentation)
3. `docs/work/evals/phase12.5-results.md` — CLI field test results (5 features, all passed)
4. `docs/plan/phases/12.5-fix-1.md` — trace error fix (CLI behavior for non-existent pieces)
5. `docs/plan/phases/12.5-fix-2.md` — CLI improvements (stores, pieces, --compact, --cascade, write warning)

### What the spec must cover

**1. What the CLI is**
- Named `vict` — the product and the command are the same
- A thin shell over the Operator — no logic, no validation, no transformation
- Argument parsing → operator call → print JSON
- Zero external dependencies
- Run with: `npx tsx agent/src/cli.ts <command> [options]`

**2. Global options**

| Flag | Default | Purpose |
|---|---|---|
| `--port <number>` | 4321 | Server port |
| `--host <string>` | localhost | Server host |
| `--format <json\|compact>` | json | Output format |
| `--help` | — | Show help text |

**3. Commands — complete reference**

For each command, document:
- Syntax
- What it maps to (which operator method)
- Positional args
- Flags
- Output format (JSON structure)
- Examples

The 16 commands:

| Command | Maps to | Positional args | Key flags |
|---|---|---|---|
| `brief` | `op.brief()` | none | `--format compact` for summary |
| `state` | `op.readState()` | none | `--format compact` for summary |
| `pieces` | `op.readState()` (pieces only) | none | — |
| `stores` | `op.readState()` (stores only) | none | — |
| `graph` | `op.readGraph()` | none | — |
| `trace <id>` | `op.trace(id)` | id | — |
| `add-piece <id> <type>` | `op.addPiece(...)` | id, type | `--does`, `--handler`, `--behavior`, `--input`, `--output`, `--kind`, `--field`, `--over`, `--as` |
| `add-wire <from> <to>` | `op.addWire(...)` | from, to | `--carries`, `--flow`, `--error`, `--condition` |
| `remove-piece <id>` | `op.removePiece(id)` | id | `--cascade` |
| `remove-wire <from> <to>` | `op.removeWire(from, to)` | from, to | — |
| `test <id>` | `op.test(id, payload)` | id | `--payload <json>` or stdin |
| `execute <id>` | `op.execute(id, payload)` | id | `--payload <json>` or stdin |
| `check` | `op.check(yaml)` | none | `--yaml <string>` or stdin |
| `resume-gate <id>` | `op.resumeGate(...)` | id | `--payload <json>`, `--condition` |
| `event-log` | `op.readEventLog()` | none | — |
| `clear-log` | `op.clearEventLog()` | none | — |

**4. Input patterns**

- `--payload <json>` — JSON string passed as flag
- `stdin` — pipe JSON payload when stdin is not a TTY
- `--yaml <string>` — YAML string for `check`
- Show examples of both patterns

**5. Output format**

- Default: pretty-printed JSON (`JSON.stringify(result, null, 2)`)
- `--format compact`: key-value pairs for quick scanning
- `vict graph` always outputs raw YAML (not JSON)
- `brief --format compact` outputs a custom summary (types, behaviors, counts)

**6. Key CLI behaviors (from field testing)**

- **`--cascade` on remove-piece**: Traces the piece, finds all connected wires, removes them, then removes the piece. Returns `{ ...result, cascade: { wiresRemoved: N } }`.
- **Write behavior warning**: When adding a wire to a store piece, the CLI warns if a `write` behavior on the source already stores data — prevents duplicate writes.
- **Trace error for non-existent pieces**: Returns `{ error: "Piece not found: <id>" }` instead of crashing.
- **Payload from stdin**: `echo '{"q":"test"}' | vict execute search-input` — 100ms timeout on stdin read, non-blocking for TTY.

**7. CLI grows with phases**

Phase 13 adds: `playbooks`, `playbook <name>`, `build-plan`
Phase 14 adds: `diagnose <id>`, `heal --diagnosis <json>`
Phase 16 adds: `build --plan`, `debug --piece`, `iterate --plan`

Note these as "planned additions" in a section at the end. Do NOT document them as if they exist.

### Writing style

Same as 07-operator.md. Follow the 04-agent.md pattern.

---

## Verification

After completing all three tasks:

1. **File count**: `docs/spec/` should have 8 files (01-06 original, 07-08 new)
2. **Content integrity**: Specs 01-06 should only have surgical changes where divergences were found
3. **AGENTS.md references**: Grep for any broken paths
   ```bash
   grep -r "fundementals" AGENTS.md  # should be empty
   grep -r "PRINCIPLES.md" AGENTS.md  # should be empty (now docs/spec/02-principles.md)
   ```
4. **No code changes**: `git diff --stat` should show only docs/spec/ changes
5. **Commit**:
   ```bash
   git add docs/spec/
   git commit -m "Audit specs 01-06 + add 07-operator.md, 08-cli.md

   01-06: surgical updates where code outgrew spec
   07: Operator HTTP client spec (16 methods, types, architectural decisions)
   08: vict CLI spec (16 commands, flags, input patterns, output formats)"
   ```

## What NOT to do

- Do NOT write specs 09-11 — those are blocked on future phases
- Do NOT change any code files
- Do NOT change AGENTS.md (references already point to docs/spec/)
- Do NOT add content about features that don't exist yet (playbooks, healer, master)
- Do NOT include implementation details (private methods, internal helpers)
- Do NOT copy-paste the entire source code into the spec — document the contract, not the implementation
- Do NOT document `POST /restart` unless you verify it's actually implemented in the code
