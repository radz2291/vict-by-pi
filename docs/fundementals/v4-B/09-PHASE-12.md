# Phase 12 — Agent Operator

## Before you start

1. Phase 11 passed. An agent successfully built, debugged, iterated, and used hard patterns via raw HTTP calls. The results doc exists at `phase11-results.md`.
2. READ `09-PHASE-11.md` and `phase11-results.md` to understand exactly what the agent went through — every request, every guess, every friction point.

## Purpose

In Phase 11 the agent used `curl` for everything. It had to guess request formats, construct JSON by hand, and parse raw responses. That's the baseline — the worst possible agent experience.

This phase turns the agent's learned experience into code. You are writing `operator.ts` — the agent's hands. Every HTTP endpoint becomes a typed function. Every request format is encoded. Every response is parsed. The agent never guesses again.

## What to build

### Add `operator.ts` to `@vict/agent`

```
agent/src/
  briefing.ts        ← existing (Phase 9)
  trace.ts           ← existing (Phase 9)
  protocols.ts       ← existing (Phase 9)
  operator.ts        ← NEW — typed wrapper for every HTTP endpoint
  types.ts           ← updated with operator types
  index.ts           ← updated to export operator
```

### `operator.ts`

One class. One method per endpoint. Typed inputs. Structured outputs. Errors as values, never thrown.

```ts
export class Operator {
  constructor(private baseUrl: string) {}

  // Briefing — replaces 2-3 separate calls with one
  async brief(): Promise<Briefing>

  // Read operations
  async readState(): Promise<AppState>
  async readGraph(): Promise<string>  // YAML string
  async trace(id: string): Promise<TraceResult>
  async readEventLog(): Promise<LoggedEvent[]>

  // Edit operations
  async addPiece(piece: PieceDef): Promise<EditResult>
  async addWire(wire: WireDef): Promise<EditResult>
  async removePiece(id: string): Promise<EditResult>
  async removeWire(from: string, to: string): Promise<EditResult>
  async edit(batch: EditBatch): Promise<EditResult>  // raw /edit access for complex batches

  // Test + execution
  async test(id: string, payload: any): Promise<TestResult>
  async execute(nodeId: string, payload: any): Promise<ExecutionResult>
  async check(blueprintYaml: string): Promise<CheckResult>

  // Event log
  async clearEventLog(): Promise<void>
}
```

**Key design decisions:**
- `addPiece` and `addWire` are convenience methods that build the correct `/edit` request body internally. The agent never formats an edit batch.
- `edit()` is the raw escape hatch for complex multi-change batches.
- Errors come back as `EditResult.errors` — the agent inspects them, not catches them.
- All methods return structured objects. No raw JSON parsing needed.

### Update `protocols.ts`

Replace static strings with references to operator methods. The protocols now tell the agent WHICH operator method to call, not just which endpoint:

```ts
export const protocols = {
  build: [
    "1. operator.brief() — learn the app",
    "2. operator.addPiece() — add pieces one by one, or operator.edit() for a batch",
    "3. operator.test(id, payload) — test each piece as you add it",
    "4. operator.execute(sourceId, payload) — run the full flow",
  ],
  debug: [
    "1. operator.trace(brokenId) — see what feeds in and where it goes",
    "2. operator.readState() — check stores and event log",
    "3. operator.test(brokenId, knownPayload) — reproduce in isolation",
    "4. Fix with operator.addPiece/operator.edit, then operator.test again",
    "5. operator.execute(sourceId, payload) — confirm the fix",
  ],
  iterate: [
    "1. operator.readGraph() — see the current live graph",
    "2. operator.addPiece/addWire/edit — make changes",
    "3. operator.test(changedId, payload) — verify the change",
    "4. operator.execute(sourceId, payload) — run the full flow",
    "5. State preserved between calls. No reload.",
  ],
  onboard: [
    "1. operator.brief() — learn everything in one call",
    "2. Read PRINCIPLES.md — understand the rules",
    "3. Start building — use the 'build' protocol above",
  ],
};
```

### Types to add to `types.ts`

