# Phase 13-A — Playbook System + CLI Commands

## Before you start

1. Phase 12 and 12.5 passed. The operator works. The CLI works.
2. Read `phase12-eval-fresh.md` and `phase12.5-results.md` — understand what works and what still requires manual reasoning.
3. Read `AGENTS.md` — understand the framework architecture.
4. Read `agent/src/operator.ts`, `agent/src/types.ts`, and `agent/src/cli.ts` — understand the current operator API and CLI surface.

## What you're building

The operator gives agents hands. The CLI gives agents a native bash surface. Now they need a brain. Not a planner that reasons from scratch — a **playbook system**: verified graph patterns stored as data, served from the running app, discoverable by any agent through the CLI.

A playbook entry is a **complete reasoning package**:
- **when** — when to consider this pattern
- **reasoning** — the decision tree (authored, not generated)
- **graph** — the base structure with `${variables}` to fill
- **choices** — what the agent needs to decide
- **variants** — named modifications that adapt the pattern

The agent reads playbook entries via `vict playbooks` and `vict playbook <name>`, matches a task to the closest pattern, fills the choices, and runs `vict build-plan` to build.

## Architecture

### Storage: YAML, loaded at boot, served via HTTP

Playbooks are data files, not code. They follow the same pattern as grammar.yaml:

```
lang-app/
  grammar.yaml          ← types, contracts, behaviors, guide (exists)
  playbooks/
    data-flow.yaml      ← patterns for data movement (search, store, read)
    control-flow.yaml   ← patterns for branching, gating, parallel
    error-handling.yaml ← patterns for error routing and recovery

lang-ai/
  grammar.yaml          ← exists
  playbooks/
    conversation.yaml   ← patterns for chat flows

lang-space/
  grammar.yaml          ← exists
  playbooks/
    layout.yaml         ← patterns for spatial structures
```

Each language module can ship playbook patterns alongside its grammar. The runtime loads both at boot.

### HTTP surface: two new endpoints

```
GET /playbooks            → catalog (name + when + tags for every pattern)
GET /playbooks/:name      → full entry (reasoning + graph + choices + variants)
```

The catalog is lightweight — just enough for an agent to match. The full entry is loaded on demand when the agent picks a match.

### Operator: three new methods

```ts
async playbooks(): Promise<PlaybookCatalog>
async playbook(name: string): Promise<PlaybookEntry>
async buildPlan(plan: GraphPlan): Promise<BuildPlanResult>
```

### CLI: three new commands

```
vict playbooks              → operator.playbooks()
vict playbook <name>        → operator.playbook(name)
vict build-plan <json>      → operator.buildPlan(plan)
```

These follow the same pattern as existing CLI commands — argument parsing → operator call → print JSON.

### Playbook entry format

```yaml
- name: search-with-external-api
  tags: [source, function, call, sink, error-handling]
  when: |
    The task needs an entry point that receives user input,
    looks something up from an external system,
    and returns results. Errors should be handled separately.

  reasoning: |
    1. User input → need a source (entry point)
    2. Lookup → need a function that calls an external API (call behavior)
    3. Results → need a sink to output them
    4. External calls fail → need error handling on a separate wire
    5. Error handling → function with call behavior to log to external service,
       OR function with write behavior to store errors locally

    Decision points:
    - Is the lookup a simple API call? → use call behavior (no handler needed)
    - Is the lookup complex logic? → use handler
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
    - "${lookup}: simple API call (behavior: call with url) or complex logic (handler)?"
    - "${output}: what format should results take?"
    - "${on-error}: external error service (call behavior) or local store (write behavior)?"

  variants:
    - name: search-with-local-store
      when: "errors should be stored locally, not sent to an external service"
      changes:
        - remove: { piece: ${on-error} }
        - add:
            pieces:
              - id: ${error-store}
                type: store
              - id: ${log-error}
                type: function
                does: "Log errors to local store"
            wires:
              - from: ${lookup}
                to: ${log-error}
                error: true
              - from: ${log-error}
                to: ${error-store}
```

### Type definitions

Add to `agent/src/types.ts`:

```ts
// ── Playbook Types ───────────────────────────────────────────

/** Lightweight catalog entry — served by GET /playbooks */
export interface PlaybookCatalogEntry {
  name: string;
  tags: string[];
  when: string;
}

/** Full playbook entry — served by GET /playbooks/:name */
export interface PlaybookEntry {
  name: string;
  tags: string[];
  when: string;
  reasoning: string;
  graph: PlaybookGraph;
  choices: string[];
  variants: PlaybookVariant[];
}

export interface PlaybookGraph {
  pieces: PlaybookPiece[];
  wires: PlaybookWire[];
}

export interface PlaybookPiece {
  id: string;               // may contain ${variables}
  type: string;
  does: string;              // may contain ${variables}
  input?: string;
  output?: string;
  handler?: string;
  behavior?: { type: string; fields: Record<string, any> };
  properties?: Record<string, any>;
}

export interface PlaybookWire {
  from: string;              // may contain ${variables}
  to: string;                // may contain ${variables}
  carries?: string;
  flow?: string;
  error?: boolean;
  condition?: string;
}

export interface PlaybookVariant {
  name: string;
  when: string;
  changes: PlaybookVariantChange[];
}

export interface PlaybookVariantChange {
  remove?: { piece?: string; wire?: { from: string; to: string } };
  add?: {
    pieces?: PlaybookPiece[];
    wires?: PlaybookWire[];
  };
}

/** Catalog response from GET /playbooks */
export type PlaybookCatalog = PlaybookCatalogEntry[];

/** A resolved plan ready for building — ${variables} filled in */
export interface GraphPlan {
  task: string;
  sourcePlaybook: string;         // which playbook entry this came from
  pieces: PieceDef[];             // reuses existing PieceDef from operator types
  wires: WireDef[];               // reuses existing WireDef from operator types
  choices: Record<string, string>; // which choices were made and why
  questions: string[];             // things the task didn't specify
  assumptions: string[];           // things assumed, stated explicitly
}

/** Result from buildPlan() */
export interface BuildPlanResult {
  pieces: Array<{ id: string; success: boolean; error?: string }>;
  wires: Array<{ from: string; to: string; success: boolean; error?: string }>;
  allApplied: boolean;
}
```

## Implementation steps

### Step 1: Playbook YAML files

Create `lang-app/playbooks/data-flow.yaml` with these initial patterns:

1. **search-with-external-api** — entry point → lookup → output + error path (shown above)
2. **store-then-read** — entry point → write to store → function reads store → output
3. **passthrough-pipeline** — entry point → transform → transform → output (for data transformation chains)

Create `lang-app/playbooks/control-flow.yaml` with:

4. **human-approval** — entry point → check → gate → two condition branches (approve/reject)
5. **parallel-processing** — entry point → fan → function → join → output (items processed independently, then collected)

Create `lang-app/playbooks/error-handling.yaml` with:

6. **error-to-external-service** — wraps any function with error wire to external logging (call behavior)
7. **error-to-local-store** — wraps any function with error wire to local store (write behavior)

Each pattern must follow the full format: name, tags, when, reasoning, graph, choices, variants.

### Step 2: Runtime — load playbooks at boot

In `runtime/src/http.ts`, add two new endpoints:

```
GET /playbooks        → returns the catalog
GET /playbooks/:name  → returns the full entry
```

The runtime needs to:
1. At boot, scan loaded language module directories for `playbooks/` folders
2. Parse all YAML files found
3. Store them indexed by name
4. Serve catalog (lightweight) and individual entries (full) via HTTP

Where to hook in: the `serve()` function in `http.ts` already has a route dispatcher. Add the two new routes. The playbook data can be loaded during boot and stored on the app instance.

Read `runtime/src/http.ts` to understand the existing route pattern. Follow it exactly.

### Step 3: Operator — add playbook methods

In `agent/src/operator.ts`, add:

```ts
async playbooks(): Promise<PlaybookCatalog>
async playbook(name: string): Promise<PlaybookEntry>
async buildPlan(plan: GraphPlan): Promise<BuildPlanResult>
```

- `playbooks()` → `GET /playbooks` → returns catalog
- `playbook(name)` → `GET /playbooks/:name` → returns full entry
- `buildPlan(plan)` → converts `GraphPlan` to `OperatorEditBatch` and calls `POST /edit`

For `buildPlan`: convert each `PieceDef` and `WireDef` in the plan to the engine batch format using the existing `toEngineBatch` logic. Send as a single batch. Return structured results.

### Step 4: CLI — add playbook commands

In `agent/src/cli.ts`, add three new commands to the command switch:

```ts
case 'playbooks':    return cmdPlaybooks(args);
case 'playbook':     return cmdPlaybook(args);
case 'build-plan':   return cmdBuildPlan(args);
```

**`vict playbooks`** — browse the catalog:
```ts
async function cmdPlaybooks(args: string[]): Promise<void> {
  const catalog = await op.playbooks();
  print(catalog);
}
```

