# Pi-Service — Backlog

## Runtime Boot Path

**Status:** Deferred
**Blocks:** Agent queryability (RECALL primitive) needs a runtime to record grammar events.

### The Problem

Pi-service doesn't boot through the runtime. Every consumer (tests, apps, agents) must manually wire:

```typescript
const grammar = new PiServiceGrammar();
(grammar as any).piService = mockService;                    // reach into internals
for (const p of pieces) grammar.pieces.set(p.id, p);         // manual pre-load
grammar.dataLayer.init(pieces.filter(...).map(p => ({         // type hack: chat-store → data
  ...p, type: 'data'
})));
const engine = new GraphEngine();
engine.registerGrammar(grammar);
engine.load({ grammar: 'pi-chat', nodes: [...], edges: [...] });
(grammar as any).getOutgoingFn = (id) => engine.getOutgoing(id);  // more internals
grammar.onEvent((e) => events.push(e));
await engine.inject('msg', { text: 'Hello' });
```

11 steps. Three `(as any)` casts into private fields. Compare app-flow:

```typescript
const app = await boot({ grammarYaml, blueprintYaml, handlers });
await app.inject('msg-input', { text: 'Hello' });
```

### What We Need

A boot function that returns an `AppInstance` (or `PiAppInstance` extending it), so pi-service can be booted the same way app-flow is:

```typescript
const app = await bootPiService({
  bootConfig: PiChatBootConfig,
  blueprint: PiChatBlueprintDefinition,  // or parsed YAML
  piServiceOverrides?: Partial<PiServiceInterface>  // for testing
});

await app.inject('msg', { text: 'Hello' });
const history = app.read('history');
const events = app.getEventLog();
```

### Why It Matters

1. **Agent queryability** — The RECALL primitive (event timeline) needs a runtime layer that subscribes to both engine events AND grammar events. Without a boot path, there's no runtime, and grammar events are invisible to the agent.

2. **Pi-service has 16 event types** — `text-delta`, `thinking-delta`, `tool-start`, `agent-end`, etc. These are the events an agent actually cares about. Engine events (`node-processed`, `flow-done`) only tell the agent "a node ran." Grammar events tell the agent *what happened*.

3. **Every future grammar has this problem** — Any grammar with its own processors and events (screen grammar, navigation grammar, etc.) will face the same manual wiring. The runtime should boot any grammar, not just app-flow.

### Design Questions (to answer when we pick this up)

- Does pi-service share `AppInstance` with app-flow, or does it need a `PiAppInstance` with extra surface (steer, abort, compact, model switching)?
- Can the runtime's `boot()` become grammar-agnostic — accept any `GrammarDefinition` + parsed blueprint format, not just app-flow's YAML?
- Where does `PiService` lifecycle (boot, dispose) live — in the boot config, or does the runtime manage it?
- How does multi-grammar boot work when one grammar is pi-service (needs async boot) and another is app-flow (sync boot)?

### Dependency

This unblocks full agent queryability for pi-service. Without it, an agent can DESCRIBE and PREDICT against pi-service (those work through the engine contract) but cannot RECALL (needs a runtime to record grammar events).
