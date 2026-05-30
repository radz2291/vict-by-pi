# Vict — App Consumption Guide

A complete guide for building applications with Vict languages. Where the language creation guide (spec 11) teaches "how to create a language," this teaches "how to use languages to build an app." The full process from "I want X" to a running graph.

**Prerequisite reading:** `docs/spec/02-principles.md` (the root principle: engine delivers, grammar validates, language processes, app declares).

---

## Section 0: Invoking the CLI

All `vict` commands in this guide are run via the agent CLI. From the Vict monorepo root:

```bash
# From the Vict/ directory:
npx tsx agent/src/cli.ts <command> [options]

# Examples:
npx tsx agent/src/cli.ts init my-app --languages app
npx tsx agent/src/cli.ts languages
npx tsx agent/src/cli.ts brief --format compact
```

**Running from an app directory:** The CLI connects to a running server on `--port` (default 4321). You can run it from any directory, but it must be able to resolve `agent/src/cli.ts`. The simplest approach is to always run from the Vict root.

**Starting the server:** The runtime server is separate from the CLI. The recommended way is `npm start` from your app directory:

```bash
# Recommended — from your app directory (e.g., my-app/):
cd my-app
npm start
```

The generated `package.json` `start` script resolves paths correctly regardless of your working directory.

**Alternative: manual path.** If you prefer running `npx tsx` directly, use the runtime CLI with an absolute path to the app directory:

```bash
# From the Vict root — use absolute paths to avoid resolution issues:
npx tsx runtime/src/cli.ts /absolute/path/to/your-app --port=4321
```

**Troubleshooting `ERR_MODULE_NOT_FOUND`:** This error means the relative path to `runtime/src/cli.ts` couldn't be resolved. Common causes:
- Running from the Vict root instead of `cd`-ing into the app directory first
- Using `../runtime/src/cli.ts` from outside the monorepo

**Fix:** Use `npm start` from the app directory. This always works because the generated `package.json` has the correct relative path.

**Shorthand convention:** This guide shows commands as `vict <command>` for readability. Every bare `vict` command means `npx tsx agent/src/cli.ts`.

After scaffolding, the generated `package.json` includes a `vict` script, so from your app directory you can also use:

```bash
# From your app directory (e.g., my-app/):
npm run vict -- languages
npm run vict -- brief --format compact
npm run vict -- add-piece my-src source --does "Input"
```

---

## Section 1: Understanding the Landscape

Before building anything, discover what's available. Vict provides three layers of discovery: what languages exist, what each language offers, and how languages compose.

### 1.1 Discover available languages

Vict languages live in the monorepo as `lang-<name>/` packages. To discover what's available:

```bash
# List all languages available in the monorepo (before scaffolding)
vict languages --available

# List all languages loaded in a running app
vict languages
```

For each language that looks relevant, inspect it:

```bash
# Full detail — types, connections, contracts, guide, cross-connections
vict language <id>
```

This shows you everything: what types exist, what they connect to, what properties they accept, what contracts they produce, and what guide procedures are available.

**How to evaluate a language:**
1. Read the type list — do the type names match your domain concepts?
2. Read `connectsTo` for each type — can you build the chain you need?
3. Read the guide procedures — do they cover your use case?
4. Check `sideEffects` — which types are safe to test, which touch external systems?
5. Check `setup.config` — what credentials or configuration does it need?

**Current production languages** — use `vict languages --available` for the authoritative list. At the time of writing:

| Language | Package | What it provides | Best for |
|---|---|---|---|
| **lang-app** | `@vict/lang-app` | 8 types: source, function, sink, store, external, fan, gate, join. 7 behaviors. Effects, handlers, contracts. | General-purpose data flow. Every app needs this. |
| **lang-ai** | `@vict/lang-ai` | 4 types: chat-input, agent, chat-store, session-control. Pi SDK integration. | AI chat flows. |
| **lang-space** | `@vict/lang-space` | 3 types: container, area, overlay. Layout trees. | Spatial layout. |
| **lang-supabase** | `@vict/lang-supabase` | 5 types: query, mutation, realtime, auth-hook, storage. | Database operations. |

### 1.2 Inspect a running app's languages

When a Vict app is running, use the HTTP surface to see what's loaded:

```bash
# List all loaded languages with type counts
vict languages

# Full detail of one language — types, connections, contracts, guide
vict language ara-app
vict language supabase
vict language pi-chat
vict language layout
```

Each language's detail shows:
- **Types** — name, description, what it connects to, properties, side effects
- **Connections** — valid type-to-type wiring rules
- **Contracts** — named data shapes (input/output guarantees)
- **Behaviors** — built-in operations that replace custom handlers
- **Guide** — procedures (step-by-step instructions), rules (gotchas), edge properties

### 1.3 Evaluate whether a language fits

Ask these questions:

1. **Does the type list cover my domain?** If you need "read from database," lang-supabase has `query`. If you need "transform data," lang-app has `function` with behaviors.
2. **Do the connections allow my flow?** Check `connectsTo` — if `source` can't reach your target type, you need an intermediate type.
3. **Do the contracts match my data shapes?** If a type promises `query-result` with `{ data, count, error }`, your downstream pieces must handle that shape.
4. **What side effects does it have?** `sideEffects: full` means real I/O (database writes, API calls). `sideEffects: none` means safe to test freely. This affects how you test and debug.
5. **Does the guide cover my use case?** Each language's `guide.procedures` documents common workflows. If your flow matches a procedure, follow it.

### 1.4 The language standard

All production languages conform to the language standard (spec 14). This means:

- Every type has a **description** visible to agents
- Every type has **connectsTo** — the wiring rules are machine-readable
- **Contracts** exist for types with predictable output shapes
- **Guides** exist for languages with non-obvious interactions
- **Error wiring** is implemented for types with external side effects
- **sideEffects** are declared on every type

If a language doesn't meet the standard, it will have gaps. Check spec 14's audit checklist to verify.

---

## Section 2: Planning the App

### 2.1 Decompose the need into data flows

Every app is a graph of data flows. Start by identifying:

1. **Entry points** — Where does data enter? User actions (source), external events (realtime, auth-hook), chat messages (chat-input)
2. **Processing** — What transformations happen? Business logic (function + handlers), AI generation (agent), database operations (query, mutation)
3. **Storage** — What persists? Local state (store), conversation history (chat-store), database tables (mutation)
4. **Exits** — Where does data leave? Display (sink), external systems (external), file storage (storage)

Write each step as a noun: "Search input → Fetch messages → Display list." Each noun maps to a type.

### 2.2 Map flows to available language types

Use the type descriptions from `vict language <id>` to map each step:

| Human step | Likely type | Language |
|---|---|---|
| "User clicks search" | source (kind: tap) | lang-app |
| "Transform the data" | function (behavior: map) | lang-app |
| "Run custom logic" | function (handler: my-handler) | lang-app |
| "Query the database" | query | lang-supabase |
| "Insert a row" | mutation (op: insert) | lang-supabase |
| "Watch for changes" | realtime (event: INSERT) | lang-supabase |
| "Upload a file" | storage (op: upload) | lang-supabase |
| "Display results" | sink | lang-app |

> **Wiring constraint:** `source` cannot connect directly to `sink`. Check `connectsTo` for each type — source only connects to `[function, fan, gate]`. To display source output, add an intermediate `function` piece (e.g., with a `map` or `pick` behavior) between source and sink.

