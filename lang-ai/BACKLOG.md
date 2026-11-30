# Pi-Service — Backlog

## ~~Runtime Boot Path~~ ✅ RESOLVED

**Date resolved:** 2026-05-19

### What was done

- pi-service now boots through the runtime in 2 lines via `createPiServiceEntry()` + `boot()` — same pattern as app-flow
- Own parser (`src/parser.ts`) — no app-flow dependency
- Own store (`src/chat-store.ts`) — no app-flow dependency
- Gateway integration test proves the full chain: parse → boot → serve → HTTP endpoints
- No more `as any` casts. No more manual wiring. No more reaching into internals.

### Before (11 steps, 3 `as any` casts)

```typescript
const grammar = new PiServiceGrammar();
(grammar as any).piService = mockService;
for (const p of pieces) grammar.pieces.set(p.id, p);
grammar.dataLayer.init(pieces.filter(...).map(p => ({ ...p, type: 'data' })));
const engine = new GraphEngine();
engine.registerGrammar(grammar);
engine.load({ grammar: 'pi-chat', nodes: [...], edges: [...] });
(grammar as any).getOutgoingFn = (id) => engine.getOutgoing(id);
grammar.onEvent((e) => events.push(e));
await engine.inject('msg', { text: 'Hello' });
```

### After (2 lines)

```typescript
const entry = createPiServiceEntry({ blueprintYaml, piServiceOverrides: mockService });
const app = await boot({ grammar: entry.grammar, parsedBlueprint: entry.parsedBlueprint });
await app.inject('user-msg', { text: 'Hello' });
```

### Remaining open questions (for future work)

- Does pi-service need a `PiAppInstance` extending `AppInstance` with extra surface (steer, abort, compact, model switching)?
- How does multi-grammar boot work when one grammar is pi-service (needs async boot) and another is app-flow (sync boot)?
