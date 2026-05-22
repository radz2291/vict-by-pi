# Phase 15 — Agent Multi-Language

## Before you start

1. Phase 14 passed. The healer diagnoses and fixes broken single-language flows.
2. READ `phase14-results.md` to understand the healer's boundaries.

## Purpose

Real Vict apps use multiple languages. A chat app has lang-app pieces (forms, buttons), lang-ai pieces (agent responses, chat store), and lang-space pieces (panels, layout). Cross-connections wire them together.

The planner, operator, and healer all currently assume one language. This phase adds multi-language awareness so the agent can plan, build, and debug flows that span languages.

## What to build

### Update existing files — no new files

```
agent/src/
  briefing.ts        ← updated — brief() already merges grammars, verify cross-connections included
  operator.ts         ← updated — addPiece must respect which language owns which type
  planner.ts          ← updated — plan() must decide which language each piece belongs to
  healer.ts           ← updated — diagnose() must trace across language boundaries
  protocols.ts        ← updated — add multi-language protocol
  types.ts            ← updated — PlannedPiece gains `language` field
```

### Changes to `planner.ts`

The planner must reason about which language owns which type:

```ts
interface PlannedPiece {
  id: string;
  type: string;
  language: string;    // NEW — which language module this piece belongs to
  does: string;
  input?: string;
  output?: string;
  // ... rest unchanged
}
```

When the planner plans a task that needs multiple languages:
1. It reads the grammar from ALL language modules via `operator.brief()`
2. It assigns each piece to the right language based on the type's origin
3. It creates cross-connection wires where pieces in different languages connect
4. It respects cross-connection rules from the grammar

Example: "build a chat app with AI responses"

```
lang-app pieces:    source[chat-input], function[send-message], sink[display-response]
lang-ai pieces:     function[generate-response], function[chat-store-write]
lang-space pieces:  (layout declared separately)

cross-connections:
  app.sink[display-response] → ai.source  (wrong direction, would need a source in ai)
  Actually: app.function[send-message] → ai.function[generate-response]
```

The planner must figure out the cross-language wiring from the grammar's connection rules and cross-connection declarations.

### Changes to `operator.ts`

`addPiece` must know which language a piece belongs to — needed for correct processing:

```ts
async addPiece(piece: PieceDef & { language: string }): Promise<EditResult>
```

For multi-language edits, the operator sends one `/edit` batch that includes pieces from multiple languages. The engine processes each piece through its own language module.

### Changes to `healer.ts`

When diagnosing, the healer must trace across language boundaries:

- A lang-app function fails because a lang-ai function fed it bad data
- The healer traces: `operator.trace(brokenAppPiece)` → sees it receives from an AI piece → diagnoses the AI piece instead
- The root cause is in a different language than the symptom

### New protocol

```ts
export const protocols = {
  // ... existing ...

  "multi-build": [
    "1. operator.brief() — learn ALL language grammars and cross-connections",
    "2. planner.plan(task) — plan pieces across all needed languages",
    "3. For each piece, note which language it belongs to",
    "4. operator.buildPlan(plan) — build all pieces and wires in one batch",
    "5. operator.test each piece — each is tested through its own language processor",
    "6. operator.execute(sourceId, payload) — run the full cross-language flow",
  ],
};
```

## Write tests FIRST

- `planner.plan("chat app with AI responses")` with lang-app + lang-ai grammars → returns plan with pieces in both languages and cross-connections
- `planner.plan("dashboard with panel layout")` with lang-app + lang-space grammars → returns plan with app pieces + layout pieces
- `operator.buildPlan(multiLanguagePlan)` → all pieces and wires created successfully
- `healer.diagnose(appPieceFedByAiPiece)` with bad data from AI → root cause identified in AI piece, not app piece
- Cross-connection validation: plan with invalid cross-connection → buildPlan returns error

## Evaluation — build and debug across languages

### Eval 1: Chat app with AI

Task: "Build a chat app where users type messages and an AI agent responds."

The planner must:
- Put `chat-input` (source) and `display-response` (sink) in lang-app
- Put `generate-response` (function) in lang-ai
- Wire them with cross-connections

The operator must build the full graph. The flow must run end-to-end: user types → AI responds → response displayed.

### Eval 2: Dashboard with layout

Task: "Build a dashboard with a search panel and a results panel."

The planner must:
- Put search and results pieces in lang-app
- Put panel layout pieces in lang-space
- Wire cross-connections so app pieces render in the right panels

### Eval 3: Tri-language app

Task: "Build an AI chat app with a sidebar layout."

All three languages. The planner must decompose correctly across all three.

### Eval 4: Debug a cross-language failure

1. Build the chat app from Eval 1
2. Break the AI function (make it throw)
3. Execute → observe failure in the app piece (display shows nothing)
4. `healer.diagnose(displayResponseId)` → must trace across the language boundary and find the root cause in the AI piece
5. Heal → fix the AI piece → verify the full flow works again

### Eval 5: Add a piece to an existing multi-language app

1. Start with the chat app from Eval 1
2. Task: "add a logging function that records all AI responses to a store"
3. `planner.plan(task)` must propose a new lang-app function (store write) wired to the AI output
4. `operator.buildPlan(plan)` must add it without breaking existing pieces
5. Re-execute → verify the store has data

### Loop until all 5 evals pass

Write `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/phase15-results.md`:

```markdown
# Phase 15 — Agent Multi-Language Report

## Eval results

| Eval | Task | Languages | Plan correct? | Built? | Flow runs? | Debug across boundary? |
|---|---|---|---|---|---|---|
| 1 | Chat + AI | app + ai | yes/no | yes/no | yes/no | N/A |
| 2 | Dashboard + layout | app + space | yes/no | yes/no | yes/no | N/A |
| 3 | Chat + AI + layout | all three | yes/no | yes/no | yes/no | N/A |
| 4 | Cross-language debug | app + ai | N/A | N/A | yes/no | yes/no |
| 5 | Add to existing | app + ai | yes/no | yes/no | yes/no | N/A |

## Cross-language specifics

- Did the planner correctly assign pieces to languages?
- Did cross-connections wire correctly?
- Did the healer trace across language boundaries?

## Gaps

| # | Gap | Root cause | Fix |
|---|---|---|---|
| 1 | ... | ... | ... |

## Verdict

- **PASS** — All 5 evals pass. Agent plans, builds, and debugs across language boundaries.
- **RETRY** — Some evals fail. List what needs fixing. Loop back.
```

**Do NOT proceed to Phase 16 until this verdict is PASS.** If the agent can't handle multi-language correctly, a master agent is impossible.

## What NOT to do

- Do NOT add a language-specific planner — one planner handles all languages via the grammar
- Do NOT let the healer skip cross-language traces — the root cause is often in a different language than the symptom
- Do NOT hardcode which types belong to which language — the grammar declares this, the planner reads it
- Do NOT proceed to Phase 16 if cross-language debugging doesn't work