| Step | Likely type | Language |
|---|---|---|
| "Hold state" | store | lang-app |
| "Branch on a value" | function (behavior: route) | lang-app |
| "Process in parallel" | fan → ... → join | lang-app |
| "Wait for external event" | gate | lang-app |
| "Send chat message" | chat-input | lang-ai |
| "AI processes prompt" | agent | lang-ai |
| "Save conversation" | chat-store | lang-ai |
| "Define screen layout" | container / area / overlay | lang-space |

### 2.3 Decide: single language or multi-language?

**Single language** when:
- The flow stays within one domain (e.g., data transformation pipeline with lang-app alone)
- All entry points and exits are in one language

**Multi-language** when:
- You need types from two or more languages (e.g., lang-app sources + lang-supabase queries)
- The flow crosses domain boundaries (e.g., user action → database → display)

Most non-trivial apps are multi-language. The runtime handles composition via `app.yaml` — you declare `cross-connections` (which type pairs can wire across languages) and `cross-flows` (the actual wires between specific pieces).

### 2.4 Decide: use a playbook or build from scratch?

**Use a playbook when:**
- Your flow matches a common pattern in the catalog
- `vict playbooks` shows a pattern whose `when` description matches your task
- You're building something the language designers anticipated

**Build from scratch when:**
- No playbook matches your flow
- You need a custom combination of types
- You're exploring a novel pattern

Playbooks are faster (3x, per evaluation data). Always check `vict playbooks` first.

### 2.5 Plan cross-language connections

For multi-language apps, plan which types connect across languages:

1. **List cross-language wires** — e.g., "app.source → supabase.query", "supabase.query → app.sink"
2. **Check validity** — each pair must exist in the target language's type list and the source language's `connectsTo`
3. **Declare cross-connections** — these go in `app.yaml` under `cross-connections:`
4. **Declare cross-flows** — the actual wires between specific pieces, also in `app.yaml`

Cross-connections are loaded at boot time. You must restart the server after changing them.

#### How to discover cross-connections

You don't need to memorize which type pairs are valid. The language surface tells you.

**Step 1: Check if the connection is already documented.**

```bash
vict language <source-language-id>
```

Look at the `crossConnections` section. It lists all declared cross-language connections with the target language and type:

```
crossConnections:
  - type: query
    connectsTo:
      - app.sink
      - app.function
```

If you see your target pair here, it's supported. Add it to `cross-connections` in `app.yaml`.

**Step 2: Check the source type's `connectsTo`.**

```bash
vict language <id>
```

Each type lists what it connects to. If the source type's `connectsTo` includes the target type name (without language prefix), the within-language connection exists. For cross-language, both the source type's `connectsTo` AND the `cross-connections` declaration must match.

**Step 3: If neither shows the connection, it's not supported.**

You need to add a `cross-connection` declaration in `app.yaml`. The connection must be valid — the source type must be able to produce data, and the target type must be able to receive it. Check both languages' type descriptions to verify.

**Within-language vs cross-language:** Connections between types in the same language (e.g., `chat-input` → `agent` within lang-ai) are automatically valid — no cross-connection declaration needed. Only connections that cross language boundaries need to be declared.

#### Common cross-connection examples

These are the most frequent patterns with current languages. Use the discovery method above for new combinations — don't rely on this table alone.

**lang-app + lang-supabase** (most common multi-language combination):

| From | To | Use case |
|---|---|---|
| `app.source` | `supabase.query` | User action triggers a database read |
| `app.source` | `supabase.mutation` | User action triggers a database write |
| `supabase.query` | `app.sink` | Display query results |
| `supabase.query` | `app.function` | Transform query results before display |
| `supabase.mutation` | `app.sink` | Show mutation confirmation |
| `supabase.mutation` | `app.function` | Process mutation result |

**lang-app + lang-ai:**

| From | To | Use case |
|---|---|---|
| `ai.agent` | `app.sink` | Display AI response in UI |
| `ai.agent` | `app.function` | Transform AI response before display |

**For new language combinations**, use the discovery method — not a hardcoded table.

**Error wires across languages:** When adding error wires from one language to another (e.g., `supabase.query → app.function` with `error: true`), you need a cross-connection for that type pair. Error wires follow the same connection rules as normal wires — the source type must have a declared cross-connection to the target type. For example, `supabase.mutation → app.function` must appear in `cross-connections` regardless of whether it's used for success data or error handling. Check `vict language <id>` for the available cross-connections, or add the connection to `app.yaml` if it's not already declared.

---

## Section 3: Initializing the Project

### 3.1 Create the app skeleton

Use `vict init` to generate a project skeleton from language setup declarations:

```bash
# Single language
vict init my-pipeline --languages app

# Multi-language
vict init my-app --languages app,supabase

# AI chat app
vict init my-chat --languages app,ai

# Full-stack with layout
vict init my-fullstack --languages app,supabase,space
```

What happens:

```
vict init my-app --languages app,supabase
        │
        ▼
1. Resolve language packages
   - Find @vict/lang-app in monorepo → read grammar.yaml
   - Find @vict/lang-supabase in monorepo → read grammar.yaml
   - Extract setup section from each
        │
        ▼
2. Generate project skeleton
   my-app/
     app.yaml           ← merged from language list + setup declarations
     package.json       ← @vict/runtime + each language package
     tsconfig.json      ← standard ESM config
     blueprint.yaml     ← empty skeleton (one per language)
     .env.example       ← merged from setup.config entries with env vars
     handlers/
       .gitkeep         ← created when any language has setup.handlers: true
```

The scaffold is data-driven: it reads `grammar.yaml` `setup` sections. New languages teach the scaffold without touching scaffold code.

### 3.2 What files get generated

| File | Source | Purpose |
|---|---|---|
| `app.yaml` | Merged from all languages | Declares languages, blueprints, cross-connections |
| `package.json` | Fixed template + language deps | Node.js package with Vict dependencies |
| `tsconfig.json` | Fixed template | ESM + ES2022 + TypeScript config |
| `blueprint.yaml` | One per language (from setup.blueprints) | Where pieces and flows are declared |
| `.env.example` | From setup.config entries with env/secret | Template for required environment variables |
| `handlers/` | Created if any language has `setup.handlers: true` | Handler files directory |
| `layout.yaml` | Created if lang-space's setup.extra-files declares it | Layout blueprint for spatial languages |

### 3.3 The generated app.yaml

For `vict init my-app --languages app,supabase`, the generated `app.yaml` looks like:

```yaml
app:
  name: my-app

grammars:
  - id: app
    file: ../lang-app/grammar.yaml
  - id: supabase
    file: ../lang-supabase/grammar.yaml
    config:
      url: "${SUPABASE_URL}"
      key: "${SUPABASE_ANON_KEY}"

blueprints:
  - grammar: app
    file: blueprint.yaml
  - grammar: supabase
    file: blueprint-supabase.yaml

cross-connections: []
cross-flows: []
```

Cross-connections and cross-flows start empty. You fill them based on Section 2.5's planning.

#### Blueprint flow format

Blueprint YAML files use a structured flow format with `name`, `does`, and `connections` array. **Do not use flat `from/to` pairs** — each flow must have a name and a connections array:

