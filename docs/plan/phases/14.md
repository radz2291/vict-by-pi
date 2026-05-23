# Phase 14 — Agent Healer + CLI Commands

## Before you start

1. Phase 13 passed. The playbook designs correct graphs. The CLI builds them.
2. READ `phase13-results.md` — understand what works and where the edges are.
3. Read `agent/src/cli.ts` — understand the current CLI surface.

## Purpose

Graphs break. Handlers throw. Contracts get violated. Error wires are missing. Stores fill up. The agent needs to diagnose these problems and fix them — without a human pointing at the broken piece.

The healer is the agent's immune system. It reads the symptoms (error responses, trace data, event logs), identifies the disease (root cause), and proposes a cure (fix). The CLI delivers the cure. The healer verifies recovery.

## What to build

### Add `healer.ts` to `@vict/agent`

```
agent/src/
  briefing.ts        ← existing
  trace.ts           ← existing
  protocols.ts       ← existing
  operator.ts        ← existing
  cli.ts             ← existing — add diagnose + heal commands
  healer.ts          ← NEW — diagnose + fix broken flows
  types.ts           ← updated with diagnosis types
  index.ts           ← updated to export healer
```

### `healer.ts`

```ts
export class Healer {
  constructor(private operator: Operator) {}

  async diagnose(pieceId: string): Promise<Diagnosis>
  async heal(diagnosis: Diagnosis): Promise<HealResult>
}
```

### Diagnosis structure

```ts
interface Diagnosis {
  pieceId: string;
  symptoms: Symptom[];
  rootCause: string;
  fix: ProposedFix;
  confidence: 'high' | 'medium' | 'low';
}

interface Symptom {
  type: 'handler-error' | 'contract-mismatch' | 'missing-error-wire' | 'store-full' | 'dead-letter' | 'gate-stuck' | 'join-timeout';
  pieceId: string;
  detail: string;
  evidence: any;
}

interface ProposedFix {
  description: string;
  actions: FixAction[];
  risk: 'safe' | 'moderate' | 'destructive';
}

interface FixAction {
  type: 'replace-handler' | 'add-behavior' | 'add-wire' | 'remove-wire' | 'replace-piece' | 'clear-store' | 'resume-gate';
  pieceId: string;
  detail: any;
}

interface HealResult {
  applied: boolean;
  verified: boolean;
  diagnosis: Diagnosis;
  actions: Array<{ action: FixAction; success: boolean; error?: string }>;
  postFixTest?: any;
}
```

### How the healer diagnoses

1. **Test the piece in isolation** — `operator.test(pieceId, minimalPayload)`. If this fails, the problem is IN the piece.
2. **Trace the piece** — `operator.trace(pieceId)`. See what feeds it and where it sends.
3. **Read state** — `operator.readState()`. Is a store full? Is a gate stuck?
4. **Read event log** — `operator.readEventLog()`. What happened before the failure?

From this evidence, the healer identifies: handler-error, contract-mismatch, missing-error-wire, store-full, gate-stuck, join-timeout.

### How the healer fixes

1. Apply the fix actions via operator methods
2. Re-test the piece
3. If test passes, re-execute the flow
4. If all events processed without error → verified

If the fix doesn't work, returns `verified: false` with the post-fix test result.

### CLI commands

Add to `agent/src/cli.ts`:

```
vict diagnose <id>          → healer.diagnose(id)
vict heal --diagnosis <json> → healer.heal(diagnosis)
```

**`vict diagnose`** — diagnose a broken piece:
```ts
async function cmdDiagnose(args: string[]): Promise<void> {
  const parsed = parseArgs(args);
  const [id] = parsed._positional;
  if (!id) {
    console.error(JSON.stringify({ error: 'Usage: vict diagnose <piece-id>' }));
    process.exit(1);
  }
  const healer = new Healer(op);
  print(await healer.diagnose(id));
}
```

**`vict heal`** — apply a diagnosis and fix:
```ts
async function cmdHeal(args: string[]): Promise<void> {
  const parsed = parseArgs(args);
  let diagnosisJson = parsed.diagnosis as string;

  if (!diagnosisJson) {
    diagnosisJson = await readStdin();
  }

  if (!diagnosisJson) {
    console.error(JSON.stringify({ error: 'Usage: vict heal --diagnosis <json>' }));
    process.exit(1);
  }

  let diagnosis: any;
  try {
    diagnosis = JSON.parse(diagnosisJson);
  } catch {
    console.error(JSON.stringify({ error: 'Invalid JSON in --diagnosis' }));
    process.exit(1);
  }

  const healer = new Healer(op);
  print(await healer.heal(diagnosis));
}
```

Update the help text.

### Update `protocols.ts`

```ts
export const protocols = {
  // ... existing protocols ...

  heal: [
    "1. vict diagnose <broken-piece-id> — investigate and find root cause",
    "2. Review the diagnosis — is the fix safe? Does it make sense?",
    "3. vict heal --diagnosis '<json>' — apply the fix and verify",
    "4. If verified: done. If not: read diagnosis.fix.risk, decide manually.",
  ],
};
```

## Tests to write

### Healer logic

- `healer.diagnose(pieceWithBadHandler)` → returns `{ rootCause: 'handler-error', fix: { type: 'replace-handler' or 'add-behavior' } }`
- `healer.diagnose(pieceWithMissingErrorWire)` → returns `{ rootCause: 'missing-error-wire', fix: { type: 'add-wire', error: true } }`
- `healer.diagnose(stuckGate)` → returns `{ rootCause: 'gate-stuck', fix: { type: 'resume-gate' } }`
- `healer.heal(diagnosis)` → applies fix, re-tests, returns HealResult with `verified: true`
- `healer.heal(diagnosis)` where fix fails → returns HealResult with `verified: false`
- `healer.diagnose(healthyPiece)` → returns diagnosis with no symptoms and confidence 'low'

### CLI commands

```ts
it('vict diagnose returns structured diagnosis', () => {
  const output = JSON.parse(cli('diagnose broken-piece'));
  expect(output.pieceId).toBe('broken-piece');
  expect(output.symptoms).toBeDefined();
  expect(output.rootCause).toBeDefined();
  expect(output.fix).toBeDefined();
});

it('vict heal applies fix and verifies', () => {
  const diagnosis = JSON.parse(cli('diagnose broken-piece'));
  const result = JSON.parse(cli(`heal --diagnosis '${JSON.stringify(diagnosis)}'`));
  expect(result.applied).toBe(true);
  expect(result.verified).toBeDefined();
});
```

## What NOT to do

- Do NOT have the healer retry fixes automatically — it applies once and reports
- Do NOT have the healer modify handler source code — it can only replace handlers, add behaviors, add/remove wires
- Do NOT skip the multi-break eval in the evaluation prompt
- Do NOT proceed to Phase 15 if the healer gets the root cause wrong more than once