```ts
interface PieceDef {
  id: string;
  type: string;
  does: string;
  input?: string;
  output?: string;
  handler?: string;
  behavior?: { type: string; fields: Record<string, any> };
  properties?: Record<string, any>;
}

interface WireDef {
  from: string;
  to: string;
  carries: string;
  flow?: string;
  error?: boolean;
  condition?: string;
}

interface EditResult {
  applied: boolean;
  changes: { added: string[]; removed: string[] };
  errors: Array<{ message: string; wire?: string; piece?: string }>;
  state: { storesPreserved: boolean; gatesPreserved: boolean; joinsPreserved: boolean };
}

interface TestResult {
  pieceId: string;
  output: any;
  targets: Array<{ edgeId: string; condition: string | null; payload: any }>;
  contract: { declared: string; valid: boolean; errors?: string[] };
  sideEffects: boolean;
  duration: number;
}

interface ExecutionResult {
  success: boolean;
  events: Array<{ t: number; event: any }>;
  errors: Array<{ pieceId: string; error: string; payload: any }>;
  duration: number;
}

interface AppState {
  pieces: any[];
  stores: Record<string, any>;
  events: any[];
}
```

## Write tests FIRST

Unit tests for operator methods. Use a mock HTTP server or intercept fetch calls.

- `operator.brief()` — calls GET /grammar + GET /state, returns merged Briefing
- `operator.addPiece(piece)` — constructs correct POST /edit body, returns EditResult
- `operator.addWire(wire)` — constructs correct POST /edit body, returns EditResult
- `operator.addPiece` with contract mismatch — returns EditResult with errors, `applied: false`
- `operator.test(id, payload)` — calls POST /test/:id, returns TestResult
- `operator.execute(id, payload)` — calls POST /execute, returns ExecutionResult
- `operator.readGraph()` — calls GET /graph, returns YAML string
- `operator.trace(id)` — calls GET /trace/:id, returns TraceResult
- `operator.edit(batch)` — raw batch edit, multiple adds and removes in one call
- Error responses — all methods handle non-200 gracefully, return structured error

## Evaluation — repeat Phase 11 scenarios using operator

Boot the same test app from Phase 11. Re-run all four scenarios, but this time use `operator.*` instead of raw HTTP.

### What to measure

| Metric | Phase 11 baseline (raw HTTP) | Phase 12 target (operator) |
|---|---|---|
| Requests to build a 4-piece graph | N | ≤ N (should be same or fewer) |
| Guesses about request format | however many in Phase 11 | 0 |
| Times agent had to read source code | however many in Phase 11 | 0 |
| Contract mismatch clarity | whatever Phase 11 showed | operator returns structured EditResult.errors |

### Specific eval tasks

1. **Build the same search graph from Phase 11 Scenario A** — use `operator.addPiece` and `operator.addWire`. It must work first try. Zero guesses.

2. **Trigger a contract mismatch on purpose** — add a wire with wrong `carries`. The `EditResult.errors` must tell you exactly what's wrong. You must NOT need to read source code to understand the error.

3. **Debug the same broken flow from Phase 11 Scenario B** — use `operator.trace`, `operator.readState`, `operator.test`. The workflow must be smoother than raw curl.

4. **Iterate on a live graph — add a store** — use `operator.addPiece` + `operator.addWire`. After execute, `operator.readState()` must show the store with data.

5. **Build a fan+join pipeline** — same as Phase 11 Scenario D. Use operator methods. Verify parallel results.

### Loop until this passes

After eval, write `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/phase12-results.md`:

```markdown
# Phase 12 — Agent Operator Report

## Baseline (from Phase 11)
[Copied from phase11-results.md — the raw numbers]

## Operator results

### Scenario A: Build from scratch
- Did it work first try? yes/no
- How many operator calls? N
- Any guesses needed? yes/no — what?
- Any source code reads? yes/no — why?

### Scenario B: Debug
[same format]

### Scenario C: Iterate
[same format]

### Scenario D: Hard patterns
[same format]

## Comparison

| Metric | Phase 11 (raw HTTP) | Phase 12 (operator) | Improved? |
|---|---|---|---|
| Total guesses | N | N | yes/no |
| Source code reads | N | N | yes/no |
| Contract error clarity | ... | ... | yes/no |
| Build requests | N | N | yes/no |

## Verdict

- **PASS** — All 5 eval tasks completed. Zero guesses. Zero source code reads. Operator is strictly better than raw HTTP.
- **RETRY** — Some eval tasks failed or required guesses. List what needs fixing. Loop back.
```

**Do NOT proceed to Phase 13 until this verdict is PASS.** If the operator doesn't eliminate the friction from Phase 11, it's not done. Fix it. Re-eval. Loop.

## What NOT to do

- Do NOT wrap operator methods in try/catch that throws — errors are values, the agent inspects them
- Do NOT add "helpful" abstractions beyond one-method-per-endpoint — the operator is a typed HTTP client, not a workflow engine
- Do NOT skip the evaluation — the eval is the whole point of this phase
- Do NOT proceed to Phase 13 if the eval shows no improvement over Phase 11