```yaml
# ✅ CORRECT — structured flow format
flows:
  - name: load-messages-flow
    does: Load messages for display
    connections:
      - from: load-trigger
        to: load-messages
        carries: data
      - from: load-messages
        to: show-results
        carries: query-result

# ❌ WRONG — flat from/to pairs (these produce no edges)
flows:
  - from: load-trigger
    to: load-messages
```

The `name` field is required for each flow — it scopes edge IDs and appears in graph exports. The `does` field is a human-readable description. The `connections` array contains the actual wires.

**Within-language vs cross-language:** In multi-language apps:
- **Within-language flows** (e.g., `chat-input → agent` within lang-ai) go in the blueprint file for that language, using the structured format above.
- **Cross-language flows** (e.g., `source (app) → query (supabase)`) go in `app.yaml` under `cross-flows:`, which uses a similar structured format with `name` and `connections`.

### 3.4 Fill in configuration

After scaffolding:

1. **Copy `.env.example` to `.env`** and fill in real values:
   ```bash
   cp .env.example .env
   # Edit .env with real credentials
   ```

2. **For languages with config** (e.g., lang-supabase needs `url` and `key`), the app.yaml already maps env vars. Set them in `.env`.

3. **For languages with handlers** (e.g., lang-app), create handler files in `handlers/`:
   ```typescript
   // handlers/my-handler.ts
   export default async function(input: any, ctx: any) {
     return { result: input.text.toUpperCase() };
   }
   ```

4. **Install dependencies:**
   ```bash
   cd my-app
   npm install
   ```

5. **Boot the app:**
   ```bash
   npx tsx ../runtime/src/cli.ts . --port=4321
   ```

### 3.5 When to customize app.yaml

- **Add cross-connections** when using multiple languages together. Required for any wire between types in different languages.
- **Add cross-flows** when you have specific pieces that need to connect across languages.
- **Add config** when a language needs credentials or settings (see `vict language <id>` for what config keys exist).
- **Override blueprint paths** if you want non-default file names.

---

## Section 4: Building the Graph

### 4.1 Using playbooks

Playbooks encode common graph patterns. The workflow:

```bash
# 1. Browse available playbooks
vict playbooks

# 2. Read a playbook that matches your need
vict playbook search-with-external-api

# 3. Read a variant if needed
vict playbook search-with-external-api --variant search-with-local-store

# 4. Build the graph from the playbook
#    The agent reads the playbook's graph, choices, and reasoning,
#    resolves ${variables} to concrete piece IDs and handler names,
#    then calls buildPlan with the resolved plan.
vict build-plan --plan '{
  "task": "Search messages from API",
  "sourcePlaybook": "search-with-external-api",
  "pieces": [
    {"id": "search-input", "type": "source", "does": "Search input", "kind": "tap", "field": "query"},
    {"id": "run-search", "type": "function", "does": "Call search API", "behavior": {"type": "call", "url": "https://api.example.com/search", "method": "GET"}},
    {"id": "show-results", "type": "sink", "does": "Display results", "format": "list"}
  ],
  "wires": [
    {"from": "search-input", "to": "run-search", "carries": "data"},
    {"from": "run-search", "to": "show-results", "carries": "data"}
  ],
  "choices": {},
  "questions": [],
  "assumptions": []
}'
```

### 4.2 Building from scratch

When no playbook fits, build piece by piece:

```bash
# 1. Start the server
npx tsx ../runtime/src/cli.ts . --port=4321

# 2. Check what types are available
vict brief --format compact

# 3. Add pieces
vict add-piece search-input source --does "Search input" --kind tap --field query
vict add-piece run-search function --does "Fetch messages" --behavior '{"type":"call","url":"https://api.example.com/search","method":"GET"}'
vict add-piece show-results sink --does "Display results" --format list

# 4. Wire pieces
vict add-wire search-input run-search --carries data
vict add-wire run-search show-results --carries data

# 5. Test immediately
vict test search-input --payload '{"query":"hello"}'
```

#### Behavior syntax for `--behavior`

The `--behavior` flag accepts JSON. The format depends on the behavior:

**All behaviors** — use flat `{"type":"<name>", <field1>: <value1>, <field2>: <value2>}` syntax:

```bash
# map: each key-value pair is an output field → expression
# Note: {{field}} templates work in --behavior JSON. For + concatenation, use YAML blueprints.
vict add-piece transform function --does "Map fields" \
  --behavior '{"type":"map","greeting":"Hello {{name}}","upper":"text"}'

# call: HTTP request fields are top-level
vict add-piece api-call function --does "Call API" \
  --behavior '{"type":"call","url":"https://api.example.com/search","method":"GET"}'

# write: store and intent are top-level
vict add-piece save-msg function --does "Save message" \
  --behavior '{"type":"write","store":"my-store","intent":"append"}'

# route: field and branches are top-level
vict add-piece branch function --does "Route by type" \
  --behavior '{"type":"route","field":"status","branches":{"ok":"success","error":"fail"}}'

# pick: fields is an array
vict add-piece select function --does "Pick fields" \
  --behavior '{"type":"pick","fields":["name","email"]}'

# default: values is an object
vict add-piece defaults function --does "Fill defaults" \
  --behavior '{"type":"default","values":{"page":1,"limit":20}}'

# template: template is a string with {{field}} references
vict add-piece greet function --does "Build greeting" \
  --behavior '{"type":"template","template":"Hello {{name}}, you have {{count}} messages"}'
```

**Do NOT wrap behavior fields in an extra `fields` object.** Put the behavior's own field names at the top level alongside `type`. For example, `pick` has a field literally called `fields` — this goes directly in the JSON:

```bash
# ✅ CORRECT — "fields" is a behavior parameter name, not a wrapper
vict add-piece select function --does "Pick fields" \
  --behavior '{"type":"pick","fields":["name","email"]}'

# ❌ WRONG — do not add an extra "fields" wrapper
vict add-piece select function --does "Pick fields" \
  --behavior '{"type":"pick","fields":{"fields":["name","email"]}}'
```

The CLI normalizes the JSON automatically: it extracts `type` and places everything else into the behavior's `fields` config. For `pick`, the field name happens to be `fields`, so `{"type":"pick","fields":["name"]}` becomes `{type:"pick", fields:{fields:["name"]}}` internally — this is the correct format the processor expects.

**Expression resolution in behaviors:**
- `{{field}}` — resolves to `payload.field` (supports dot notation: `{{user.name}}`)
- Bare word — resolves to `payload[word]` (e.g., `"text"` → `payload.text`)
- `'literal'` — single-quoted string passes through as-is
- `expr + expr` — string concatenation (e.g., `'Hello ' + name`)
- `{{config.X}}` — resolves from environment config (for `call` behavior)

**Important:** `{{field}}` expressions resolve against the **incoming payload**, not against store data. For store references, use the `params` piece property with `{{storeId.field}}` syntax.

**CLI vs YAML for expressions:** The `--behavior` flag requires **valid JSON**. Expression features like `+` concatenation and bare word resolution only work inside YAML blueprint files — JSON cannot represent them as values. When using the CLI:
- ✅ Use simple strings and `{{field}}` templates (valid JSON): `'{"type":"map","name":"{{user.name}}"}'`
- ✅ Use literal values (valid JSON): `'{"type":"map","greeting":"Hello"}'`
- ❌ Cannot use `+` concatenation: `'{"type":"map","greeting":"Hello " + name}'` — not valid JSON
- ❌ Cannot use bare words: `'{"type":"map","name":text}'` — not valid JSON

