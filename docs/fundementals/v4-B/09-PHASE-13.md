# Phase 13 — Agent Planner

## Before you start

1. Phase 12 passed. The operator works. Zero guesses. Zero source code reads.
2. READ `phase12-results.md` to understand what the operator handles well and what still requires the agent to think hard about.

## Purpose

In Phase 12 the agent can *execute* any protocol. But it still has to *decide* what to build. When you say "add a source piece," it knows how. But when you say "build me a search feature," it has to figure out: source? function? sink? What wires? What contracts? What error paths?

That reasoning belongs in the agent package too. The planner takes a task description and the grammar, and outputs a graph plan — a list of pieces and wires that, when built, implement the task.

## What to build

### Add `planner.ts` to `@vict/agent`

```
agent/src/
  briefing.ts        ← existing
  trace.ts           ← existing
  protocols.ts       ← existing
  operator.ts        ← existing (Phase 12)
  planner.ts         ← NEW — task → graph plan
  types.ts           ← updated with plan types
  index.ts           ← updated to export planner
```

### `planner.ts`

```ts
export class Planner {
  constructor(private operator: Operator) {}

  async plan(task: string): Promise<GraphPlan>
}
```

The planner:

1. Calls `operator.brief()` to learn the grammar
2. Reads the task description
3. Reasons about what pieces are needed based on grammar types, contracts, and guide
4. Returns a plan that can be executed by the operator

### Plan structure

```ts
interface GraphPlan {
  task: string;                          // original task
  pieces: PlannedPiece[];                // pieces to create
  wires: PlannedWire[];                  // wires to connect them
  questions: string[];                    // things the planner couldn't determine (optional decisions)
  assumptions: string[];                  // things the planner assumed (stated explicitly)
}

interface PlannedPiece {
  id: string;
  type: string;
  does: string;
  input?: string;
  output?: string;
  handler?: string;                      // if this needs a handler (novel logic)
  behavior?: { type: string; fields: Record<string, any> }; // if this uses a built-in
  properties?: Record<string, any>;
}

interface PlannedWire {
  from: string;
  to: string;
  carries: string;
  flow?: string;
  error?: boolean;
  condition?: string;
}
```

### How the planner reasons

The planner uses the grammar as its worldview. It doesn't guess — it deduces from what the grammar declares:

1. **Task decomposition** — "search feature" → needs entry point (source), logic (function), output (sink), error handling (function with error wire)
2. **Type selection** — from grammar.types, pick the right types for each role
3. **Contract threading** — from grammar.contracts, make sure input/output contracts match across wires
4. **Behavior vs handler** — from grammar.behaviors, use built-ins when possible. Only use handlers for novel logic. State the assumption.
5. **Error paths** — from grammar.guide.rules, determine if error wires are needed. Default: add error wires on functions that call external services. State the assumption.
6. **Open questions** — things the task doesn't specify (e.g., "what should happen on error?") → listed in `questions` so the caller can clarify

### Plan execution

Add to `operator.ts`:

```ts
async buildPlan(plan: GraphPlan): Promise<BuildPlanResult>

interface BuildPlanResult {
  pieces: Array<{ id: string; success: boolean; error?: string }>;
  wires: Array<{ from: string; to: string; success: boolean; error?: string }>;
  allApplied: boolean;
}
```

`buildPlan` adds all pieces, then all wires, in a single `/edit` batch. If anything fails, nothing applies. The agent can inspect the errors, adjust the plan, and retry.

## Write tests FIRST

- `planner.plan("build a search feature")` with lang-app grammar → returns plan with source, function, sink, error function, and matching contracts
- `planner.plan("send email notifications")` → returns plan using `call` behavior instead of handler
- `planner.plan("process orders in parallel")` → returns plan with fan + join types
- `planner.plan("wait for human approval")` → returns plan with gate type
- Planner with a task that's ambiguous → returns questions in `plan.questions`
- Planner with a task that requires assumptions → lists them in `plan.assumptions`
- `operator.buildPlan(plan)` — executes a plan, returns results
- `operator.buildPlan(plan)` where one wire has wrong contract → returns errors, `allApplied: false`

