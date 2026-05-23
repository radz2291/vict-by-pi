# Phase 16 — Agent Master + CLI Commands

## Before you start

1. Phase 15 passed. The agent plans, builds, debugs, and heals across multiple languages.
2. READ all phase results: `phase11-results.md` through `phase15-results.md`. Understand the full progression.
3. Read `agent/src/cli.ts` — understand the current CLI surface.

## Purpose

The agent now has all the individual capabilities:
- **Operator + CLI** (12/12.5): typed HTTP calls via bash commands
- **Playbook** (13): task → graph plan via `vict playbooks` + `vict build-plan`
- **Healer** (14): diagnose and fix via `vict diagnose` + `vict heal`
- **Multi-language** (15): all of the above across language boundaries

But these are still separate commands the agent has to coordinate manually. Phase 16 combines them into three autonomous commands:

```
vict build <task>       → plan → build → test → heal → verify → report
vict debug [--piece <id>] → diagnose → heal → verify → report
vict iterate <change>    → plan change → build → verify → report
```

No manual step selection. No protocol switching. One command, one result.

## What to build

### Add `master.ts` to `@vict/agent`

```
agent/src/
  briefing.ts        ← existing
  trace.ts           ← existing
  protocols.ts       ← existing
  operator.ts        ← existing
  healer.ts          ← existing
  master.ts          ← NEW — autonomous build/debug/iterate loop
  cli.ts             ← existing — add build, debug, iterate commands
  types.ts           ← updated
  index.ts           ← updated to export master
```

### `master.ts`

```ts
export class Master {
  constructor(
    private operator: Operator,
    private healer: Healer,
  ) {}

  async build(task: string, options?: BuildOptions): Promise<BuildReport>
  async debug(options?: DebugOptions): Promise<DebugReport>
  async iterate(change: string, options?: IterateOptions): Promise<IterateReport>
}
```

The master does NOT take a planner/playbook as a dependency. It reads playbooks through the operator (`operator.playbooks()`, `operator.playbook()`). The "planning" is the agent's job — it reads the playbook, fills the choices, and calls `master.build(task)` with a description that includes the chosen pattern.

Actually — the master should be simpler than that. The master is a **loop coordinator**, not a brain. It coordinates the operator + healer in a retry loop. The agent (the thing calling the master) does the reasoning.

### The three loops

**`master.build(task)`** — the agent has already chosen a playbook pattern and filled choices. The master takes the description, calls the playbook, builds the plan, and verifies it works.

Wait — the master shouldn't call playbooks. The agent calls playbooks. The master is for when the agent already has a plan and wants to build-verify-heal it autonomously.

Let me reconsider. The master's value is: **given a task description, autonomously produce a working app.** It needs to be able to:
1. Read playbooks and pick a pattern
2. Build the plan
3. Test each piece
4. If anything fails, diagnose and heal
5. Verify the full flow works

But the playbook matching (which pattern to use, which variant, how to fill choices) requires reasoning. The master doesn't reason — it coordinates. So the agent does the reasoning and calls master methods for the execution loop.

Better design:

```ts
export class Master {
  constructor(
    private operator: Operator,
    private healer: Healer,
  ) {}

  /** Build a plan and verify it works. Auto-heal on failures. */
  async buildAndVerify(plan: GraphPlan, testPayload?: any): Promise<BuildReport>

  /** Diagnose failures in the running app and fix them. */
  async debugAndFix(pieceId?: string): Promise<DebugReport>

  /** Add changes to a running app and verify nothing broke. */
  async iterateAndVerify(change: GraphPlan, testPayload?: any): Promise<IterateReport>
}
```

**`buildAndVerify`** — takes a filled-in plan, builds it, tests each piece, heals failures, executes the full flow:
1. `operator.buildPlan(plan)` → build
2. For each piece: `operator.test(id, payload)` → test
3. If any fail: `healer.diagnose(id)` → `healer.heal(diagnosis)` → heal
4. `operator.execute(sourceId, testPayload)` → verify
5. Return BuildReport