For behaviors that need expression syntax (`+`, bare words), define the piece in your blueprint YAML file instead of using the CLI.

#### Required properties for language-specific types

Some types require specific properties to function. A `query` piece without `table` returns nothing. A `mutation` without `op` defaults to `select`. Check the type's property list in `vict language <id>` — properties marked `required: true` must be provided.

Set properties via CLI:
```bash
vict add-piece load-messages query --does "Fetch messages" \
  --property table=messages \
  --property select="id, text"
```

Or in blueprint YAML:
```yaml
pieces:
  - id: load-messages
    type: query
    does: Fetch messages
    table: messages
    select: "id, text"
```

**Rule of thumb:** If the type touches an external system (database, API, storage), it almost certainly requires configuration properties. Read the type's property descriptions before adding the piece.

### 4.3 The incremental build loop

> **⚠️ Live edits are memory-only — changes are lost on server restart.** Pieces and wires created via `vict add-piece` and `vict add-wire` exist only in the running server's memory. To persist changes, copy them into blueprint YAML files. See Section 6.3 for when to live-edit vs edit blueprints.

Build one piece at a time. Test after each addition:

1. **Add** a piece with `vict add-piece`
2. **Test** in isolation with `vict test <id> --payload '{...}'`
3. **Wire** to the previous piece with `vict add-wire`
4. **Execute** the flow with `vict execute <source-id> --payload '{...}'`
5. **Verify** the output matches expectations
6. **Next** piece

This incremental approach catches errors early. A single bad wire is easy to fix. Ten bad wires are a mess.

### 4.4 Multi-language wiring

Multi-language wiring uses the same commands. There are no special flags:

```bash
# After declaring cross-connections in app.yaml:
# cross-connections:
#   - from: app.source
#     to: supabase.query

# Add pieces from each language
vict add-piece load-messages query --does "Fetch messages" --property table=messages --property select="id, text"
vict add-piece search-input source --does "Search input" --kind tap --field query

# Wire across languages — same as within a language
vict add-wire search-input load-messages --carries data
```

The engine validates cross-language wires against `cross-connections`. If the type pair isn't declared, the wire is rejected.

**Per-language entry points:** Each language has its own entry point types. You cannot wire a `source` (lang-app) directly to types in other languages that have their own entry points:

| Language | Entry point type | Notes |
|---|---|---|
| lang-app | `source` | General-purpose entry point |
| lang-supabase | `realtime`, `auth-hook` | For database change events and auth lifecycle |
| lang-ai | `chat-input` | For chat message entry. **Cannot wire `source` → `agent`** — use `chat-input` → `agent` |

For cross-language flows that start from a lang-app source, wire `source → <target-language-type>`. But for AI flows, the entry point must be `chat-input` (not `source`), because `chat-input` is the only type that connects to `agent`.

For cross-flows defined in `app.yaml`, pieces are wired in the `cross-flows` section:

```yaml
cross-flows:
  - name: search-flow
    connections:
      - from: search-input
        to: load-messages
      - from: load-messages
        to: show-results
```

### 4.5 Adding error paths

Error wires route failures to handler pieces instead of crashing the flow:

```bash
# Add an error handler
vict add-piece log-error function --does "Log errors" --handler log-error

# Wire as an error path (--error flag)
vict add-wire run-search log-error --error

# Create the handler file
# handlers/log-error.ts:
#   export default async function(input, ctx) {
#     console.error(`Error in ${input.pieceId}: ${input.error}`);
#     return { logged: true };
#   }
```

Error wires use `--error` (or `error: true` in YAML). The error signal has the shape:

```json
{
  "pieceId": "run-search",
  "error": "API returned 500",
  "payload": { "query": "hello" },
  "timestamp": "2026-05-29T10:30:00.000Z"
}
```

Not every piece needs an error wire. Without one, the flow stops on error. With one, the error signal flows to the error handler instead.

**When to add error wires:**
- Types with `sideEffects: full` — they touch external systems that can fail
- Types with `sideEffects: internal-only` — optional, they rarely fail
- Types with `sideEffects: none` — usually unnecessary, they're pure transforms

**Offline mode limitation:** When Supabase credentials are not configured (offline mode), queries and mutations always return mock data (`data: [], count: 0` for queries, `status: 201` for mutations). Errors cannot be triggered in offline mode. To test error wires, you need real Supabase credentials configured in `.env`.

**Missing handler behavior:** When a function references a handler that doesn't exist (no matching file in `handlers/`), the function **passes the payload through unchanged** — it does NOT trigger the error wire. This is intentional graceful handling. To trigger actual errors for testing error wires, use behaviors that can fail naturally:
- `call` behavior with an unreachable URL → triggers error wire
- `write` behavior referencing a non-existent store → triggers error wire
- Custom handler that throws an exception → triggers error wire

---

## Section 5: Testing and Debugging

### 5.1 Testing pieces in isolation

`vict test` runs one processor with no side effects (when `sideEffects: none`). No wire routing. No downstream processing. Pure evaluation.

```bash
# Test a source
vict test search-input --payload '{"query":"hello"}'

# Test a function
vict test run-search --payload '{"query":"hello"}'

# Test a query (note: sideEffects: full — may hit real database)
vict test load-messages --payload '{"table":"messages"}'
```

The test result shows:
- `output` — what the processor returned
- `targets` — where data would flow (edges and payloads)
- `contract` — whether output matched the declared contract
- `sideEffects` — the safety level (none, internal-only, full)
- `error` — any error message

**Warning:** Pieces with `sideEffects: full` still execute real operations during testing. A `mutation` test will write to the database. A `storage` test will upload files. Check `sideEffects` before testing carelessly.

**Mutations and non-column payload fields:** When a mutation receives a payload with fields that are not table columns (e.g., `taskId` when the column is `id`), Supabase returns an error. Use the `fields` property on the mutation to explicitly list which fields to include in the write. Only listed fields are sent to Supabase:

```yaml
- id: update-status
  type: mutation
  does: Update task status
  table: tasks
  op: update
  fields:                    # Only send these fields to Supabase
    - status
  filter:
    id: "{{payload.id}}"
```

If you also need to rename fields (e.g., `taskId` → `id`), add a function handler before the mutation that transforms the payload shape.

### 5.2 Running the full flow

`vict execute` runs the entire graph from an entry point:

```bash
# Execute from a source
vict execute search-input --payload '{"query":"hello"}'

# Execute from any piece
vict execute run-search --payload '{"query":"hello"}'
```

The execution result shows:
- `success` — whether the flow completed without errors
- `suspended` — whether a gate suspended the flow
- `events` — all engine events from the execution
- `errors` — any error messages
- `duration` — total execution time in milliseconds

### 5.3 Checking store data

`vict stores` shows the current contents of all data stores:

```bash
vict stores
```

This displays a map of store IDs to their current data. Store data persists across live edits and graph resets — only a server restart clears stores.

`vict state` shows the full app state including pieces, stores, events, and more:

```bash
vict state
```

### 5.4 Reading the event log

