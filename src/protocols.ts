// ============================================================
// PROTOCOLS — Interaction patterns for agents
// ============================================================
//
// Reference strings. An agent reads these to know the workflow.
// They're not executed.

export const protocols = {
  build: [
    '1. GET /grammar — learn types, contracts, behaviors, guide',
    '2. POST /edit — build the graph incrementally (add pieces + wires)',
    '3. POST /test/{id} — test each piece as you add it',
    '4. POST /execute — run the full flow when ready',
  ],
  debug: [
    '1. GET /trace/{broken-piece} — see what feeds into it and where it sends',
    '2. GET /state — check store contents and event log',
    '3. POST /test/{broken-piece} — test it in isolation with known input',
    '4. Fix handler or behavior. POST /test again. Verify.',
    '5. POST /execute — run the full flow to confirm fix',
  ],
  iterate: [
    '1. GET /graph — see the current live graph',
    '2. POST /edit — add/remove pieces and wires',
    '3. POST /test/{changed-piece} — verify the change',
    '4. POST /execute — run the full flow',
    '5. Repeat. No reload. State preserved.',
  ],
  onboard: [
    '1. GET /grammar — learn the types, contracts, behaviors, and guide',
    '2. Read PRINCIPLES.md — understand the rules',
    '3. Start building using the build protocol above',
  ],
} as const;
