# Phase 4 — Seven Behaviors

## Files to REWRITE (not edit)

Phase 4 rewrites the function processor. Phase 5 rewrites the engine delivery loop. Phase 6 adds error wires. These overlap on the same files. Instead of patching three times, write these files fresh ONCE at Phase 4 with everything baked in:

- **`app-flow/src/processors/function.ts`** — rewrite from scratch with behaviors + contract enforcement + error path routing all built in from day one. The current version has branching logic for handlers, effects, caching, composition — don't patch on top of that. Write a clean function processor that checks behavior first, then handler, then passthrough, with contract validation and error-wire routing integrated.

Phases 5 and 6 will still need their own new files (delivery mode tests, error wire tests). But this file should not be touched again after this rewrite.

## Before you start

1. READ the behaviors spec:
   `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-A/05-BEHAVIORS.md`

2. READ the current function processor (where behaviors plug in):
   `/Users/YBRJ/Desktop/RZ/Vict/app-flow/src/processors/function.ts`

3. READ the v4-B grammar.yaml for behavior declarations:
   `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/01-PROPOSAL.md` (section "Built-in behaviors")

4. Run existing tests:
   ```bash
   cd /Users/YBRJ/Desktop/RZ/Vict/app-flow && npm test
   cd /Users/YBRJ/Desktop/RZ/Vict/engine && npm test
   ```
   Record test counts. All must pass.

## What to build

### Part A: behaviors.ts

Create `/Users/YBRJ/Desktop/RZ/Vict/app-flow/src/behaviors.ts`

Seven behavior handlers. Each is a plain async function. No DSL. No special syntax. They receive a behavior config object, the payload, and a context. They return a result.

```ts
type BehaviorHandler = (config: BehaviorConfig, payload: any, ctx: BehaviorContext) => Promise<any>;

interface BehaviorConfig {
  type: string;
  fields: Record<string, any>;
}
```

**1. map** — Transform fields from input to output
- `fields`: `{ key: expression, ... }`
- Expression resolution: bare word = field from payload, `'text'` = literal, `+` = concatenation
- Output: new object with mapped fields
- Example: `{ display: "{{text}} — {{sender}}" }`

**2. call** — HTTP request to external service
- `fields`: `{ url, method, headers, body, timeout }`
- Config references: `{{config.X}}` resolved from environment (ctx.config)
- Output: response body as JSON
- Error: non-2xx status throws

**3. write** — Write to a store
- `fields`: `{ store, intent }`
- Intent: `append` | `replace-all` | `upsert` | `delete`
- Output: passes input through unchanged (write is a side effect)

**4. route** — Branch on a field value
- `fields`: `{ field, branches }`
- Returns: `{ branch: matchedName, data: payload }`
- Default branch: `_` (underscore) as catch-all

**5. pick** — Select specific fields
- `fields`: `{ fields: ['id', 'status', 'customer'] }`
- Output: new object with only listed fields

**6. default** — Fill missing fields with defaults
- `fields`: `{ values: { key: defaultValue } }`
- Output: payload with defaults applied for absent fields only

**7. template** — Produce a string from a template
- `fields`: `{ template: "Order {{id}}: {{status}}" }`
- Output: single string with `{{field}}` resolved from payload

### Part B: Wire into function processor

Modify `/Users/YBRJ/Desktop/RZ/Vict/app-flow/src/processors/function.ts`:

```
1. Check for behavior property → execute behavior
2. If no behavior, check for handler property → call handler
3. If neither, passthrough
```

Behavior and handler are MUTUALLY EXCLUSIVE. If a piece has both, behavior wins. The grammar should ideally validate this, but the processor must handle it gracefully.

### Part C: Contract enforcement wrapper

Wrap both behaviors and handlers:
1. Execute behavior or handler → get result
2. If piece has `output` contract declared → validate result with ShapeChecker
3. If invalid → throw with specific error

### Part D: Register behavior handlers

Create a behavior map:

```ts
export const BEHAVIOR_HANDLERS: Record<string, BehaviorHandler> = {
  map: executeMap,
  call: executeCall,
  write: executeWrite,
  route: executeRoute,
  pick: executePick,
  default: executeDefault,
  template: executeTemplate,
};
```

The function processor looks up `behavior.type` in this map. Same pattern as looking up a handler by name. No special code path.

### Key rule: ONE VERB PER BEHAVIOR

If a behavior config has nested behaviors or multiple verbs, the validator should reject it. For now, if the processor encounters an unknown behavior type, throw.

## Write tests FIRST

Create `/Users/YBRJ/Desktop/RZ/Vict/app-flow/tests/behaviors.test.ts`

For each behavior, test:
- **map**: field references work, literals work, concatenation works, missing field returns undefined
- **call**: successful request returns body, error status throws, config references resolve (mock fetch)
- **write**: append adds to store, replace-all replaces, upsert updates existing, delete removes by id, passthrough works
- **route**: matching branch returns correct branch name, non-matching falls to default `_`, no default returns raw value
- **pick**: present fields included, absent fields omitted, empty list returns empty object
- **default**: absent field gets default, present field keeps its value, nested defaults
- **template**: field references resolve, missing fields become empty string, no references returns literal

Integration test:
- Function piece with behavior property → behavior executes, handler NOT called
- Function piece with handler property → handler executes, behavior NOT checked
- Function piece with neither → passthrough
- Function piece with behavior AND output contract → contract validated on behavior output

## How to verify

```bash
cd /Users/YBRJ/Desktop/RZ/Vict/app-flow && npm test    # existing 105 + new behavior tests
cd /Users/YBRJ/Desktop/RZ/Vict/engine && npm test      # unchanged
```

All existing tests must still pass. New tests must pass.

Write results in `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/phase4-results.md`