**`vict playbook <name>`** — read a full entry:
```ts
async function cmdPlaybook(args: string[]): Promise<void> {
  const parsed = parseArgs(args);
  const [name] = parsed._positional;
  if (!name) {
    console.error(JSON.stringify({ error: 'Usage: vict playbook <name>' }));
    process.exit(1);
  }
  try {
    print(await op.playbook(name));
  } catch (err: any) {
    console.error(JSON.stringify({ error: err.message ?? String(err) }));
    process.exit(1);
  }
}
```

**`vict build-plan <plan-json>`** — execute a plan:
```ts
async function cmdBuildPlan(args: string[]): Promise<void> {
  const parsed = parseArgs(args);
  let planJson = parsed.plan as string;

  if (!planJson) {
    // Try stdin
    planJson = await readStdin();
  }

  if (!planJson) {
    console.error(JSON.stringify({ error: 'Usage: vict build-plan --plan <json>' }));
    process.exit(1);
  }

  let plan: GraphPlan;
  try {
    plan = JSON.parse(planJson);
  } catch {
    console.error(JSON.stringify({ error: 'Invalid JSON in --plan' }));
    process.exit(1);
  }

  print(await op.buildPlan(plan));
}
```

Add a `readStdin()` helper (if it doesn't already exist — check first, the CLI may already have one for payloads):

```ts
async function readStdin(): Promise<string> {
  if (process.stdin.isTTY) return '';
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString().trim();
}
```

Update the help text to include the three new commands.

### Step 5: Update protocols.ts

Add a new protocol for the playbook workflow:

```ts
playbook: [
  '1. vict brief — learn the app',
  '2. vict playbooks — browse the catalog',
  '3. Pick closest pattern — vict playbook <name> for full reasoning',
  '4. Fill choices and ${variables} based on the task',
  '5. Apply variant if the task matches a variant\'s "when"',
  '6. vict build-plan --plan <json> — build the graph in one batch',
  '7. vict test <id> --payload <json> — verify each piece',
  '8. vict execute <id> --payload <json> — run the full flow',
],
```

### Step 6: Update exports

Update `agent/src/index.ts` to export the new types.

## Tests to write

### Playbook YAML validation

```ts
// Verify each playbook YAML file parses correctly
// Verify every pattern has: name, when, reasoning, graph, choices
// Verify every graph piece has a valid type (check against grammar types)
// Verify every graph wire connects types that the grammar allows
```

### Runtime playbook endpoints

```ts
// GET /playbooks returns array of catalog entries
// GET /playbooks/:name returns full entry
// GET /playbooks/nonexistent returns 404
// Catalog entries have name, tags, when (no graph, no reasoning)
// Full entries have everything
```

### Operator playbook methods

```ts
// operator.playbooks() returns catalog
// operator.playbook('search-with-external-api') returns full entry
// operator.playbook('nonexistent') throws clear error
```

### Operator buildPlan

```ts
// buildPlan with valid plan → all pieces and wires created, allApplied: true
// buildPlan with invalid piece type → allApplied: false, error message identifies the bad piece
// buildPlan with invalid wire (wrong connection) → allApplied: false, error message identifies the bad wire
// buildPlan creates pieces and wires in a single batch (atomic)
```

### CLI playbook commands

```ts
// vict playbooks returns JSON array
// vict playbook search-with-external-api returns full entry with reasoning
// vict playbook nonexistent returns error
// vict build-plan --plan '<valid json>' builds the graph
// echo '<json>' | vict build-plan reads plan from stdin
// vict build-plan with invalid JSON returns error
```

### Graph validity

```ts
// Each playbook graph, when built via buildPlan, produces a valid graph
// Each playbook graph can be verified with vict check
```

## What NOT to do

- Do NOT implement AI reasoning in the planner — the reasoning is authored in YAML, not generated
- Do NOT call LLM APIs from any of this code
- Do NOT hardcode playbook data in TypeScript — it lives in YAML files
- Do NOT validate playbook graphs against the grammar at runtime — that's what `/check` is for. Validation happens when you call `buildPlan` and the engine rejects invalid edits.
- Do NOT add playbook editing endpoints (POST /playbooks) — that's a future addition. For now, patterns are loaded at boot from YAML.
- Do NOT put all playbooks in one YAML file — split by category so they're maintainable
- Do NOT couple the playbook format to a specific language module — the format is the same across all languages. Only the content (types, behaviors) changes.

## Run after implementation

```bash
cd /Users/YBRJ/Desktop/RZ/Vict/engine && npm test
cd /Users/YBRJ/Desktop/RZ/Vict/grammar && npm test
cd /Users/YBRJ/Desktop/RZ/Vict/lang-app && npm test
cd /Users/YBRJ/Desktop/RZ/Vict/runtime && npm test
cd /Users/YBRJ/Desktop/RZ/Vict/agent && npm test
```

All tests must pass. No regressions.