**`debugAndFix`** — finds broken pieces, diagnoses, heals, verifies:
1. If pieceId provided: `healer.diagnose(pieceId)` → `healer.heal(diagnosis)`
2. If no pieceId: check event log for errors, diagnose each
3. `operator.execute(sourceId, testPayload)` → verify
4. Return DebugReport

**`iterateAndVerify`** — applies a change plan, verifies existing state preserved:
1. `operator.buildPlan(change)` → apply changes
2. `operator.execute(sourceId, testPayload)` → verify
3. `operator.readState()` → confirm state preserved
4. Return IterateReport

### CLI commands

Add to `agent/src/cli.ts`:

```
vict build --plan <json> [--test-from <source-id>] [--test-payload <json>]
vict debug [--piece <id>] [--test-from <source-id>] [--test-payload <json>]
vict iterate --plan <json> [--test-from <source-id>] [--test-payload <json>]
```

All three accept `--plan` as JSON or stdin. All three accept optional test parameters for verification.

```ts
async function cmdBuild(args: string[]): Promise<void> {
  const parsed = parseArgs(args);
  const planJson = await readPlanInput(parsed);
  if (!planJson) {
    console.error(JSON.stringify({ error: 'Usage: vict build --plan <json>' }));
    process.exit(1);
  }
  const plan = JSON.parse(planJson);
  const master = new Master(op, new Healer(op));
  const result = await master.buildAndVerify(
    plan,
    parsed.testPayload ? JSON.parse(parsed.testPayload as string) : undefined
  );
  print(result);
}

async function cmdDebug(args: string[]): Promise<void> {
  const parsed = parseArgs(args);
  const master = new Master(op, new Healer(op));
  const result = await master.debugAndFix(parsed.piece as string | undefined);
  print(result);
}

async function cmdIterate(args: string[]): Promise<void> {
  const parsed = parseArgs(args);
  const planJson = await readPlanInput(parsed);
  if (!planJson) {
    console.error(JSON.stringify({ error: 'Usage: vict iterate --plan <json>' }));
    process.exit(1);
  }
  const plan = JSON.parse(planJson);
  const master = new Master(op, new Healer(op));
  const result = await master.iterateAndVerify(
    plan,
    parsed.testPayload ? JSON.parse(parsed.testPayload as string) : undefined
  );
  print(result);
}
```

### Update `protocols.ts`

```ts
master: [
  "1. vict playbooks — find the right pattern",
  "2. vict playbook <name> — read the reasoning",
  "3. Fill choices, construct plan JSON",
  "4. vict build --plan '<json>' --test-from <source-id> — build, test, heal, verify autonomously",
  "",
  "To debug a running app:",
  "  vict debug --piece <broken-id> — diagnose, heal, verify",
  "",
  "To iterate on a running app:",
  "  vict iterate --plan '<json>' — add changes, verify nothing broke",
],
```

## Tests to write

- `master.buildAndVerify(validPlan)` → `verified: true`, all pieces created
- `master.buildAndVerify(planWithBadPiece)` → healing attempted, report shows what happened
- `master.debugAndFix('broken-piece')` → diagnosis found, fix applied, `verified: true`
- `master.debugAndFix()` with no pieceId → scans event log, finds errors, fixes them
- `master.iterateAndVerify(changePlan)` → changes applied, state preserved
- CLI: `vict build --plan '<json>'` returns BuildReport
- CLI: `vict debug --piece <id>` returns DebugReport
- CLI: `vict iterate --plan '<json>'` returns IterateReport

## What NOT to do

- Do NOT make the master call LLMs — it's a deterministic loop of build → test → heal → verify
- Do NOT put playbook matching inside the master — that's the calling agent's job
- Do NOT add retry logic that masks real failures — the loop runs once, reports what happened
- Do NOT skip the gauntlet eval in the evaluation prompt
- Do NOT declare victory if the master needs human intervention to complete any eval
