# Phase 12 Fix — Behavior Resolution Bug

## The bug

When a function piece uses a behavior (like `call`, `write`, `map`, etc.) instead of a handler, the function processor passes the behavior type as a raw string to `executeBehavior()`, which expects a `{ type, fields }` config object. The result is:

```
"Unknown behavior type: \"undefined\". Must be one of: map, call, write, route, pick, default, template"
```

This makes all 7 behaviors non-functional. Any piece with `behavior: call`, `behavior: write`, etc. will fail at runtime.

## Root cause

In `lang-app/src/processors/function.ts`:

```ts
const behavior = piece.properties?.behavior;  // "call" — a string
if (behavior) {
  result = await executeBehavior(behavior, payload, behaviorCtx);  // passes string, not config
}
```

`executeBehavior` in `lang-app/src/behaviors.ts` expects:

```ts
export interface BehaviorConfig {
  type: string;
  fields: Record<string, any>;
}
```

When `behavior` is the string `"call"`, `config.type` is `undefined` (strings don't have a `.type` property), so `BEHAVIOR_HANDLERS[config.type]` is `BEHAVIOR_HANDLERS[undefined]` which is `undefined`.

The behavior fields (`url`, `method`, `store`, `intent`, etc.) are stored flat in `piece.properties` alongside `behavior`:

```ts
// What addPiece stores (via operator or /edit):
properties: {
  does: "Log error",
  behavior: "call",    // the type, as a string
  url: "https://...",  // behavior fields, flattened
  method: "POST"
}
```

But `executeBehavior` needs them as:

```ts
{
  type: "call",
  fields: {
    url: "https://...",
    method: "POST"
  }
}
```

The function processor never reconstructs this config.

## The fix

In `lang-app/src/processors/function.ts`, change the behavior resolution to construct a proper `BehaviorConfig` from the flat properties:

**Before:**
```ts
const behavior = piece.properties?.behavior;
if (behavior) {
  const behaviorCtx: BehaviorContext = {
    stateManager: ctx.stateManager,
    config: piece.properties?.config ?? {},
  };
  result = await executeBehavior(behavior, payload, behaviorCtx);
}
```

**After:**
```ts
const behaviorType = piece.properties?.behavior;
if (behaviorType) {
  // Reconstruct BehaviorConfig from flat properties
  // Remove known non-behavior properties, pass the rest as fields
  const { behavior, handler, does, input, output, contains, params, logic, config: _, ...behaviorFields } = piece.properties;
  const behaviorConfig: BehaviorConfig = {
    type: behaviorType,
    fields: behaviorFields,
  };
  const behaviorCtx: BehaviorContext = {
    stateManager: ctx.stateManager,
    config: piece.properties?.config ?? {},
  };
  result = await executeBehavior(behaviorConfig, payload, behaviorCtx);
}
```

You'll need to import `BehaviorConfig` from `behaviors.ts` if it's not already imported.

## What to check before fixing

1. Read `lang-app/src/processors/function.ts` — find the behavior resolution code (around line where `piece.properties?.behavior` is read)
2. Read `lang-app/src/behaviors.ts` — confirm the `BehaviorConfig` interface and how each behavior reads `config.fields`
3. Read `agent/src/operator.ts` — find `toEngineBatch` and confirm how `behavior` and `fields` are stored when `addPiece` is called with `behavior: { type, fields }`
4. Check a few behavior implementations (e.g., `executeCall`, `executeWrite`) to confirm they all read from `config.fields`

## Tests to write

Add these to `lang-app/tests/` (new file or existing processor tests):

### 1. Behavior-backed function piece executes correctly

```ts
it('executes a function piece with call behavior', async () => {
  // Create a piece with behavior: { type: "call", fields: { url: "...", method: "POST" } }
  // Execute or test the piece
  // Verify: the call behavior runs (mock the HTTP call if needed)
  // Verify: the behavior fields (url, method) are correctly read
});

it('executes a function piece with write behavior', async () => {
  // Create a piece with behavior: { type: "write", fields: { store: "test-store", intent: "append" } }
  // Execute or test the piece
  // Verify: write behavior writes to the correct store
  // Verify: the behavior fields (store, intent) are correctly read
});

it('executes a function piece with map behavior', async () => {
  // Create a piece with behavior: { type: "map", fields: { mapping: { name: "{{firstName}}" } } }
  // Execute or test the piece with payload { firstName: "Alice" }
  // Verify: output is { name: "Alice" }
});
```

### 2. Behavior resolution via operator/addPiece

```ts
it('resolves behavior added via operator addPiece', async () => {
  // Use the operator or /edit endpoint to add a piece with behavior
  // POST /edit with { add: [{ id: "test-call", type: "function", properties: { does: "...", behavior: "call", url: "...", method: "POST" } }] }
  // POST /test/test-call with a payload
  // Verify: the call behavior executes (not "Unknown behavior type: undefined")
});
```

### 3. Handler-backed function piece still works (regression)

```ts
it('function piece with handler still works after behavior fix', async () => {
  // Create a piece with handler: "test-handler"
  // Execute or test the piece
  // Verify: the handler runs correctly (behavior code doesn't interfere)
});

it('function piece with no handler and no behavior passes through (regression)', async () => {
  // Create a function piece with neither handler nor behavior
  // Execute or test
  // Verify: payload passes through unchanged
});
```

## Verify after fixing

1. Run `lang-app` tests — no regressions
2. Run `runtime` tests — no regressions
3. Start a test server, add a piece with `behavior: { type: "call", fields: { url: "https://httpbin.org/post", method: "POST" } }` via the operator, and test it — the call behavior must execute, not throw "Unknown behavior type"
4. Start a test server, add a piece with `behavior: { type: "write", fields: { store: "test-store", intent: "append" } }` via the operator, and test it — the write behavior must write to the store

## Run the full test suite

```bash
cd /Users/YBRJ/Desktop/RZ/Vict/lang-app && npm test
cd /Users/YBRJ/Desktop/RZ/Vict/runtime && npm test
cd /Users/YBRJ/Desktop/RZ/Vict/engine && npm test
```

All tests must pass. No regressions.

## What NOT to do

- Do NOT change `executeBehavior` or the `BehaviorConfig` interface — the behavior implementations are correct. The bug is only in how the function processor calls them.
- Do NOT change how `addPiece` or the operator stores behavior properties — the flat storage format (`properties.behavior = "call"`, `properties.url = "..."`) is fine. The processor just needs to reconstruct the config from it.
- Do NOT change the behavior implementations (call, write, map, etc.) — they all correctly read from `config.fields`.
- Do NOT skip the regression tests — handler-backed pieces and passthrough pieces must still work after the fix.