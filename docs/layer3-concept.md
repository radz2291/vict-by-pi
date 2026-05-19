# Layer 3 — The App
## Your movie. Blueprint + Handlers. Nothing else.

---

## WHAT LAYER 3 IS

Layer 1 is the studio — the dumb graph engine. Runs any graph.
Layer 2 is the creative decisions — grammar.yaml defines the rules, processors execute them.
Layer 3 is **the movie.** A specific app.

You make a movie by:
1. Writing a script (blueprint.yaml — what pieces exist, how they connect)
2. Hiring actors (handlers — what each function actually does)
3. Saying "action" (runtime — wires everything together and runs it)

That's it. Three things. No framework code. No plumbing. No glue.

```
my-app/
  blueprint.yaml          ← the script — pieces, flows, effects
  handlers/
    send-message.ts       ← the actors — what functions do
    validate.ts
    save.ts
  runtime.ts              ← "action" — wires everything together
```

---

## THE THREE FILES

### 1. blueprint.yaml — The Script

Every app has one blueprint.yaml. It declares:

**Pieces** — the building blocks of your app. Inputs, functions, outputs, data stores, externals. Each one has an id, a type, a description, and type-specific properties.

**Flows** — the connections between pieces. Each flow is one complete feature — "send a message", "add a task", "log in". Flows don't own pieces. They wire pool pieces together.

**Effects** — the modifiers. Validation rules, auth checks, caching, loading states. Attached to specific pieces.

**Modules** — optional. Split your blueprint into multiple files. The parser merges them.

```yaml
app:
  name: My Messenger
  description: A chat app

grammar: ara-app

fusion:
  pool:
    Chat:
      - id: msg-send-tap
        type: input
        does: User taps send
        kind: tap

      - id: send-message
        type: function
        does: Send a message
        handler: send-msg
        contains: [validate-msg, add-timestamp, save-msg]

      - id: validate-msg
        type: function
        does: Check message is not empty
        handler: validate

      - id: add-timestamp
        type: function
        does: Add timestamp to message
        handler: timestamp

      - id: save-msg
        type: function
        does: Save message to store
        handler: save

      - id: chat-output
        type: output
        does: Display chat messages
        format: list
        source: conversation-data

      - id: conversation-data
        type: data
        does: Chat messages
        structure: messages with sender, text, timestamp

  flows:
    - name: Send Message
      does: Send a text message
      connections:
        - from: msg-send-tap
          to: send-message
          carries: message text
        - from: send-message
          to: chat-output
          carries: formatted message

effects:
  - on: send-message
    type: validation
    handler: not-empty
    rule: Message must not be empty
```

This is the complete app declaration. An AI agent reads this and knows exactly what the app does. A different AI agent reads this in a different session and picks up right where the last one left off. **The blueprint IS the context.**

### 2. Handlers — The Actors

Each handler is a small function file. It receives data, does work, returns data.

```typescript
// handlers/validate.ts
export async function handler(input: any) {
  if (!input.text || input.text.trim() === '') {
    throw new Error('Message cannot be empty');
  }
  return input;
}
```

```typescript
// handlers/timestamp.ts
export async function handler(input: any) {
  return { ...input, timestamp: Date.now() };
}
```

```typescript
// handlers/save.ts
export async function handler(input: any, ctx: { dataLayer: any }) {
  ctx.dataLayer.write('conversation-data', input);
  return input;
}
```

Handlers are pure. They receive data and context. They return data. They don't import the engine. They don't import the grammar. They don't know about the blueprint. They just do their job.

The runtime finds handlers by name. If a function piece has `handler: validate`, the runtime looks for `handlers/validate.ts` and calls its `handler` export.

### 3. @ara/app Runtime — "Action"

The runtime is a shared package (`@ara/app`). Every app depends on it. It reads the blueprint, loads the grammar, wires the handlers, and starts the engine. One runtime, all apps.

