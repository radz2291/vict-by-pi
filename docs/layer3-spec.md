# Layer 3 Specification
## Buildable Specification for the App Layer

---

## PURPOSE

Layer 3 is the app. A specific blueprint.yaml, a set of handler files, and a runtime that wires them to the engine and grammar. No framework code. No plumbing.

---

## PACKAGE STRUCTURE

Each app is its own package. The runtime is a shared package apps depend on.

```
app/                           ← shared runtime package (@ara/app)
  runtime.ts                   ← generic bootstrap: parser → grammar → engine → run
  package.json                 ← depends on @ara/engine, @ara/parser, @ara/grammar

messenger/                     ← an app package
  blueprint.yaml               ← the app declaration
  grammar.yaml                 ← which grammar (or references shared)
  handlers/
    send-message.ts            ← handler files
    validate.ts
    add-timestamp.ts
    save.ts
  effects/
    not-empty.ts               ← effect handler files
  externals/
    supabase.ts                ← external handler files
  package.json                 ← depends on @ara/app
  test.ts                      ← proves the app works
```

---

## RUNTIME SPECIFICATION

The runtime is the only Layer 3 code. It's a bootstrap function.

### `boot(config: BootConfig): Promise<AppInstance>`

```typescript
interface BootConfig {
  blueprintPath: string;        // path to blueprint.yaml
  grammarPath?: string;         // path to grammar.yaml (default: built-in ara-app)
  handlersPath: string;         // path to handlers/ directory
  effectsPath?: string;         // path to effects/ directory
  externalsPath?: string;       // path to externals/ directory
}

interface AppInstance {
  engine: GraphEngine;
  grammar: AppGrammar;
  dataLayer: DataLayer;
  registry: HandlerRegistry;

  /** Fire an input by piece ID */
  inject(pieceId: string, payload: any): Promise<void>;

  /** Read data from a store */
  read(storeId: string): any[];

  /** Listen to engine events */
  onEvent(listener: (event: RuntimeEvent) => void): () => void;

  /** Listen to grammar events (navigation, data writes, etc.) */
  onGrammarEvent(listener: (event: GrammarEvent) => void): () => void;
}
```

### Boot Sequence

```
1. Read grammar.yaml          → parseGrammar()    → GrammarData
2. Read blueprint.yaml        → parseBlueprint()  → ParsedBlueprint
3. Load handler modules        → scan handlers/ directory
4. Load effect handler modules → scan effects/ directory
5. Load external modules       → scan externals/ directory
6. Create HandlerRegistry      → register all loaded handlers
7. Create AppGrammar           → receives GrammarData + registry
8. Create GraphEngine          → register grammar
9. Load blueprint into engine  → engine.load(parsedBlueprint.engine)
10. Load grammar data          → grammar.loadBlueprint(pieces, flows, effects)
11. Return AppInstance
```

---

## HANDLER FILE FORMAT

Each handler file exports a `handler` function:

```typescript
// handlers/send-message.ts
export async function handler(input: any, context: HandlerContext): Promise<any> {
  // Do work
  return result;
}
```

The file name (without `.ts`) becomes the handler name. `handlers/send-message.ts` → handler name `send-message`. Function pieces reference this via `handler: send-message`.

### Handler Context

```typescript
interface HandlerContext {
  dataLayer: DataLayer;       // read/write data stores
}
```

### Handler Resolution

When a function piece has `handler: validate`, the runtime:

1. Looks for `handlers/validate.ts` (or `.js`)
2. Imports the module
3. Calls `module.handler(input, context)`
4. Returns the result to the engine

If no handler file matches, the function passes data through unchanged.

---

## EFFECT HANDLER FILE FORMAT

Same pattern as function handlers:

```typescript
// effects/not-empty.ts
export async function handler(input: any): Promise<EffectResult> {
  if (!input.text || input.text.trim() === '') {
    return { pass: false, error: 'Text is empty' };
  }
  return { pass: true };
}
```

File name → effect handler name. Effect configs in the blueprint reference this via `handler: not-empty`.

---

## EXTERNAL HANDLER FILE FORMAT

External handlers have request/subscribe/unsubscribe methods:

```typescript
// externals/supabase.ts
export const handler: ExternalHandler = {
  async request(operation: string, payload: any): Promise<any> {
    // Make API call
    return result;
  },

  subscribe(channel: string, callback: (data: any) => void): void {
    // Subscribe to realtime updates
  },

  unsubscribe(channel: string): void {
    // Clean up subscription
  },
};
```

File name → external handler name. External pieces reference this via `handler: supabase`.

---

## MODULE LOADING

The runtime supports two handler loading strategies:

### Static Loading (Node.js / build tools)

```typescript
// Explicit imports
import * as sendMsg from './handlers/send-message.js';
import * as validate from './handlers/validate.js';

registry.loadHandlersFromModules({
  'send-message': sendMsg,
  'validate': validate,
});
```

### Dynamic Loading (browser with bundler or Node.js with fs)

```typescript
// Scan directory, import each file
async function loadHandlers(dir: string): Promise<Record<string, any>> {
  const handlers: Record<string, any> = {};
  const files = await readdir(dir);

  for (const file of files) {
    if (file.endsWith('.ts') || file.endsWith('.js')) {
      const name = file.replace(/\.(ts|js)$/, '');
      const mod = await import(join(dir, file));
      handlers[name] = mod;
    }
  }

  return handlers;
}
```

Both strategies produce the same result. The runtime uses whichever is available.

---

## BLUEPRINT.YAML FORMAT

Already defined in the parser spec. Full structure:

```yaml
app:
  name: string
  description: string
grammar: string                    # grammar ID (must match a grammar.yaml)
modules?: string[]                 # additional YAML files to merge

fusion:
  pool:
    BinName:                      # optional bin grouping
      - id: string
        type: string              # one of the grammar's types
        does: string              # what this piece does (description)
        ...type-specific fields   # handler, kind, format, etc.
  flows:
    - name: string
      does: string
      connections:
        - from: string
          to: string
          carries: string
          on?: string             # branch filter
      config?:                    # piece param overrides
        pieceId:
          param: value

effects?:
  - on: string                    # piece ID
    type: string                  # effect type (validation, auth, caching, etc.)
    handler: string               # effect handler name
    rule: string                  # effect rule (description)
```

---

## WHAT'S NOT IN LAYER 3 YET

These are deferred. They'll be built as Layer 3 grows:

| Feature | Why deferred |
|---------|-------------|
| Screen system | Separate grammar, not app structure |
| DOM rendering | Screen grammar's job |
| CSS / themes | Visual layer, not logic |
| Component system | Advanced output, not core |
| Navigation | Screen grammar handles routing |
| External adapters | Each app provides its own externals |
| Testing helpers | Can build later when needed |
| CLI tools | Nice to have, not core |

---

## LAYER 1 + LAYER 2 IMPACT

**None.** Neither Layer 1 nor Layer 2 needs changes for Layer 3. The runtime uses their public APIs exactly as they are.

The parser already supports everything Layer 3 needs:
- `parseGrammar()` — reads grammar.yaml
- `parseBlueprint()` — reads blueprint.yaml
- `parseModule()` — reads module files
- `mergeModules()` — combines them

The grammar already supports everything Layer 3 needs:
- `AppGrammar` — accepts GrammarData, implements GrammarDefinition
- `loadBlueprint()` — accepts pieces, flows, effects
- Processors — read from node.properties

The engine already supports everything Layer 3 needs:
- `registerGrammar()` — plugs grammar into engine
- `load()` — loads BlueprintDefinition
- `inject()` — fires inputs
- `onEvent()` — listens to runtime events
