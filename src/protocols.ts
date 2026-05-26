// ============================================================
// PROTOCOLS — Interaction patterns for agents
// ============================================================
//
// Reference strings. An agent reads these to know the workflow.
// They reference operator methods, not raw endpoints.

export const protocols = {
  build: [
    '1. operator.brief() — learn the app',
    '2. operator.addPiece() — add pieces one by one, or operator.edit() for a batch',
    '3. operator.addWire() — connect pieces',
    '4. operator.test(id, payload) — test each piece as you add it',
    '5. operator.execute(sourceId, payload) — run the full flow',
  ],
  debug: [
    '1. operator.trace(brokenId) — see what feeds in and where it goes',
    '2. operator.readState() — check stores and event log',
    '3. operator.test(brokenId, knownPayload) — reproduce in isolation',
    '4. Fix with operator.addPiece/operator.edit, then operator.test again',
    '5. operator.execute(sourceId, payload) — confirm the fix',
  ],
  iterate: [
    '1. operator.readGraph() — see the current live graph',
    '2. operator.addPiece/addWire/edit — make changes',
    '3. operator.test(changedId, payload) — verify the change',
    '4. operator.execute(sourceId, payload) — run the full flow',
    '5. State preserved between calls. No reload.',
  ],
  onboard: [
    '1. operator.brief() — learn everything in one call',
    '2. Read PRINCIPLES.md — understand the rules',
    '3. Start building — use the build protocol above',
  ],
  playbook: [
    '1. vict brief — learn the app',
    '2. vict playbooks — browse the catalog',
    "3. Pick closest pattern — vict playbook <name> for full reasoning",
    '4. Fill choices and ${variables} based on the task',
    "5. Apply variant if the task matches a variant's 'when'",
    '6. vict build-plan --plan <json> — build the graph in one batch',
    '7. vict test <id> --payload <json> — verify each piece',
    '8. vict execute <id> --payload <json> — run the full flow',
  ],
  heal: [
    '1. vict diagnose <broken-piece-id> — investigate and find root cause',
    '2. Review the diagnosis — is the fix safe? Does it make sense?',
    "3. vict heal --diagnosis '<json>' — apply the fix and verify",
    '4. If verified: done. If not: read diagnosis.fix.risk, decide manually.',
  ],
  'multi-language': [
    '1. operator.brief() — see all types from all languages merged',
    '2. Build graphs using types from any language — the runtime dispatches automatically',
    '3. Cross-language connections work the same as same-language connections',
    '4. operator.execute() runs through the full graph regardless of language boundaries',
    '5. vict diagnose and vict heal trace across language boundaries naturally',
  ],
} as const;
