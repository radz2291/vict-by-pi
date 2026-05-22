# Phase 16 — Agent Master

## Before you start

1. Phase 15 passed. The agent plans, builds, debugs, and heals across multiple languages.
2. READ all phase results: `phase11-results.md` through `phase15-results.md`. Understand the full progression.

## Purpose

The agent now has all the individual capabilities:
- **Operator** (12): typed HTTP calls, zero guessing
- **Planner** (13): task → graph plan
- **Healer** (14): diagnose and fix broken flows
- **Multi-language** (15): all of the above across language boundaries

But these are still separate tools the agent has to coordinate manually. Phase 16 combines them into one autonomous loop:

**Task in → orient → plan → build → test → heal → verify → done.**

No manual step selection. No protocol switching. The master agent takes a task and delivers a working app.

## What to build

### Add `master.ts` to `@vict/agent`

```
agent/src/
  briefing.ts        ← existing
  trace.ts           ← existing
  protocols.ts       ← existing
  operator.ts        ← existing
  planner.ts         ← existing
  healer.ts          ← existing
  master.ts          ← NEW — autonomous build/debug/iterate loop
  types.ts           ← updated
  index.ts           ← updated to export master
```

### `master.ts`

```ts
export class Master {
  constructor(
    private operator: Operator,
    private planner: Planner,
    private healer: Healer,
  ) {}

  async build(task: string, options?: BuildOptions): Promise<BuildReport>
  async debug(options?: DebugOptions): Promise<DebugReport>
  async iterate(change: string, options?: IterateOptions): Promise<IterateReport>
}

interface BuildOptions {
  maxRetries?: number;        // default: 3 — how many heal+retry cycles before giving up
  requireVerification?: boolean;  // default: true — must execute successfully to count as done
  language?: string;          // restrict to one language (for simple apps)
}

interface DebugOptions {
  pieceId?: string;           // if known, start here
  maxDepth?: number;          // default: 5 — how many diagnosis hops across language boundaries
}

interface IterateOptions {
  preserveState?: boolean;   // default: true — don't lose store data
}

interface BuildReport {
  task: string;
  plan: GraphPlan;
  built: boolean;
  verified: boolean;
  pieces: Array<{ id: string; type: string; language: string }>;
  healingPerformed: HealingAttempt[];
  executeResult?: ExecutionResult;
  attempts: number;          // how many plan→build→heal cycles
  duration: number;          // total time in ms
}

interface HealingAttempt {
  diagnosis: Diagnosis;
  healResult: HealResult;
  retried: boolean;
}

interface DebugReport {
  diagnoses: Diagnosis[];
  healsPerformed: HealingAttempt[];
  verified: boolean;
  executeResult?: ExecutionResult;
}

interface IterateReport {
  change: string;
  plan: GraphPlan;
  editResult: EditResult;
  verified: boolean;
  statePreserved: boolean;
  executeResult?: ExecutionResult;
}
```

### The master.build loop

```
master.build("build an order processing system")

1. ORIENT
   operator.brief() → learn the grammar

2. PLAN
   planner.plan(task) → GraphPlan

3. BUILD
   operator.buildPlan(plan) → result
   if (!result.allApplied) → adjust plan, retry build (up to maxRetries)

4. TEST
   for each piece in plan: operator.test(id, minimalPayload)
   if any fail → go to HEAL

5. HEAL
   for each failing piece:
     healer.diagnose(pieceId) → diagnosis
     healer.heal(diagnosis) → result
     if (!verified) → increment attempts, if < maxRetries → go to PLAN (re-plan around the failure)
     if attempts >= maxRetries → report failure

6. EXECUTE
   operator.execute(sourceId, payload) → result
   if (!success) → go to HEAL with the failing pieceId

7. VERIFY
   operator.readState() → confirm pieces exist, stores have data, no errors in event log

8. REPORT
   return BuildReport with full details
```

### The master.debug loop

```
master.debug({ pieceId: "broken-thing" })

1. DIAGNOSE
   healer.diagnose(pieceId) → diagnosis

2. HEAL
   healer.heal(diagnosis) → result
   if (!verified) → try different fix approach (up to maxDepth diagnoses)

3. VERIFY
   operator.execute(sourceId, payload)

4. REPORT
   return DebugReport
```

### The master.iterate loop

```
master.iterate("add email notifications for failed orders")

1. READ
   operator.readGraph() → current graph
   operator.brief() → grammar + state

2. PLAN
   planner.plan(change) → GraphPlan (with awareness of existing pieces)

3. BUILD
   operator.buildPlan(plan) → result

4. VERIFY
   operator.execute(sourceId, payload)
   operator.readState() → confirm state preserved

5. REPORT
   return IterateReport
```

### Update `protocols.ts`

The protocols can now reference master methods:

```ts
export const protocols = {
  // Original protocols still available for manual use
  build: [...],
  debug: [...],
  iterate: [...],
  onboard: [...],
  heal: [...],
  "multi-build": [...],

  // Master protocol — autonomous
  master: [
    "1. master.build(task) — plan, build, test, heal, verify. Fully autonomous.",
    "2. master.debug({ pieceId }) — diagnose, heal, verify. Fully autonomous.",
    "3. master.iterate(change) — plan change, edit, test, verify. Fully autonomous.",
  ],
};
```