The event log records all engine events since boot (or since last clear):

```bash
# Read the event log
vict event-log

# Clear before testing for a clean trace
vict clear-log

# Then execute
vict execute search-input --payload '{"query":"hello"}'

# Read the clean trace
vict event-log
```

The event log shows data flowing through each piece — what arrived, what was produced, what was delivered. This is the primary debugging tool.

### 5.5 Debugging with trace

`vict trace` shows the graph neighborhood of a piece — all incoming and outgoing wires:

```bash
vict trace run-search
```

The trace shows:
- `receivesFrom` — which pieces send data to this one
- `flowsTo` — which pieces this one sends data to
- `contains` — if this is a composition, what's inside
- `storeState` — if this is a store, what's in it

Use trace to verify your wiring is correct before executing.

### 5.6 Diagnosing with heal

`vict diagnose` analyzes a broken piece and suggests fixes:

```bash
# Diagnose a piece that's failing
vict diagnose broken-piece

# Apply the fix
vict heal --diagnosis '{"pieceId":"broken-piece","symptoms":[...],"rootCause":"...","fix":{...},"confidence":"high"}'
```

The healer checks for common issues: missing handlers, contract mismatches, dead letters, stuck gates, join timeouts.

### 5.7 The test → fix → retest loop

1. **Clear** the event log: `vict clear-log`
2. **Execute** the flow: `vict execute <source> --payload '{...}'`
3. **Read** the event log: `vict event-log`
4. **Trace** the failing piece: `vict trace <id>`
5. **Diagnose** if needed: `vict diagnose <id>`
6. **Fix** the issue (edit handler, add wire, fix property)
7. **Test** in isolation: `vict test <id> --payload '{...}'`
8. **Repeat** from step 1

---

## Section 6: Iterating

### 6.1 Live editing

The running graph supports live edits without restart:

```bash
# Add pieces and wires
vict add-piece new-fn function --does "New processing step"
vict add-wire run-search new-fn --carries data
vict add-wire new-fn show-results --carries data

# Remove pieces (cascade removes connected wires)
vict remove-piece old-fn --cascade

# Remove a specific wire
vict remove-wire run-search old-output

# Reset the entire graph to empty
vict reset
```

Live edits are atomic: if a batch edit has any error, nothing changes.

### 6.2 State preservation

Edits preserve state:
- **Stores** keep their data when pieces are added/removed
- **Gates** stay suspended until resumed or timed out
- **Join collections** continue collecting after edits

`vict reset` removes all pieces and wires but **preserves store data**. Store contents survive across resets. This is intentional — store data represents accumulated state that may be expensive to regenerate. To fully clear everything, restart the server (which reboots from blueprints with empty stores).

### 6.3 When to edit blueprints vs live-edit

**Live-edit** (via `vict add-piece`, `vict add-wire`) when:
- You're iterating on a running app
- You want immediate feedback
- The change is small (add a piece, change a wire)

**Edit blueprints** (edit the YAML files) when:
- You're making structural changes
- You need to add cross-connections or cross-flows
- You want the changes persisted across restarts
- You need to declare effects or update configuration

After editing a blueprint, restart the server. After editing a handler file, restart the server (handlers are discovered at boot).

### 6.4 Adding new flows to an existing app

1. **Add pieces** for the new flow via `vict add-piece`
2. **Wire** the new pieces to existing ones via `vict add-wire`
3. **Test** the new flow from its entry point
4. **Update the blueprint YAML** to persist the changes (optional — live edits persist in memory until restart)

For multi-language flows:
1. Add `cross-connections` to `app.yaml` if the new type pair isn't already declared
2. Add `cross-flows` for the new wires
3. Restart the server

### 6.5 Adding new languages to an existing app

1. **Install** the language package: `npm install @vict/lang-newlanguage`
2. **Add** a grammar entry to `app.yaml` under `grammars:`
3. **Add** a blueprint entry under `blueprints:`
4. **Add** cross-connections if the new language connects to existing ones
5. **Restart** the server

---

## Section 7: Real Examples

These examples illustrate the consumption process — the *steps* are universal, but the specific languages and types are just illustrations. When building with new languages, follow the same process: discover → plan → initialize → build → test → iterate.

### 7.1 Single-language app: Data pipeline (illustrated with lang-app)

**Goal:** Build a pipeline that takes user input, transforms it, and displays results.

**Step 1: Discover**

```bash
vict language ara-app --format compact
# Shows 8 types: source, function, sink, store, external, fan, gate, join
# With 7 behaviors: map, call, write, route, pick, default, template
```

**Step 2: Plan**

```
User enters text → Transform to uppercase → Display result
       source    →       function (map)    →      sink
```

Single language. No playbook needed (simple pipeline).

**Step 3: Initialize**

```bash
vict init text-transformer --languages app
cd text-transformer
npm install
```

**Step 4: Build**

```bash
# Start server
npx tsx ../runtime/src/cli.ts . --port=4321 &

# Build the graph
vict add-piece text-input source --does "Text input" --kind text --field text
vict add-piece to-upper function --does "Convert to uppercase" --behavior '{"type":"map","result":"text"}'
vict add-piece show-result sink --does "Show result" --format single --display result

# Wire
vict add-wire text-input to-upper --carries data
vict add-wire to-upper show-result --carries data

# Test
vict test text-input --payload '{"text":"hello world"}'
vict execute text-input --payload '{"text":"hello world"}'
```

**Step 5: Debug**

```bash
# If output isn't right, trace the flow
vict trace to-upper
vict clear-log
vict execute text-input --payload '{"text":"hello"}'
vict event-log
```

**Step 6: Iterate**

```bash
# Add error handling
vict add-piece handle-error function --does "Handle errors" --handler log-error
vict add-wire to-upper handle-error --error

# Create handler
cat > handlers/log-error.ts << 'EOF'
export default async function(input: any, ctx: any) {
  console.error(`Error: ${input.error}`);
  return { logged: true };
}
EOF

# Restart server to load handler, then test
```

### 7.2 Multi-language app: Messaging (illustrated with lang-app + lang-supabase)

**Goal:** Build a real-time messaging app that stores messages in Supabase and displays them.

**Step 1: Discover**

```bash
vict languages
# ara-app: 8 types
# supabase: 5 types

vict language supabase --format compact
# Shows: query, mutation, realtime, auth-hook, storage
# With contracts: query-result, mutation-result, realtime-event, auth-event, storage-result
```

**Step 2: Plan**

```
Two flows:

Flow 1 (Send message):
  User types message → Insert into Supabase → Update message list
  source (text)      → mutation (insert)     → query (select)

Flow 2 (Real-time updates):
  New message arrives → Fetch full record → Update display
  realtime (INSERT)   → query (select)     → sink (list)

Cross-connections needed:
  - app.source → supabase.mutation
  - supabase.query → app.sink
  - supabase.realtime → supabase.query
```

**Step 3: Initialize**

```bash
vict init chat-app --languages app,supabase
cd chat-app

# Fill in Supabase credentials
cp .env.example .env
# Edit .env:
#   SUPABASE_URL=https://your-project.supabase.co
#   SUPABASE_ANON_KEY=your-anon-key

npm install
```

**Step 4: Edit app.yaml for cross-connections**

