# Layer 3 Build Plan
## Building the App Layer — Runtime Package + Demo App

---

## CONTEXT

- Layer 1 engine: `../engine/` (73 tests, unchanged)
- Parser: `../parser/` (47 tests, unchanged)
- Layer 2 grammar: `../grammar/` (55 tests, unchanged)
- grammar.yaml: `../grammar/grammar.yaml` — the ara-app grammar

---

## STRATEGY

Layer 3 is two things:

1. **`@ara/app`** — a shared runtime package. Generic bootstrap. Works for any app.
2. **Each app is its own package** — blueprint.yaml + handlers + depends on @ara/app.

```
05/
  engine/              ← Layer 1 (built)
  parser/              ← Parser (built)
  grammar/             ← Layer 2 (built)
  app/                 ← @ara/app — shared runtime
  messenger/           ← a demo app — its own package
```

---

## REPO STRUCTURE

```
05/
  engine/                   ← @ara/engine (built, 73 tests)
  parser/                   ← @ara/parser (built, 47 tests)
  grammar/                  ← @ara/grammar (built, 55 tests)
  app/                      ← @ara/app — shared runtime package
    src/
      runtime.ts            ← boot() — wires everything together
      loader.ts             ← handler/effect/external file loading
      types.ts              ← BootConfig, AppInstance types
      index.ts              ← public API
    tests/
      runtime.test.ts       ← boot + inject + read + events
    package.json            ← depends on @ara/engine, @ara/parser, @ara/grammar
    tsconfig.json
    vitest.config.ts
  messenger/                ← demo app — its own package
    blueprint.yaml          ← the app declaration
    handlers/
      send-message.ts
      validate.ts
      add-timestamp.ts
      save-msg.ts
    effects/
      not-empty.ts
    tests/
      messenger.test.ts     ← integration test — boots from YAML, runs flows
    package.json            ← depends on @ara/app
    tsconfig.json
    vitest.config.ts
```

---

## BUILD ORDER

### Step 1: `@ara/app` Package

Create the shared runtime package.

**`src/types.ts`** — BootConfig, AppInstance

```typescript
interface BootConfig {
  blueprintPath?: string;       // YAML string or file path
  blueprintYaml?: string;       // raw YAML string (for tests)
  grammarPath?: string;         // path to grammar.yaml
  grammarYaml?: string;         // raw grammar YAML string (for tests)
  handlers?: Record<string, FunctionHandler>;   // inline handlers
  effectHandlers?: Record<string, EffectHandler>; // inline effects
  externals?: Record<string, ExternalHandler>;    // inline externals
}

interface AppInstance {
  engine: GraphEngine;
  grammar: AppGrammar;
  dataLayer: DataLayer;
  registry: HandlerRegistry;
  inject(pieceId: string, payload: any): Promise<void>;
  read(storeId: string): any[];
  onEvent(listener: (event: RuntimeEvent) => void): () => void;
  onGrammarEvent(listener: (event: GrammarEvent) => void): () => void;
}
```

**`src/runtime.ts`** — the boot function

1. Parse grammar (YAML string or file)
2. Parse blueprint (YAML string or file)
3. Resolve modules (parseModule + mergeModules)
4. Create HandlerRegistry, register handlers
5. Create AppGrammar with GrammarData
6. Create GraphEngine, register grammar
7. Load blueprint into engine + grammar
8. Return AppInstance

**`src/loader.ts`** — handler loading utilities

For test environments: accepts inline handler maps.
For file environments: reads YAML from strings (file reading done by caller).

**Tests:**
- Boot with inline grammar + blueprint YAML → success
- Boot with invalid blueprint → error
- Inject triggers full flow
- Read returns data from stores
- Engine and grammar events fire correctly

---

### Step 2: Messenger Demo App

Create the messenger as its own package.

**`blueprint.yaml`** — the messenger app

```yaml
app:
  name: Messenger Demo
  description: A minimal chat app proving the three-layer architecture
grammar: ara-app

fusion:
  pool:
    Chat:
      - id: msg-input
        type: input
        does: User types and sends a message
        kind: text
        field: text

      - id: send-message
        type: function
        does: Validate, timestamp, and save a message
        handler: send-message
        contains: [validate-msg, add-timestamp, save-msg]

      - id: validate-msg
        type: function
        does: Check message is not empty
        handler: validate

      - id: add-timestamp
        type: function
        does: Add timestamp to message
        handler: add-timestamp

      - id: save-msg
        type: function
        does: Save message to data store
        handler: save-msg

      - id: chat-display
        type: output
        does: Display chat messages
        format: list
        source: messages

      - id: messages
        type: data
        does: Chat message store
        structure: messages with sender, text, timestamp

  flows:
    - name: Send Message
      does: Send a text message to the chat
      connections:
        - from: msg-input
          to: send-message
          carries: message text
        - from: send-message
          to: chat-display
          carries: formatted message

effects:
  - on: send-message
    type: validation
    handler: not-empty
    rule: Message must not be empty
```

**Handler files** — pure functions, one per file:

| File | What it does |
|------|-------------|
| `handlers/send-message.ts` | Parent handler — passes input through to inner chain |
| `handlers/validate.ts` | Checks text is not empty |
| `handlers/add-timestamp.ts` | Adds `timestamp: Date.now()` |
| `handlers/save-msg.ts` | Writes to `messages` data store |

**Effect files:**

| File | What it does |
|------|-------------|
| `effects/not-empty.ts` | Returns `{ pass: false }` if text is empty |

---

### Step 3: Messenger Integration Test

**`tests/messenger.test.ts`** — boots the app from YAML and verifies:

| Test | What it proves |
|------|---------------|
| Boot succeeds | YAML → parser → grammar → engine works |
| Send "Hello World" | Message saved to data store |
| Send empty string | Validation rejects, no message saved |
| Send multiple messages | All appear in store |
| Composed function order | validate → timestamp → save runs sequentially |
| Events fire | input-fired, function-complete, data-written |
| Data layer read | `app.read('messages')` returns stored data |

---

### Step 4: Verify Full Stack

Run all packages:

```
engine/    → 73 tests (untouched)
parser/    → 47 tests (untouched)
grammar/   → 55 tests (untouched)
app/       → ~5 tests (new)
messenger/ → ~7 tests (new)
Total      → ~187 tests
```

---

## DELIVERABLES

| Package | What |
|---------|------|
| `app/` | `@ara/app` — shared runtime package with `boot()` |
| `messenger/` | Demo app — its own package, depends on `@ara/app` |

Both have full test suites. Zero changes to existing packages.

---

## SUCCESS CRITERIA

1. ✅ `boot()` reads grammar.yaml + blueprint.yaml → app is running
2. ✅ Inject "Hello World" into msg-input → message saved to store
3. ✅ Inject empty string → validation rejects → no message saved
4. ✅ Composed function runs validate → timestamp → save in order
5. ✅ Engine and grammar events fire correctly
6. ✅ Zero changes to Layer 1, Parser, or Layer 2
7. ✅ The runtime is generic — `@ara/app` runs any app
8. ✅ Each app is its own package — just blueprint + handlers