## Write tests FIRST

- `master.build("search feature")` → builds a 4-piece graph, executes successfully, returns BuildReport with `verified: true`
- `master.build("invalid task that can't be built")` → returns BuildReport with `built: false`, attempts exhausted
- `master.build` with handler that fails → healing happens automatically, BuildReport shows HealingAttempt
- `master.debug({ pieceId: "broken" })` → diagnoses and fixes, DebugReport with `verified: true`
- `master.iterate("add error logging")` → adds error wires, verifies state preserved, IterateReport
- `master.build` with maxRetries: 0 → no healing, fails on first build error
- Test that build report includes all pieces, their languages, and execution duration

## Evaluation — full autonomy tasks

### Eval 1: "Build an order processing system"

```
master.build("build an order processing system that validates orders, charges payment, and emails receipts")
```

The master must:
1. Plan: source, function (validate), function (charge), sink (email receipt), error paths
2. Build: create all pieces and wires
3. Test: test each piece
4. Execute: run the full flow with a test order
5. Heal: if anything fails, diagnose and fix
6. Report: return full BuildReport

The agent does nothing manually. The output is a BuildReport.

### Eval 2: "Build a chat app with AI and layout"

```
master.build("build a chat app with AI agent responses and a sidebar layout")
```

Multi-language. The master must:
1. Plan across lang-app + lang-ai + lang-space
2. Build all pieces and cross-connections
3. Execute and verify the full flow

### Eval 3: Debug without guidance

1. Take the app from Eval 1
2. Break it: replace the charge handler with one that throws
3. Execute → observe failure
4. `master.debug({ pieceId: "charge" })` — the master diagnoses, heals, and verifies

The agent doesn't tell the master what's wrong or how to fix it. The master figures it out.

### Eval 4: Iterate on a running app

1. Start with the chat app from Eval 2
2. `master.iterate("add a search feature with results stored for recent queries")`
3. The master must add pieces without breaking the existing chat flow
4. Verify: existing state preserved, new pieces work

### Eval 5: The gauntlet — break, fix, extend, repeat

1. `master.build("build a contact form that logs submissions and alerts on errors")`
2. After it works, break it: remove the error wire
3. `master.debug()` without specifying pieceId — the master must find the problem itself
4. After fix, `master.iterate("add rate limiting — max 5 submissions per hour")`
5. Verify everything still works: contact form + error handling + rate limiting

This is the full cycle: build → break → debug → fix → extend → verify.

### Loop until all 5 evals pass

Write `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/phase16-results.md`:

```markdown
# Phase 16 — Agent Master Report

## Eval results

| Eval | Task | Built? | Debugged? | Iterated? | Fully autonomous? | Attempts |
|---|---|---|---|---|---|---|
| 1 | Order processing | yes/no | N/A | N/A | yes/no | N |
| 2 | Chat + AI + layout | yes/no | N/A | N/A | yes/no | N |
| 3 | Debug charge failure | N/A | yes/no | N/A | yes/no | N |
| 4 | Add search to chat | N/A | N/A | yes/no | yes/no | N |
| 5 | Full gauntlet | yes/no | yes/no | yes/no | yes/no | N |

## Autonomy assessment

For each eval, answer:
- Did the agent have to manually intervene at any point?
- Did the master loop itself without external guidance?
- Were healing attempts reasonable (not thrashing)?

## Full progression: Phase 11 → Phase 16

| Metric | Phase 11 (raw HTTP) | Phase 12 (operator) | Phase 13 (planner) | Phase 14 (healer) | Phase 15 (multi) | Phase 16 (master) |
|---|---|---|---|---|---|---|
| Guesses about API | N | 0 | 0 | 0 | 0 | 0 |
| Manual piece design | yes | yes | no | no | no | no |
| Manual debugging | yes | yes | yes | no | no | no |
| Cross-language | no | no | no | no | yes | yes |
| Autonomous loop | no | no | no | no | no | yes |

## Final agent package state

List all files in `@vict/agent/src/` with their purpose:

```
briefing.ts   — ...
trace.ts      — ...
protocols.ts  — ...
operator.ts   — ...
planner.ts    — ...
healer.ts     — ...
master.ts     — ...
types.ts      — ...
index.ts      — ...
```

## Verdict

- **PASS** — All 5 evals pass. The agent is a master Vict agent: task in, working app out, fully autonomous across build/debug/iterate/multi-language.
- **RETRY** — Some evals fail. List what needs fixing. Loop back.
```

**This is the final gate.** Do NOT consider the v4-B migration complete until this verdict is PASS.

## What NOT to do

- Do NOT add retry logic inside the master that masks real failures — maxRetries is a circuit breaker, not a persistence mechanism
- Do NOT make the master call LLMs — it's a deterministic loop of planner → operator → healer
- Do NOT skip the gauntlet eval — it tests the full cycle, not just individual capabilities
- Do NOT declare victory if the master needs human intervention to complete any eval