# @vict/pi-service

Pi SDK as a Vict grammar. Build AI-powered apps with graph-execution architecture.

## What It Does

Wraps the [Pi SDK](https://www.npmjs.com/package/@earendil-works/pi-coding-agent) into 4 Vict piece types so you can wire AI conversations into your app's YAML blueprint.

```
chat-input  →  agent  →  chat-store  →  session-control
  (entry)      (LLM)     (persist)       (compact/abort/fork/...)
```

Every Pi SDK capability is accessible — streaming, session persistence, model switching, compaction, conversation trees, abort, steer, tools, extensions, skills, and more.

## Quick Start

```bash
cd pi-service
npm install
```

### Mock Demo (no API keys)

```bash
npx tsx demos/01-mock.ts
```

### Real Pi SDK

```bash
npx tsx demos/02-real-sdk.ts
npx tsx demos/03-multi-turn.ts
npx tsx demos/04-session-persistence.ts
```

### Run Tests

```bash
npx vitest run
```

## Piece Types

| Type | Purpose | Connects To |
|---|---|---|
| `chat-input` | User message entry point. Validates text, enriches with images/options. | `agent` |
| `agent` | Wraps Pi SDK session. Calls `prompt()`, streams events. | `chat-store` |
| `chat-store` | Persists conversation history in data layer. | `session-control`, `agent` |
| `session-control` | Imperative operations: compact, setModel, abort, fork, etc. | `agent`, `session-control` |

## Blueprint Example

```yaml
# pi-chat.yaml
fusion:
  pool:
    - id: user-msg
      type: chat-input
      does: "User message"
      kind: text

    - id: assistant
      type: agent
      does: "AI assistant"
      properties:
        model: anthropic/claude-sonnet-4
        thinkingLevel: medium
        tools: coding

    - id: history
      type: chat-store
      does: "Conversation history"

    - id: auto-compact
      type: session-control
      does: "Auto-compact long conversations"
      properties:
        command: compact
        threshold: 80

  flows:
    - name: Chat
      does: "Send and receive messages"
      connections:
        - from: user-msg
          to: assistant
          carries: user-message
        - from: assistant
          to: history
          carries: response
        - from: history
          to: auto-compact
          carries: check-length
```

## Usage

### From Code

```typescript
import { PiServiceGrammar } from '@vict/pi-service';
import { GraphEngine } from '@vict/engine';

const grammar = new PiServiceGrammar({
  cwd: process.cwd(),
  agentDir: `${process.env.HOME}/.pi/agent`,
});

// ... load blueprint into engine, boot grammar ...

// Send a message through the graph
await engine.inject('user-msg', { text: 'Hello!' });

// Read stored history
const messages = grammar.dataLayer.read('history');

// Imperative control
await grammar.compact();
await grammar.setModel(newModel);
grammar.setThinkingLevel('high');
await grammar.abort();
```

### Grammar Events (Streaming)

```typescript
grammar.onEvent((event) => {
  switch (event.type) {
    case 'text-delta':
      websocket.send(event.payload.delta);  // → browser renders token by token
      break;
    case 'tool-start':
      showSpinner(event.payload.toolName);
      break;
    case 'agent-end':
      finalizeResponse();
      break;
  }
});
```

16 event types: `text-delta`, `thinking-delta`, `message-start/end`, `tool-start/update/end`, `agent-start/end`, `turn-start/end`, `queue-update`, `compaction-start/end`, `retry-start/end`.

### Session Persistence

```typescript
import { SessionManager } from '@earendil-works/pi-coding-agent';

// New persistent session
const grammar = new PiServiceGrammar({
  sessionManager: SessionManager.create('/path/to/sessions'),
});

// Reopen old conversation
const grammar = new PiServiceGrammar({
  sessionManager: SessionManager.open('/path/to/old-session.jsonl'),
});

// Resume most recent
const grammar = new PiServiceGrammar({
  sessionManager: SessionManager.continueRecent('/path/to/sessions'),
});
```

### Session-Control Commands

12 commands available via `session-control` piece type:

| Command | Property | What it does |
|---|---|---|
| `compact` | `threshold`, `instructions` | Compress conversation if above threshold |
| `setModel` | `model` (provider/id format) | Switch model mid-conversation |
| `setThinkingLevel` | `thinkingLevel` | Change reasoning depth |
| `abort` | — | Cancel current processing |
| `steer` | — | Inject mid-stream instruction |
| `followUp` | — | Queue message after agent finishes |
| `fork` | `entryId` | Branch conversation from entry |
| `branch` | `entryId` | Move leaf to earlier entry |
| `newSession` | — | Replace with fresh session |
| `switchSession` | — | Switch to different saved session |
| `navigateTree` | `entryId` | Navigate conversation tree |
| `dispose` | — | Tear down session |

All commands are also available as grammar methods: `grammar.compact()`, `grammar.setModel(model)`, `grammar.abort()`, etc.

## SDK Coverage

Every Pi SDK feature is mapped:

- ✅ `createAgentSession()` → boot config
- ✅ `session.prompt()` → `agent` processor
- ✅ `session.steer/followUp/abort` → grammar methods + session-control
- ✅ `session.setModel/cycleModel/setThinkingLevel` → grammar methods + session-control
- ✅ `session.compact/abortCompaction` → grammar methods + session-control
- ✅ `session.navigateTree` + tree API → grammar methods
- ✅ `AuthStorage/ModelRegistry` → boot config
- ✅ `SessionManager` (persistence, list, open, continue) → boot config + grammar methods
- ✅ `SettingsManager` → boot config + grammar methods
- ✅ Tools (built-in + custom + `defineTool()`) → boot config
- ✅ Extensions / Skills / Context Files / Prompt Templates → boot config via ResourceLoader
- ✅ 16 streaming events → grammar events
- ✅ Session replacement (newSession, fork, switchSession, importFromJsonl) → grammar methods + session-control
- ✅ Images in prompt → chat-input payload
- ✅ Run modes (Interactive, Print, RPC) → outside the graph (UI layer)

## Architecture

See [docs/architecture.md](docs/architecture.md) for full details.

## Backlog

See [docs/backlog.md](docs/backlog.md) for multi-grammar integration tasks.

## License

Private — part of the Vict framework project.
