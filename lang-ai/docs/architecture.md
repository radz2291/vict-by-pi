# Architecture

## What is pi-service?

A Vict grammar that wraps the [Pi SDK](https://www.npmjs.com/package/@earendil-works/pi-coding-agent) (`@earendil-works/pi-coding-agent`) as a graph-executable service. It exposes every Pi SDK capability through two interfaces:

1. **Graph interface** — 4 piece types, 6 connection rules, 16 streaming events
2. **Code interface** — 35+ grammar methods for imperative control

## Two Interfaces, One Implementation

| Want to... | From YAML (graph) | From code (imperative) |
|---|---|---|
| Send a message | `app.inject('user-msg', { text: '...' })` | `grammar.prompt('...')` (internal) |
| Compact | Wire `session-control` with `command: compact` | `grammar.compact()` |
| Switch model | Wire `session-control` with `command: setModel` | `grammar.setModel(model)` |
| Abort | Wire `session-control` with `command: abort` | `grammar.abort()` |
| Fork conversation | Wire `session-control` with `command: fork` | `grammar.fork(entryId)` |

Both call the same Pi SDK methods internally. Graph type = YAML-first. Grammar method = code-first.

## Package Structure

```
pi-service/
  grammar.yaml              ← Type definitions, connection rules, effects
  pi-chat.yaml              ← Example blueprint (chat + auto-compact)
  src/
    types.ts                ← Events (16), boot config, piece types, processor context
    service.ts              ← PiService — wraps Pi SDK session (35+ methods)
    grammar.ts              ← PiServiceGrammar — GrammarDefinition + BootableGrammar
    validators.ts           ← Edge + graph validation
    processors/
      chat-input.ts         ← Entry point: validates, enriches payload
      agent.ts              ← Calls Pi SDK prompt(), streaming via grammar events
      chat-store.ts         ← Writes to data layer, supports write intents
      session-control.ts    ← Dispatches 12 commands, always passes payload through
    index.ts                ← Public exports
  tests/
    pi-service.test.ts      ← 28 tests covering all processors + full flow
  demos/
    01-mock.ts              ← Mock demo (no API keys needed)
    02-real-sdk.ts          ← Real Pi SDK, single prompt
    03-multi-turn.ts        ← Multi-turn conversation with history
    04-session-persistence.ts ← Save, close, reopen old conversation
  docs/
    architecture.md         ← This file
    backlog.md              ← Multi-grammar integration backlog
```

## Data Flow

```
chat-input  ──→  agent  ──→  chat-store  ──→  session-control  ──→  agent
  (entry)       (LLM)      (persist)        (compact/control)     (resume)
```

### Graph Edges (logical flow)

Edges carry the **final** result. The engine walks the graph step by step.

### Grammar Events (real-time streaming)

During agent processing, 16 event types fire in real-time — no edges involved. The UI layer subscribes:

```
text-delta, thinking-delta, message-start, message-end,
tool-start, tool-update, tool-end,
agent-start, agent-end, turn-start, turn-end,
queue-update, compaction-start, compaction-end,
retry-start, retry-end
```

## Session Lifecycle

```
Boot config (AuthStorage, ModelRegistry, SessionManager, SettingsManager, ResourceLoader)
    │
    ▼
PiServiceGrammar.constructor(config)
    │
    ▼
PiService.boot()
    │  ← Creates Pi SDK session via createAgentSession()
    │  ← Subscribes to SDK events
    │  ← Bridges SDK events → grammar events
    ▼
app.inject('user-msg', { text: '...' })
    │
    ▼
chat-input → agent → chat-store → session-control
    │
    ▼
grammar.dispose()  ← Tears down session, unsubscribes
```

## Dependencies

| Package | Role |
|---|---|
| `@vict/engine` | Graph engine — nodes, edges, delivery loop, GrammarDefinition contract |
| `@vict/app-flow` | DataLayer reuse (reactive stores for chat-store) |
| `@earendil-works/pi-coding-agent` | Pi SDK — session, auth, models, tools, streaming |

## Type Names (no conflicts)

| Grammar | Types |
|---|---|
| app-flow | `input`, `function`, `output`, `data`, `external` |
| cli | `menu`, `action` |
| **pi-chat** | `chat-input`, `agent`, `chat-store`, `session-control` |

No overlaps. Safe for multi-grammar merging via `bootMulti()`.
