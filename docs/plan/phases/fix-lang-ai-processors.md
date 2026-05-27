# Fix lang-ai Processors — Delivery Targets

## The Problem

Every pi-chat processor (chat-input, agent, chat-store, session-control) processes payloads but returns `targets: []` — meaning data never reaches downstream nodes. The delivery loop stops at any pi-chat piece with no error.

This affects both same-language flows (`chat-input → agent → chat-store`) and cross-language flows (`source → agent → sink`). The engine delivers TO pi-chat pieces correctly. Pi-chat pieces just don't deliver FROM themselves.

## How to verify

```bash
# Boot a multi-language app (or single pi-chat app)
npx tsx runtime/src/cli.ts ./test-app --port=4321

# Test a pi-chat piece
vict test <any-pi-chat-piece> --payload '{"message":"hello"}'
# Returns targets: [] ← THIS IS THE BUG

# Compare with ara-app piece
vict test <any-ara-app-piece> --payload '{"text":"hello"}'
# Returns targets: [{ edgeId: "...", payload: {...} }] ← THIS IS CORRECT
```

## Where to look

```
lang-ai/src/
  processors/
    chat-input.ts       ← processChatInput
    agent.ts            ← processAgent
    chat-store.ts       ← processChatStore
    session-control.ts  ← processSessionControl
  grammar.ts            ← processNode switch, processError
```

Compare with how lang-app processors build targets:

```
lang-app/src/processors/
  source.ts             ← simplest processor, shows the buildTargets pattern
  function.ts           ← most complex processor, same pattern
```

## What's likely wrong

Lang-app processors use a `buildTargets(pieceId, result, ctx)` helper that maps outgoing edges to delivery targets:

```ts
const outgoing = ctx.getOutgoing(pieceId);
return outgoing.map(edge => ({
  edgeId: edge.id,
  payload: result,
}));
```

Pi-chat processors probably return `{ result: payload, targets: [] }` without looking up outgoing edges. The fix is to make them build targets the same way lang-app processors do.

## The fix

For each pi-chat processor:

1. Read the outgoing edges using `ctx.getOutgoing(node.id)`
2. Map them to `Target[]` with the result payload
3. Return `{ result, targets }` in the `ProcessResult`

Look at `lang-app/src/processors/source.ts` for the simplest reference implementation. Every processor should follow the same pattern.

## What NOT to change

- Don't change the engine. The engine delivers correctly.
- Don't change the grammar.yaml. Types and connections are correct.
- Don't change the runtime. Multi-language dispatch works.
- Don't change other languages. Only lang-ai processors.

## Verification

After fixing, run through:

1. `cd lang-ai && npm test` — all existing tests still pass
2. Boot a multi-language app
3. Build a cross-language flow: `source → agent → sink`
4. `vict test <agent-piece>` — should now return `targets: [{ edgeId, payload }]`
5. `vict execute <source-piece>` — should reach the sink. All 3 nodes processed, flow-done at sink.
6. Build a same-language pi-chat flow: `chat-input → agent → chat-store`
7. Execute it — all nodes should process.

Run all tests in every package to make sure nothing broke:

```bash
cd engine && npm test
cd grammar && npm test
cd lang-app && npm test
cd lang-ai && npm test
cd lang-space && npm test
cd runtime && npm test
cd agent && npm test
```

All 909+ tests must pass.
