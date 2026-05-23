# Phase 15 — Agent Multi-Language + CLI Awareness

## Before you start

1. Phase 14 passed. The healer diagnoses and fixes broken single-language flows.
2. READ `phase14-results.md` to understand the healer's boundaries.
3. Read `agent/src/cli.ts` — understand the current CLI surface.

## Purpose

Real Vict apps use multiple languages. A chat app has lang-app pieces (forms, buttons), lang-ai pieces (agent responses, chat store), and lang-space pieces (panels, layout). Cross-connections wire them together.

The playbook, operator, healer, and CLI all currently assume one language. This phase adds multi-language awareness so the agent can plan, build, and debug flows that span languages.

## What to build

### Update existing files — no new files

```
agent/src/
  briefing.ts        ← updated — brief() already merges grammars, verify cross-connections included
  operator.ts        ← updated — addPiece must respect which language owns which type
  healer.ts          ← updated — diagnose() must trace across language boundaries
  cli.ts             ← updated — commands that need language context get --language flag
  protocols.ts       ← updated — add multi-language protocol
  types.ts           ← updated — PieceDef gains optional `language` field, playbook types gain `language`
```

### Key changes

**`PieceDef` gains optional `language` field:**

```ts
export interface PieceDef {
  id: string;
  type: string;
  does: string;
  language?: string;   // NEW — which language module this piece belongs to
  // ... rest unchanged
}
```

**Operator `addPiece` passes language to the engine** when present.

**CLI `add-piece` gains `--language` flag:**

```bash
vict add-piece chat-input source --does "Chat input" --language lang-app
vict add-piece generate-response function --does "AI response" --language lang-ai
```

When `--language` is omitted, the operator infers it from the type.

**Playbook entries gain optional `language` field on pieces** — so `vict build-plan` can include language assignment.

**Healer traces across language boundaries:**
- A lang-app function fails because a lang-ai function fed it bad data
- `vict diagnose <app-piece>` traces across the boundary and identifies the root cause in the AI piece

### New protocol

```ts
"multi-build": [
  "1. vict brief — learn ALL language grammars and cross-connections",
  "2. vict playbooks — find patterns across languages",
  "3. vict build-plan --plan '<json>' — include language on each piece",
  "4. vict test <id> --payload '<json>' — each tested through its own language processor",
  "5. vict execute <source-id> --payload '<json>' — run the full cross-language flow",
],
```

## Tests to write

- `buildPlan` with multi-language plan → all pieces and wires created successfully
- `vict add-piece` with `--language` → piece assigned to correct language
- `healer.diagnose(appPieceFedByAiPiece)` with bad data from AI → root cause identified in AI piece
- Cross-connection validation: plan with invalid cross-connection → buildPlan returns error

## What NOT to do

- Do NOT add a language-specific playbook — one playbook system handles all languages
- Do NOT let the healer skip cross-language traces — the root cause is often in a different language than the symptom
- Do NOT hardcode which types belong to which language — the grammar declares this
- Do NOT proceed to Phase 16 if cross-language debugging doesn't work