```yaml
# app.yaml — add cross-connections
cross-connections:
  - from: app.source
    to: supabase.mutation
  - from: supabase.query
    to: app.sink
  - from: supabase.realtime
    to: supabase.query
  - from: app.source
    to: supabase.query
  - from: supabase.mutation
    to: supabase.query
```

**Step 5: Build**

```bash
# Start server
npx tsx ../runtime/src/cli.ts . --port=4321 &

# Flow 1: Send message
vict add-piece send-message source --does "Send message" --kind text --field text
vict add-piece insert-message mutation --does "Insert message" --property table=messages --property op=insert

# Flow 2: Real-time updates
vict add-piece new-message realtime --does "New message event" --property table=messages --property event=INSERT

# Shared: Load messages
vict add-piece load-messages query --does "Load messages" --property table=messages --property select="id, text, created_at" --property order="created_at.asc"

# Display
vict add-piece show-messages sink --does "Show messages" --format list --display "text, created_at"

# Wire Flow 1: send → insert → reload
vict add-wire send-message insert-message --carries data
vict add-wire insert-message load-messages --carries data

# Wire Flow 2: realtime → load → display
vict add-wire new-message load-messages --on INSERT --carries realtime-event

# Wire: load → display
vict add-wire load-messages show-messages --carries query-result

# Add error handling
vict add-piece handle-db-error function --does "Handle database errors" --handler db-error-handler
vict add-wire insert-message handle-db-error --error
vict add-wire load-messages handle-db-error --error
```

**Persisting to blueprints:** The live-edited pieces above can be persisted by editing the blueprint YAML files. Each language's pieces go in their own blueprint file; cross-language wires go in `app.yaml` under `cross-flows:`. Here's how the persisted version would look:

```yaml
# blueprint.yaml (lang-app pieces)
pieces:
  - id: send-message
    type: source
    does: Send message
    kind: text
    field: text
  - id: show-messages
    type: sink
    does: Show messages
    format: list
    display: "text, created_at"
  - id: handle-db-error
    type: function
    does: Handle database errors
    handler: db-error-handler

flows: []  # no within-app wires in this example
```

```yaml
# blueprint-supabase.yaml
pieces:
  - id: insert-message
    type: mutation
    does: Insert message
    table: messages
    op: insert
  - id: new-message
    type: realtime
    does: New message event
    table: messages
    event: INSERT
  - id: load-messages
    type: query
    does: Load messages
    table: messages
    select: "id, text, created_at"
    order: created_at.asc

flows: []  # no within-supabase wires in this example
```

```yaml
# app.yaml — cross-flows connect pieces across languages
cross-flows:
  - name: send-message-flow
    connections:
      - from: send-message
        to: insert-message
      - from: insert-message
        to: load-messages
      - from: load-messages
        to: show-messages
        carries: query-result
      - from: insert-message
        to: handle-db-error
        error: true
      - from: load-messages
        to: handle-db-error
        error: true
  - name: realtime-flow
    connections:
      - from: new-message
        to: load-messages
        on: INSERT
      - from: load-messages
        to: show-messages
        carries: query-result
```

**Step 6: Test and debug**

```bash
# Test each piece
vict clear-log
vict test send-message --payload '{"text":"Hello world"}'
vict test insert-message --payload '{"text":"Hello world","table":"messages"}'

# Execute full flow
vict execute send-message --payload '{"text":"Hello world"}'

# Check results
vict event-log
vict stores

# Diagnose if something fails
vict diagnose insert-message
```

**Step 7: Iterate**

```bash
# Add user auth integration
vict add-piece on-sign-in auth-hook --does "On sign in" --property event=SIGNED_IN
vict add-piece load-initial query --does "Load initial messages on auth" --property table=messages --property select="id, text, created_at" --property order="created_at.desc" --property limit=50

# Wire: auth → load initial messages → display
# (requires cross-connection: supabase.auth-hook → supabase.query)
# Edit app.yaml to add the cross-connection, then restart

vict add-wire on-sign-in load-initial --on SIGNED_IN
vict add-wire load-initial show-messages --carries query-result
```

### 7.3 AI chat flow (illustrated with lang-ai)

**Goal:** Build an AI chat flow that takes user input and returns AI responses.

**Key constraint:** AI flows use `chat-input` as the entry point, not `source`. The `chat-input` type connects only to `agent`.

**Grammar note:** The `agent` type connects to `chat-store` within lang-ai. To display AI output in an app sink, you need a cross-connection from `ai.agent` to `app.sink`. Alternatively, end the flow at `chat-store` (which persists conversation history) and display from there.

```bash
# Initialize with AI language
vict init my-chat --languages app,ai
cd my-chat
npm install

# Edit app.yaml to add cross-connections for ai → app:
# cross-connections:
#   - from: ai.agent
#     to: app.sink

# Start server
npx tsx ../runtime/src/cli.ts . --port=4321 &

# Build the AI flow
vict add-piece user-msg chat-input --does "User message" --kind text
vict add-piece ai-reply agent --does "AI assistant"
vict add-piece chat-history chat-store --does "Conversation history" --property persist=session
vict add-piece show-reply sink --does "Show AI reply" --format single --display text

# Wire: chat-input → agent → chat-store (within lang-ai)
vict add-wire user-msg ai-reply --carries data
vict add-wire ai-reply chat-history --carries data

# Wire: agent → sink (cross-language, requires ai.agent → app.sink cross-connection)
vict add-wire ai-reply show-reply --carries data

# Test
vict execute user-msg --payload '{"text":"Hello!"}'
```

**Persisting to blueprints:** The AI flow can be split between the AI blueprint and cross-flows:

```yaml
# blueprint-ai.yaml (within-language AI pieces and flows)
pieces:
  - id: user-msg
    type: chat-input
    does: User message
    kind: text
  - id: ai-reply
    type: agent
    does: AI assistant
  - id: chat-history
    type: chat-store
    does: Conversation history
    persist: session

flows:
  - name: ai-chat-flow
    does: AI chat pipeline
    connections:
      - from: user-msg
        to: ai-reply
      - from: ai-reply
        to: chat-history
```

```yaml
# app.yaml — cross-flow for agent → sink (cross-language)
cross-flows:
  - name: ai-display-flow
    connections:
      - from: ai-reply
        to: show-reply
        carries: data
```

**AI offline mode:** When the Pi SDK is not installed or `offline: true` is set in config, the server may print a warning at boot. The exact message varies — it may say "PiService running in offline mode" or show an error like "The 'path' argument must be of type string." Both indicate the same thing: AI is not available. This is cosmetic and does not affect app functionality.

The agent processor returns a result with a non-null `error` field:

```json
{
  "role": "assistant",
  "text": "",
  "messages": [],
  "error": "PiService not booted — call boot() first",
  "timestamp": 1780058561683,
  "inputText": "Hello!"
}
```

This is **not a flow failure** — the execution succeeds (`success: true`). The error field indicates the AI didn't produce a response, but the flow completed normally. The error message explains why no AI response was generated. To get real AI responses, install the Pi SDK and configure API keys.

### 7.4 How to apply this process to new languages

The examples above use current production languages, but the process is the same for any language:

1. **Discover** — `vict languages --available` → `vict language <id>` → understand types, connections, guide
2. **Plan** — decompose your need into flows, map to types, check cross-connections
3. **Initialize** — `vict init <name> --languages <list>` → fill `.env`, configure `app.yaml`
4. **Build** — use playbooks (`vict playbooks`) or build from scratch (`vict add-piece`)
5. **Test** — `vict test` per piece, `vict execute` per flow, `vict event-log` for debugging
6. **Iterate** — live edits, blueprint persistence, add new flows and languages

New languages follow the same standard (spec 14). They provide the same surface: types, connections, contracts, guide, setup. The commands don't change. Only the type names and domain concepts change.

### 7.5 Key takeaways

1. **Always start with `vict brief` or `vict language <id>`** — understand what's available before building
2. **Use playbooks when they fit** — they encode common patterns and prevent mistakes
3. **Build incrementally** — add one piece, wire it, test it, then move on
4. **Test with `vict test` before `vict execute`** — catch errors early
5. **Use the event log for debugging** — `vict clear-log` → `vict execute` → `vict event-log`
6. **Cross-language wires need `cross-connections` in app.yaml** — discover valid pairs via `vict language <id>` crossConnections
7. **Handler changes require a server restart** — behavior changes are immediate
8. **Error wires prevent silent failures** — add them for types with `sideEffects: full`
9. **Check per-language entry points** — each language has its own entry types (e.g., `source` for lang-app, `chat-input` for lang-ai)
10. **Use `--condition` (or `--on`) for conditional wires** — routes events by type (INSERT, SIGNED_IN, etc.)
11. **Behavior fields go flat in `--behavior` JSON** — no `fields` or `mapping` wrapper needed
12. **The process is the same regardless of how many languages exist** — discover, plan, initialize, build, test, iterate

---

## Quick Reference

### Command cheat sheet

| What | Command |
|---|---|
| Discover languages | `vict languages` |
| Language detail | `vict language <id>` |
| Scaffold project | `vict init <name> --languages <list>` |
| Browse playbooks | `vict playbooks` |
| Read playbook | `vict playbook <name>` |
| Add a piece | `vict add-piece <id> <type> [--does <desc>] [--property key=value]` |
| Add a wire | `vict add-wire <from> <to> [--carries <name>] [--error] [--condition <val>] [--on <val>]` |
| Remove a piece | `vict remove-piece <id> [--cascade]` |
| Remove a wire | `vict remove-wire <from> <to>` |
| Test a piece | `vict test <id> [--payload <json>]` |
| Run a flow | `vict execute <id> [--payload <json>]` |
| Build from playbook | `vict build-plan --plan <json>` |
| Trace graph | `vict trace <id>` |
| Event log | `vict event-log` |
| Clear event log | `vict clear-log` |
| Diagnose issue | `vict diagnose <id>` |
| Apply fix | `vict heal --diagnosis <json>` |
| Reset graph | `vict reset` |
| Show store data | `vict stores` |
| Show full state | `vict state` |
| Show pieces | `vict pieces` |
| Show graph as YAML | `vict graph` |
| Validate grammar | `vict language-validate --yaml <yaml-content>` |
| Validate blueprint | `vict check --yaml <yaml-content>` |

### Cross-reference to other specs

| Topic | Spec |
|---|---|
| Framework principles | `docs/spec/02-principles.md` |
| Language standard (what to expect from languages) | `docs/spec/14-language-standard.md` |
| Language creation (how languages are built) | `docs/spec/11-language-creation.md` |
| Playbook creation (how playbooks are built) | `docs/spec/13-playbook-creation.md` |
| Playbook model (how playbooks work) | `docs/spec/09-playbook.md` |
| Evaluation methodology | `docs/spec/12-evaluation-loop.md` |

---

## Document History

## Section 8: Frontend Integration

Vict apps run on the backend via the runtime CLI server. To build a human-facing UI, you use `@vict/kit-svelte` — an adapter that connects the browser to the running Vict server and translates framework output (layout trees, store data) into SvelteKit + dockview panels.

### 8.1 What kit-svelte does

`@vict/kit-svelte` is an **adapter** (rules 22–24 from principles). It:

- **Connects** to a running Vict HTTP server (not in-process boot — the engine runs in Node.js)
- **Resolves** layout screens into dockview grid JSON (flex sizing, collapse, overlays)
- **Subscribes** to store changes via polling (SSE/WebSocket can be added later)
- **Routes** panels by area properties (tab-bar → TabbedPanel, sticky → BarPanel, default → ItemPanel)
- **Renders** items (headings, separators, sinks, overlay triggers) into Svelte components

The framework works correctly without kit-svelte installed. The adapter is optional.

### 8.2 The two-server architecture

A Vict + kit-svelte app runs **two processes**:

1. **Vict CLI server** — boots grammars, runs the engine, serves HTTP
   ```bash
   npx tsx runtime/src/cli.ts ./my-app --port=4321
   ```

2. **SvelteKit dev server** — renders the UI in the browser, connects to Vict via HTTP
   ```bash
   cd my-app && npm run dev
   ```

Why two servers? The Vict engine creates grammar instances (functions, closures) and uses `process.env` and the filesystem. These don't exist in the browser and can't survive SvelteKit's server→client JSON serialization. So the engine runs in Node.js and serves its state over HTTP.

### 8.3 Package setup

```bash
npm install @vict/kit-svelte dockview-core
```

kit-svelte depends on `@vict/lang-space` (for Renderer and LayoutEngine). It does NOT boot the engine — it connects to one that's already running.

### 8.4 The complete app wiring

**Client-side (`+page.svelte`)** — connects to Vict server, fetches layout automatically:

```svelte
<script>
  import { onMount } from 'svelte';

  let container;
  let error = $state('');
  let connected = $state(false);

  onMount(async () => {
    try {
      const { connectVict, createAdapter } = await import('@vict/kit-svelte');
      const { createGridview } = await import('dockview-core');

      const app = await connectVict({ serverUrl: 'http://localhost:4321' });
      const { renderer, engine, screens, execute, subscribe } = app;

      let stores = {};
      subscribe((updated) => { stores = updated; });

      const gridApi = createGridview(container, { components: { item: 'item', tabbed: 'tabbed', bar: 'bar' } });
      const adapter = createAdapter({
        gridApi, engine, renderer, screens,
        initialScreen: screens[0]?.id ?? 'main',
        getStoreData: () => stores,
        inject: (id, payload) => execute(id, payload),
      });
      adapter.start();
      connected = true;
    } catch (e) {
      error = e.message;
    }
  });
</script>

<div bind:this={container} style="width:100%;height:100vh"></div>
```

The `connectVict()` function fetches `/layout` from the Vict server to get parsed screens, then `/state` for initial data. No `+page.server.ts` or `+page.ts` needed — all imports are dynamic inside `onMount`.

### 8.5 The layout.yaml format

Layout YAML defines screens with containers, areas, and overlays. Each area maps to a dockview panel:

```yaml
app:
  name: my-app

screens:
  - id: main
    does: Main screen
    root:
      direction: row
      children:
        - area: sidebar
          width: 280
          collapsible: true
          items:
            - type: heading
              text: Navigation
            - type: separator
            - type: sink
              id: nav-list
        - area: content
          flex: 1
          items:
            - type: sink
              id: main-content
    overlays:
      - id: settings
        anchor: right
        width: 360
        items:
          - type: heading
            text: Settings
```

**Area properties drive panel behavior:**

