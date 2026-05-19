# Backlog

## Multi-Grammar Integration

**Status:** Not started
**Priority:** High
**Depends on:** pi-service (done), runtime bootMulti()

### What

Wire `pi-service` into an existing multi-grammar app alongside `app-flow` and `cli` via `bootMulti()`.

### Why

The pi-service grammar has been tested in isolation (mock + real SDK). The real use case is merging it into a multi-grammar app where:

- `app-flow` handles business logic (data stores, functions, outputs)
- `cli` handles terminal interaction (menus, prompts)
- `pi-chat` handles AI conversation (agent, streaming, session control)

### What needs to happen

1. **Parse grammar.yaml** — pi-service now owns its parser (`src/parser.ts`). Verify `parseGrammar()` still works for pi-service's `grammar.yaml` for multi-grammar boot (runtime uses `parseGrammar` from app-flow to discover grammar types across all grammars)

2. **app.yaml integration** — Add pi-chat grammar entry to messenger's `app.yaml`:
   ```yaml
   grammars:
     - id: app-flow
       file: grammar.yaml
     - id: cli
       file: ../cli/cli-grammar.yaml
     - id: pi-chat
       file: ../pi-service/grammar.yaml

   blueprints:
     - grammar: app-flow
       file: blueprint.yaml
     - grammar: cli
       file: cli.yaml
     - grammar: pi-chat
       file: ../pi-service/pi-chat.yaml

   cross-connections:
     - from: cli.action
       to: app-flow.input
     - from: cli.action
       to: pi-chat.chat-input
   ```

3. **Boot wiring** — Pass `PiServiceGrammar` as `grammarInstances` and parsed blueprint as `parsedBlueprints` to `bootMulti()`

4. **Cross-grammar event routing** — Subscribe to pi-chat grammar events from the CLI or app-flow context

5. **Type conflict check** — Verify no type name conflicts:
   - app-flow: `input`, `function`, `output`, `data`, `external`
   - cli: `menu`, `action`
   - pi-chat: `chat-input`, `agent`, `chat-store`, `session-control`
   - No conflicts ✓

6. **Test multi-grammar boot** — End-to-end test: CLI triggers AI conversation, agent responds, response stored in app-flow data store

7. **Test cross-grammar edges** — CLI action → pi-chat chat-input, pi-chat chat-store → app-flow data

### Open Questions

- Should pi-chat streaming events be visible to app-flow subscribers?
- Should the CLI grammar add a new menu item ("Chat with AI") that routes to pi-chat?
- How does the data layer work across grammars — can app-flow read pi-chat's stores?