```typescript
// In your app's test.ts or index.ts
import { boot } from '@ara/app';

const app = await boot({
  blueprintPath: './blueprint.yaml',
  grammarPath: '../../grammar/grammar.yaml',
  handlersPath: './handlers',
});

await app.inject('msg-send-tap', { text: 'Hello' });
```

This is generic. The same `@ara/app` runtime runs any app. You swap the blueprint and the handlers, and you have a completely different app. The engine, the grammar, the parser — they don't change.

---

## WHAT LAYER 3 IS NOT

- **Not a framework.** There's no Layer 3 code that other code depends on.
- **Not a library.** You don't import Layer 3.
- **Not a runtime.** The runtime is a thin bootstrap script that wires Layer 1 and Layer 2 together.
- **Not a visual editor.** Yet. But the YAML format makes one possible — every piece, flow, and effect is data.

Layer 3 is your app. Your blueprint. Your handlers. That's it.

---

## THE HANDLER CONTRACT

Every handler follows the same shape:

```typescript
type Handler = (input: any, context: HandlerContext) => Promise<any>;

interface HandlerContext {
  dataLayer: DataLayer;   // read/write data stores
}
```

**Input** — the payload that arrived through the connection. Could be a number, a string, an object, anything.

**Context** — the only way to reach outside the handler. Right now it has `dataLayer`. More can be added later, but it grows slowly. The handler doesn't get the whole engine. It gets what it needs.

**Return** — the result. This becomes the payload for the next piece in the flow.

**Throw** — an error. This triggers error effects and stops the flow.

---

## HOW AN APP RUNS

```
1. Runtime reads grammar.yaml     → Parser produces GrammarData
2. Runtime reads blueprint.yaml   → Parser produces ParsedBlueprint
3. Runtime loads handlers         → One handler file per function piece
4. Grammar receives GrammarData   → Types, connections, effect phases
5. Engine loads ParsedBlueprint   → Nodes and edges into the graph
6. Grammar loads pieces/flows     → Data layer, effects, edge lookup
7. User fires an input            → engine.inject('tap-id', payload)
8. Engine runs the graph          → Grammar processes each node
9. Handlers execute               → Pure functions, receive data, return data
10. Results flow through edges    → Until the flow completes
```

Step 7 is the only app-specific action. Everything before it is generic. Everything after it is automatic.

---

## MODULAR APPS

Small apps have one blueprint.yaml. Big apps split into modules:

```yaml
# blueprint.yaml (root)
app:
  name: My Messenger
  description: Full chat app
grammar: ara-app
modules:
  - auth.yaml
  - chat.yaml
  - contacts.yaml
fusion:
  pool:
    Core:
      - id: session-data
        type: data
        does: User session
  flows: []
effects: []
```

```yaml
# chat.yaml (module)
fusion:
  pool:
    Chat:
      - id: msg-send-tap
        type: input
        does: Send button
        kind: tap
      - id: send-message
        type: function
        does: Send a message
        handler: send-msg
      - id: chat-output
        type: output
        does: Chat display
        format: list
  flows:
    - name: Send Message
      does: Send a text message
      connections:
        - from: msg-send-tap
          to: send-message
          carries: text
        - from: send-message
          to: chat-output
          carries: message
```

The parser merges modules into the root blueprint. Pieces from different modules can connect in the same flows. Module boundaries are organizational, not walls.

---

## THE GROWTH TRAJECTORY

Right now Layer 3 is:
- Each app is its own package
- blueprint.yaml + handler files + depends on @ara/app runtime
- No UI rendering
- No screen system
- No component system
- No visual editor

Later it becomes:
- Blueprint + handlers + screens (a screen grammar renders to DOM)
- Blueprint + handlers + screens + components (custom output renderers)
- Visual editor that writes the blueprint for you
- AI agent that writes the blueprint and handlers for you

Each step builds on the previous one. Nothing gets thrown away. The blueprint you write today works in the visual editor tomorrow. The handlers you write today work in the AI-generated app next month.

The YAML format is the foundation. Everything grows from there.