| Area has... | Panel type | Component |
|---|---|---|
| `tab-bar` items | Tabbed | TabbedPanel |
| `sticky: 'top'` or `'bottom'` | Bar | BarPanel |
| Fixed `height`, no width/flex | Bar | BarPanel |
| Otherwise | Item | ItemPanel |

**Panel rendering brings items to life.** The kit-svelte panels (ItemPanel, TabbedPanel, BarPanel) render each item type with appropriate UI: headings as uppercase labels, separators as dividers, sinks with live data from stores, input bars with text fields, overlay triggers as buttons. Overlays slide in with backdrop and close button. For custom UI (charts, streaming responses, rich editors), pass a `renderItem` override to panels:

To build a production UI, you would:
1. Create custom Svelte components for different item kinds (sink, heading, overlay-trigger)
2. Register them in your `+page.svelte` when creating the dockview grid
3. Pass a `renderItem` override to the adapter or panel that maps item kinds to your components

**Area properties drive panel behavior:**

| Area has... | Panel type | Component |
|---|---|---|
| `tab-bar` items | Tabbed | TabbedPanel |
| `sticky: 'top'` or `'bottom'` | Bar | BarPanel |
| Fixed `height`, no width/flex | Bar | BarPanel |
| Otherwise | Item | ItemPanel |

### 8.6 Store subscription

Stores update reactively. `connectVict()` provides a `subscribe()` method that polls the Vict server's `/state` endpoint at regular intervals. When a store piece is written to (via `write` behavior or direct state manager access), the next poll picks up the change:

```typescript
subscribe((stores) => {
  // stores = { 'my-store': [...updatedData], ... }
  // Trigger Svelte reactivity here
});
```

Sinks with a `source` property automatically read from the matching store.

Polling is the simplest approach. SSE or WebSocket can be added later as an optimization — the `VictConnector` class is designed to be extended.

### 8.7 Custom rendering

The shared item renderer handles standard items (headings, separators, sinks). For custom UI (charts, streaming responses, rich editors), pass a `renderItem` override to panels:

```typescript
import type { RenderItemOverride } from '@vict/kit-svelte';

const overrides: RenderItemOverride[] = [
  {
    kind: 'sink',
    render: (item, ctx) => {
      if (item.pieceId === 'my-chart') {
        return { component: TradingViewChart, props: { data: ctx.getStoreData()['chart-data'] } };
      }
      return null; // Fall through to default
    },
  },
];
```

**Panel components render real UI.** The built-in panels (ItemPanel, TabbedPanel, BarPanel) render headings, separators, live data from stores, input bars, and overlay triggers. For apps that need rich UI beyond the built-in rendering (charts, streaming responses, code editors), pass a `renderItem` override to customize how items display:

### 8.8 What kit-svelte does NOT do

- It does NOT boot the engine (the Vict CLI server does that)
- It does NOT implement engine contracts (Validator, Processor, Editor)
- It does NOT process nodes or validate types
- It does NOT create grammar instances or parse YAML in the browser
- It does NOT create types the framework must understand
- The framework is the source of truth — kit-svelte's state always re-syncs from the server

### 8.9 Scaffold with --adapter

The `vict init` command can generate the full frontend scaffold automatically:

```bash
# Backend + frontend in one command
vict init my-app --languages app,supabase,space --adapter kit-svelte
```

This does everything the normal scaffold does, plus:

1. **Validates the adapter condition** — `kit-svelte` requires `space` in `--languages`. If you run `--languages app --adapter kit-svelte`, it errors with a message explaining the requirement.

2. **Copies template files** — SvelteKit boilerplate (svelte.config.js, vite.config.ts, app.html, app.css, +page.svelte). No +page.server.ts or +page.ts needed — connectVict fetches layout data from the Vict server via /layout.

3. **Adds dependencies** — dockview-core, @sveltejs/kit, and @vict/kit-svelte are added to package.json.

4. **Updates next steps** — `npm run dev` instead of `npx tsx ../runtime/src/cli.ts`.

Multiple adapters can be specified with comma separation: `--adapter kit-svelte,adapter-electron`. Each is validated independently.

Without `--adapter`, the scaffold generates only backend files — exactly as before.

---

## Document History

- **v2.3** (2026-05-30) — Phase 26D: Added /layout endpoint, removed SSR workaround (no +page.server.ts or +page.ts). connectVict now fetches screens from /layout instead of requiring client-side YAML parsing. Panel rendering upgraded from text descriptors to real UI (data binding, input bars, overlays).
- **v2.1** (2026-05-30) — Phase 25: added --adapter scaffold flow documentation (Section 8.9).
- **v2.0** (2026-05-30) — Phase 25: added Section 8 (Frontend Integration) with kit-svelte adapter documentation.
- **v1.5** (2026-05-30) — Scaling update: replaced hardcoded language table (Section 1.1) with discovery process using `vict languages --available`, replaced hardcoded cross-connection tables (Section 2.5) with a discovery method using `vict language <id>` crossConnections, reframed examples (Section 7) as process illustrations instead of frozen references, added Section 7.4 "How to apply this process to new languages", generalized key takeaways for any language count.
- **v1.4** (2026-05-29) — Phase 23 fix round 2: clarified CLI vs YAML for behavior expressions (expressions like `+` and bare words only work in YAML, not `--behavior` JSON flag) (Section 4.2), added `source → sink` wiring constraint note (Section 2.2), improved AI offline boot message documentation (Section 7.3), fixed lang-ai boot warning to show cleaner message.
- **v1.3** (2026-05-29) — Phase 23 fix round: fixed CLI behavior normalization for `pick` and other array-typed behavior fields (CLI now always normalizes to `{type, fields}` format), added `env` mappings to lang-ai grammar.yaml setup.config (`.env.example` now uses `VICT_AI_MODEL` etc.), added `npm start` as recommended server start method with ERR_MODULE_NOT_FOUND troubleshooting (Section 0), clarified behavior syntax for `pick.fields` and array-typed fields (Section 4.2), added live-edit memory-only warning (Section 4.3), documented missing handler passthrough behavior (Section 4.5), added `vict stores` and `vict state` to debugging section and cheat sheet (Section 5, Quick Reference).
- **v1.2** (2026-05-29) — Phase 23 fixes: fixed `build-plan` behavior handling (flat format now preserved), added cross-connection reference tables (Section 2.5), added blueprint flow format documentation with correct structured syntax (Section 3.3), added within-language vs cross-language flow clarification, fixed AI chat example to show `agent → chat-store` as within-language wire and `agent → sink` as cross-language wire with cross-connection (Section 7.3), added server path troubleshooting (Section 0), fixed `vict reset` state preservation description (Section 6.2), fixed `--condition` to `--on` in examples, added blueprint persistence examples for messaging and AI flows.
- **v1.1** (2026-05-29) — Phase 23 fixes: added CLI invocation section (Section 0), fixed behavior syntax (flat format, no `fields` wrapper), added `--condition`/`--on` wire flag documentation, documented AI `chat-input` entry point constraint, added AI offline mode behavior, added offline error handling limitation, added per-language entry point table, added Section 7.3 AI chat example.
- **v1.0** (2026-05-29) — Initial version. Mirrors spec 11 in depth and structure. Covers all 7 sections with real commands and real language capabilities.