## Evaluation — task in, working graph out

Boot the test app. Run these eval tasks. The agent uses the planner to design the graph, then the operator to build and verify it.

### Eval 1: "Build a search feature"

```
planner.plan("build a search feature") → plan
operator.buildPlan(plan) → build result
operator.test each piece → verify
operator.execute(sourceId, { text: "hello" }) → verify flow runs end-to-end
```

The agent must not manually decide what pieces to add. The planner decides. The operator builds.

### Eval 2: "Build order processing with parallel charging"

```
planner.plan("process orders in parallel, charging each one, then summarize") → plan
operator.buildPlan(plan) → build result
```

The plan must include fan, join, and individual function pieces. The agent doesn't design the fan/join — the planner does.

### Eval 3: "Build an escalation flow with human approval"

```
planner.plan("escalate to a human agent and wait for response, with a timeout fallback") → plan
operator.buildPlan(plan) → build result
```

The plan must include a gate with two outgoing wires (responded, timeout). The planner reasons about this from the grammar's gate definition.

### Eval 4: Ambiguous task — planner asks questions

```
planner.plan("add a notification") → plan with questions
```

The task doesn't specify: notification of what? Via what channel? On what event? The planner's `questions` array must contain these gaps.

### Eval 5: Build + verify loop

```
task = "build a contact form that emails submissions and logs errors"
plan = planner.plan(task)
result = operator.buildPlan(plan)
if (!result.allApplied) → fix plan, retry
operator.execute(sourceId, testPayload)
operator.readState() → verify email sent, error logged
```

The full loop: plan → build → test → execute → verify. No human drew the graph. No human named the pieces. The planner did.

### Loop until all 5 evals pass

Write `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/phase13-results.md`:

```markdown
# Phase 13 — Agent Planner Report

## Eval results

| Eval | Task | Plan correct? | Built successfully? | Flow runs? | Planner questions needed? |
|---|---|---|---|---|---|
| 1 | Search feature | yes/no | yes/no | yes/no | yes/no |
| 2 | Parallel orders | yes/no | yes/no | yes/no | no |
| 3 | Escalation + gate | yes/no | yes/no | yes/no | no |
| 4 | Ambiguous notification | N/A | N/A | N/A | yes — what questions? |
| 5 | Contact form | yes/no | yes/no | yes/no | no |

## Plan quality

For each eval's plan:
- Did the planner pick the right types?
- Did it thread contracts correctly (input/output match on every wire)?
- Did it choose behaviors over handlers where possible?
- Did it include error paths where needed?
- Were assumptions stated explicitly?

## Comparison: Phase 12 vs Phase 13

| Metric | Phase 12 (operator only) | Phase 13 (planner + operator) |
|---|---|---|
| Agent has to decide what pieces to add? | yes — manually | no — planner decides |
| Agent has to reason about contracts? | yes — manually | no — planner threads them |
| Agent has to know which type to use? | yes — reads grammar | no — planner reads grammar |

## Gaps

| # | Gap | Root cause | Fix |
|---|---|---|---|
| 1 | ... | ... | ... |

## Verdict

- **PASS** — All 5 evals pass. Planner produces correct plans. Operator builds them. Flows run. Agent doesn't manually design graphs anymore.
- **RETRY** — Some evals fail. List what needs fixing. Loop back.
```

**Do NOT proceed to Phase 14 until this verdict is PASS.**

## What NOT to do

- Do NOT hardcode graph templates — the planner must reason from the grammar, not from templates
- Do NOT make the planner call LLM APIs — it's a deterministic function of (task, grammar)
- Do NOT skip the ambiguous task eval — the questions mechanism is critical for real usage
- Do NOT let the planner silently assume things — assumptions must be explicit in the plan
- Do NOT proceed to Phase 14 if the agent still has to manually decide pieces and wires