# Phase 17 — Lang-Supabase Handoff

**Purpose:** Everything a fresh session needs to implement `@vict/lang-supabase` without re-deriving any decisions. Read this file, then start building.

---

## Required Reading (4 files, in order)

1. **This file** — the full spec, plan, and rules
2. **`docs/ref/supabase-js-api.md`** — live-fetched Supabase JS v2 API reference (384 lines)
3. **`AGENTS.md`** — project rules, architecture, dependency graph
4. **`docs/spec/11-language-creation.md`** — the language creation guide

---

## HARD RULES

1. **Do NOT read source code** in `engine/`, `grammar/src/`, `lang-app/src/`, `lang-ai/src/`, `lang-space/src/`, or `runtime/src/`. If you must, that's a gap to document.
2. **Do NOT guess.** Every design decision is documented below or in the API reference. If something is missing, document it as a gap.
3. **Dependencies: only `@vict/engine` and `@vict/grammar`.** Never import `@vict/runtime` or other language modules.
4. **Read grammar.yaml files** from existing languages — they're data, not code. Use for format reference only.

---

## Language Identity

| Field | Value |
|---|---|
| Grammar name | `supabase` |
| Package | `@vict/lang-supabase` |
| Description | Supabase data layer — queries, mutations, realtime subscriptions, auth hooks, and storage operations |
| Domain | Database + Auth + Realtime + Storage (Supabase ecosystem) |
| Type count | 5 |

---

## Why These 5 Types

Each type represents a **distinct Supabase API surface** with different data shape, lifecycle, or delivery pattern:

| Type | Why it's distinct |
|---|---|
| `query` | Reads data. Transformation: select + filter + shape results. Always produces `query-result`. |
| `mutation` | Writes data. Transformation: insert/update/delete/upsert with conflict handling. Always produces `mutation-result`. |
| `realtime` | Entry point for push events. Lifecycle: long-lived listener that fires per-change. Not triggered by other pieces — external events inject data into it. |
| `auth-hook` | Entry point for auth transitions. Lifecycle: fires on sign-in/sign-out/token events. Distinct from realtime because auth events carry user/session objects, not table rows. |
| `storage` | Binary file operations. Transformation: upload/download/list/signed URLs. Distinct from mutation because it operates on files/buckets, not table rows. |

**Rejected types and why:**

| Rejected | Reason |
|---|---|
| `rpc` | Supabase Edge Functions are HTTP calls. Use ara-app's `call` behavior or `external` type. |
| `transaction` | Supabase supports them via RPC, not PostgREST. Future enhancement. |
| `migration` | Schema changes happen at deploy time, not at runtime. |
| `trigger` | Database triggers emit realtime events — `realtime` already captures these. |

**Why not merge query + mutation into one `operation` type?**
Read and write have fundamentally different semantics: queries are idempotent and cacheable; mutations have side effects and conflict resolution. Conflating them hides this from agents.

**Why not merge realtime + auth-hook?**
Auth events carry `{event, user, session}` — realtime events carry `{event, table, new, old, schema}`. Different shapes, different contracts, different consumers. The guide says: "If two types differ only in configuration, they should be one type with properties." These differ in data shape AND lifecycle AND contract.

---

## Types — Full Spec

### 1. `query`

**Description:** Read data from a Supabase table. Applies select, filter, order, and pagination to shape results.

**Role:** Processing — receives data, produces `query-result`.

**Delivery:** Sequential.

**Properties:**

| Property | Type | Required | Description |
|---|---|---|---|
| `table` | string | YES | Table or view name. Supports `{{payload.field}}` templates. |
| `select` | string | no | Columns to return (e.g., `"id, name, profiles(email)"`). Default: `*` |
| `filter` | object | no | Filter conditions. Keys are column names, values support operators and `{{payload.field}}` templates. See Filter Format section. |
| `order` | string | no | Sort: `"column.asc"` or `"column.desc.nullsfirst"`. Comma-separated for multiple. |
| `limit` | number | no | Maximum rows to return. |
| `offset` | number | no | Pagination offset. Maps to `.range(offset, offset + limit - 1)`. |
| `single` | boolean | no | Return single object. Uses `.maybeSingle()`. |

**Filter format** (for the `filter` property in grammar.yaml and processor logic):

The `filter` property is an object where keys are column names and values can be:

| Syntax | Maps to | Example |
|---|---|---|
| `"value"` | `.eq(col, val)` | `{ status: "active" }` |
| `{ gt: val }` | `.gt(col, val)` | `{ age: { gt: 18 } }` |
| `{ gte: val }` | `.gte(col, val)` | |
| `{ lt: val }` | `.lt(col, val)` | |
| `{ lte: val }` | `.lte(col, val)` | |
| `{ neq: val }` | `.neq(col, val)` | |
| `{ like: pat }` | `.like(col, pat)` | `{ name: { like: "%bob%" } }` |
| `{ ilike: pat }` | `.ilike(col, pat)` | |
| `{ is: val }` | `.is(col, val)` | `{ deleted_at: { is: null } }` |
| `{ in: [vals] }` | `.in(col, vals)` | `{ id: { in: [1, 2, 3] } }` |
| `{ contains: val }` | `.contains(col, val)` | `{ tags: { contains: ["urgent"] } }` |
| `{ containedBy: val }` | `.containedBy(col, val)` | |
| `{ overlaps: val }` | `.overlaps(col, val)` | |
| `{ textSearch: query }` | `.textSearch(col, query, options?)` | `{ content: { textSearch: "'quick'" } }` |
| `{ fts: query }` | `.textSearch(col, query)` | Shorthand for textSearch |
| `{ not: { op, val } }` | `.not(col, op, val)` | `{ name: { not: { op: "is", val: null } } }` |
| `{ rangeGt: val }` | `.rangeGt(col, val)` | Range type filters |
| `{ rangeGte: val }` | `.rangeGte(col, val)` | |
| `{ rangeLt: val }` | `.rangeLt(col, val)` | |
| `{ rangeLte: val }` | `.rangeLte(col, val)` | |
| `{ rangeAdjacent: val }` | `.rangeAdjacent(col, val)` | |

Any string value in filter (including inside operator objects) can use `{{payload.fieldName}}` for dynamic resolution.

**Output — `query-result` contract:**

| Field | Type | Required | Description |
|---|---|---|---|
| `data` | array \| object | YES | Result rows (array) or single object if `single: true`. Empty array if no matches. |
| `count` | number | YES | Total matching rows. `0` if count not requested. |
| `error` | string | no | Error message if query failed. Absent on success. |

**Connects to:** `query`, `mutation`, `storage`

**Processor behavior:**
1. Resolve `table` — interpolate `{{payload.field}}` templates
2. Start query: `client.from(resolvedTable).select(resolvedSelect)`
3. Apply each filter: resolve template values, call corresponding method
4. Apply `order`, `limit`, `offset` if present
5. If `single: true`, call `.maybeSingle()`
6. Execute query
7. Return `{ data, count, error }`
8. Build targets from outgoing edges

---

### 2. `mutation`

**Description:** Write data to a Supabase table. Supports insert, update, delete, and upsert with conflict handling.

**Role:** Processing — receives data, produces `mutation-result`.

**Delivery:** Sequential.

**Properties:**

| Property | Type | Required | Description |
|---|---|---|---|
| `table` | string | YES | Table name. Supports `{{payload.field}}` templates. |
| `op` | string | YES | Operation: `insert`, `update`, `delete`, `upsert`. |
| `filter` | object | no | Required for `update` and `delete`. Same filter format as query. Identifies which rows to modify. |
| `conflict` | string | no | For `upsert`: comma-separated unique column names (ON CONFLICT clause). |
| `returning` | string | no | `representation` (full rows) or `minimal` (count only). Default: `representation`. |

**How data flows:**
- `insert`/`upsert`: incoming **payload IS the row data** (strip internal fields like `__fanIndex` first)
- `update`: payload provides filter values (via templates in `filter`) AND new field values
- `delete`: payload provides filter values only

**Output — `mutation-result` contract:**

| Field | Type | Required | Description |
|---|---|---|---|
| `data` | any | YES | Returned row(s) if `returning: representation`, else `null`. |
| `status` | number | YES | `201` (created), `200` (updated), `204` (deleted). |
| `error` | string | no | Error message if mutation failed. |

**Connects to:** `query`, `mutation`, `storage`

**Processor behavior:**
1. Resolve `table` — interpolate templates
2. Resolve `filter` — interpolate template values from payload
3. Based on `op`:
   - `insert`: `client.from(table).insert(cleanPayload).select()`
   - `update`: `client.from(table).update(payloadFields).match(filterValues).select()`
   - `delete`: `client.from(table).delete().match(filterValues).select()`
   - `upsert`: `client.from(table).upsert(cleanPayload, { onConflict: conflict }).select()`
4. If `returning: minimal`, skip `.select()`
5. Return `{ data, status, error }`

---

### 3. `realtime`

**Description:** Entry point for Supabase real-time change events. Fires when a watched table row changes.

**Role:** Entry point — data enters here. Not triggered by other pieces; receives externally-injected event payloads.

**Delivery:** Sequential (per event).

**Properties:**

| Property | Type | Required | Description |
|---|---|---|---|
| `table` | string | YES | Table to watch for changes. |
| `event` | string | no | Which events to emit: `INSERT`, `UPDATE`, `DELETE`, `*`. Default: `*`. |
| `filter` | string | no | Server-side subscription filter. **NOT the same format as query filter.** Uses PostgREST string format: `"column=eq.value"`. See API reference. |

**CRITICAL: DELETE events are NOT filterable.** This is a Postgres limitation documented at https://supabase.com/docs/guides/realtime/postgres-changes

**How realtime works in Vict:**
The `realtime` processor does NOT manage subscriptions. Subscription lifecycle (connect, listen, reconnect) is handled by the application layer. When a Supabase change event arrives, the app calls `POST /execute` targeting the realtime piece. The processor validates, shapes, and delivers downstream.

The `table`, `event`, `filter` properties are **configuration** for the application layer — it uses them to set up the correct subscription. The processor uses them for event validation and routing.

**Output — `realtime-event` contract:**

| Field | Type | Required | Description |
|---|---|---|---|
| `event` | string | YES | `INSERT`, `UPDATE`, or `DELETE`. |
| `table` | string | YES | Table that changed. |
| `new` | object | no | New row state. Present for INSERT and UPDATE. |
| `old` | object | no | Previous row state. Present for UPDATE and DELETE (only PK unless `REPLICA IDENTITY FULL`). |
| `schema` | string | YES | Database schema (usually `public`). |

**Connects to:** `query`, `mutation`, `storage`

**Edge property `on`:**
Wires from realtime can use `on` to filter by event type:
- `on: INSERT` — only fires on inserts
- `on: UPDATE` — only fires on updates
- `on: DELETE` — only fires on deletes
- No `on` — fires for all events

**Processor behavior:**
1. Validate incoming payload has Supabase realtime event shape
2. If piece's `event` filter is set and doesn't match, skip (return empty targets)
3. Shape payload into `realtime-event` contract
4. Build targets — filter by `edge.properties.on` if set
5. Deliver

---

### 4. `auth-hook`

**Description:** Entry point for Supabase Auth lifecycle events.

**Role:** Entry point — data enters here. Not triggered by other pieces.

**Delivery:** Sequential.

**Properties:**

| Property | Type | Required | Description |
|---|---|---|---|
| `event` | string | no | Which auth events: `INITIAL_SESSION`, `SIGNED_IN`, `SIGNED_OUT`, `TOKEN_REFRESHED`, `USER_UPDATED`, `PASSWORD_RECOVERY`, `MFA_CHALLENGE_VERIFIED`, `*`. Default: `*`. |

**Auth event types (confirmed from live docs):**

| Event | When |
|---|---|
| `INITIAL_SESSION` | Right after client constructed + session loaded |
| `SIGNED_IN` | Session confirmed or re-established (including tab refocus) |
| `SIGNED_OUT` | User signed out |
| `PASSWORD_RECOVERY` | Password recovery flow |
| `TOKEN_REFRESHED` | Token refresh completed |
| `USER_UPDATED` | User object updated |
| `MFA_CHALLENGE_VERIFIED` | MFA challenge verified |

**Output — `auth-event` contract:**

| Field | Type | Required | Description |
|---|---|---|---|
| `event` | string | YES | One of the auth event types above. |
| `user` | object \| null | YES | Supabase user object. `null` on SIGNED_OUT. |
| `session` | object \| null | no | Supabase session object. `null` on SIGNED_OUT. |

**Connects to:** `query`, `mutation`, `storage`

**Edge property `on`:**
- `on: SIGNED_IN`, `on: SIGNED_OUT`, etc.

**Processor behavior:**
1. Validate incoming payload has auth event shape
2. If piece's `event` filter is set and doesn't match, skip
3. Shape into `auth-event` contract
4. Build targets — filter by `edge.properties.on` if set

---

### 5. `storage`

**Description:** File operations on Supabase Storage — upload, download, list, remove, and signed URL generation.

**Role:** Processing — receives data that includes file/path info, performs storage operations, produces `storage-result`.

**Delivery:** Sequential.

**Properties:**

| Property | Type | Required | Description |
|---|---|---|---|
| `bucket` | string | YES | Storage bucket name. Supports `{{payload.field}}` templates. |
| `op` | string | YES | Operation. Values: `upload`, `download`, `list`, `list-v2`, `remove`, `move`, `copy`, `exists`, `info`, `signed-url`, `signed-urls`, `public-url`, `signed-upload-url`, `upload-to-signed-url`. |
| `path` | string | no | File path. Supports `{{payload.field}}` templates. |
| `contentType` | string | no | For `upload`: MIME type. Inferred from extension if omitted. |
| `expiresIn` | number | no | For `signed-url`/`signed-urls`: expiration in seconds. Default: `3600`. |
| `limit` | number | no | For `list`: max items. |
| `offset` | number | no | For `list`: pagination offset. |
| `sortBy` | object | no | For `list`: `{ column: string, order: 'asc' \| 'desc' }`. |
| `search` | string | no | For `list`: search pattern. |
| `upsert` | boolean | no | For `upload`: overwrite existing file. Default: `false`. |

**Storage op → Supabase method mapping (from live API docs):**

| Op value | Supabase JS method | Input from payload |
|---|---|---|
| `upload` | `.upload(path, fileBody, { upsert, contentType })` | `payload.file` or payload itself |
| `download` | `.download(path)` | resolved path |
| `list` | `.list(path, { limit, offset, sortBy })` | resolved path (or empty for root) |
| `list-v2` | `.listV2({ prefix, limit, cursor })` | from payload |
| `remove` | `.remove([path])` | resolved path wrapped in array |
| `move` | `.move(fromPath, toPath)` | `payload.from`, `payload.to` |
| `copy` | `.copy(fromPath, toPath)` | `payload.from`, `payload.to` |
| `exists` | `.exists(path)` | resolved path |
| `info` | `.info(path)` | resolved path |
| `signed-url` | `.createSignedUrl(path, expiresIn)` | resolved path + expiresIn |
| `signed-urls` | `.createSignedUrls(paths[], expiresIn)` | `payload.paths` |
| `public-url` | `.getPublicUrl(path)` | resolved path (synchronous, no await) |
| `signed-upload-url` | `.createSignedUploadUrl(path)` | resolved path |
| `upload-to-signed-url` | `.uploadToSignedUrl(path, token, fileBody)` | path + `payload.token` + file |

**Output — `storage-result` contract:**

| Field | Type | Required | Description |
|---|---|---|---|
| `data` | any | YES | Operation result. Type depends on op: URL string, blob, metadata array, etc. |
| `path` | string | no | File path operated on. |
| `metadata` | object | no | Additional info (size, type, items). |
| `error` | string | no | Error message. |

**Connects to:** `query`, `mutation`, `storage`

**Self-connection examples:** `list → signed-url` (via fan → storage), `upload → signed-url`

---

## Connection Rules

### Within-language

```yaml
validConnections:
  - [query, query]
  - [query, mutation]
  - [query, storage]
  - [mutation, query]
  - [mutation, mutation]
  - [mutation, storage]
  - [realtime, query]
  - [realtime, mutation]
  - [realtime, storage]
  - [auth-hook, query]
  - [auth-hook, mutation]
  - [auth-hook, storage]
  - [storage, query]
  - [storage, mutation]
  - [storage, storage]
```

### Cross-language (declared in app.yaml, NOT in grammar.yaml)

```yaml
cross-connections:
  # ara-app → supabase
  - from: app.source
    to: supabase.query
  - from: app.source
    to: supabase.mutation
  - from: app.source
    to: supabase.storage

  # supabase → ara-app
  - from: supabase.query
    to: app.sink
  - from: supabase.query
    to: app.function
  - from: supabase.mutation
    to: app.sink
  - from: supabase.mutation
    to: app.function
  - from: supabase.realtime
    to: app.sink
  - from: supabase.auth-hook
    to: app.function
  - from: supabase.storage
    to: app.sink

  # lang-ai → supabase (3-language flow!)
  - from: ai.agent
    to: supabase.mutation
```

---

## Contracts

```yaml
contracts:
  - name: query-result
    fields:
      - name: data
        type: array
        required: true
      - name: count
        type: number
        required: true
      - name: error
        type: string
        required: false

  - name: mutation-result
    fields:
      - name: data
        type: object
        required: true
      - name: status
        type: number
        required: true
      - name: error
        type: string
        required: false

  - name: realtime-event
    fields:
      - name: event
        type: string
        required: true
      - name: table
        type: string
        required: true
      - name: new
        type: object
        required: false
      - name: old
        type: object
        required: false
      - name: schema
        type: string
        required: true

  - name: auth-event
    fields:
      - name: event
        type: string
        required: true
      - name: user
        type: object
        required: true
      - name: session
        type: object
        required: false

  - name: storage-result
    fields:
      - name: data
        type: object
        required: true
      - name: path
        type: string
        required: false
      - name: metadata
        type: object
        required: false
      - name: error
        type: string
        required: false
```

---

## Effects

```yaml
effects:
  - name: auth
    phase: pre
    description: Verify user is authenticated before executing
  - name: rls-hint
    phase: pre
    description: Validate RLS context is available for row-level security
  - name: error
    phase: post
    description: Handle Supabase-specific errors
  - name: logging
    phase: post
    description: Log operations for observability
  - name: cache-invalidate
    phase: post
    description: Invalidate cached query results after mutations
```

---

## Guide Section

### Procedures

**`setup-client`:**
1. Add language config to `app.yaml` with `url` and `key`
2. For server-side, use service role key
3. Environment variables: use `{{config.VAR}}` in config values
4. Without url/key, language runs in offline mode (mock data)

Pitfalls:
- url and key are required for live operations
- Never commit service role key to git
- Anon key is safe for client-side use — RLS enforces security

**`build-query-flow`:**
1. Choose entry point: ara-app source or supabase realtime/auth-hook
2. Add `query` piece with `table`, `select`, `filter`
3. Use `{{payload.field}}` in filter values for dynamic filters
4. Wire output to sink or next processing piece
5. Test with `vict execute <source-id> --payload '{"field": "value"}'`

Pitfalls:
- Dynamic filter values MUST use `{{payload.field}}` syntax
- `single: true` returns object, not array; errors if multiple rows match
- Empty `data: []` is not an error — it means no matches
- Foreign key joins use dot notation: `"id, profiles(email)"`

**`build-mutation-flow`:**
1. Choose entry point (usually ara-app source)
2. Add `mutation` piece with `table`, `op`, and optionally `filter`
3. For `update`/`delete`, `filter` is required
4. For `upsert`, set `conflict` to unique column name(s)

Pitfalls:
- `insert` takes entire payload as row data — strip `__fanIndex` etc before mutating
- `delete` with no filter deletes ALL rows — always set a filter
- `upsert` without `conflict` will insert or error, not update

**`build-realtime-flow`:**
1. Add `realtime` piece with `table` and optional `event`/`filter`
2. Wire to downstream: `query` (fetch full record), `mutation` (update related)
3. Use `on` edge property to route events: `on: INSERT`, `on: UPDATE`, `on: DELETE`
4. Subscription is managed by application layer — call `vict execute <realtime-id> --payload '<event>'` when event arrives

Pitfalls:
- DELETE events are NOT filterable
- `filter` uses PostgREST string format (`"column=eq.value"`), NOT the same as query filter
- Processor doesn't set up subscriptions — only processes events
- Realtime `old` only contains PK unless `REPLICA IDENTITY FULL` is set on the table

**`build-auth-flow`:**
1. Add `auth-hook` piece with `event` filter
2. Wire to downstream: `query`, `mutation`, `storage`
3. Use `on` edge property: `on: SIGNED_IN`, `on: SIGNED_OUT`

Pitfalls:
- On `SIGNED_OUT`, `user` and `session` are null
- `TOKEN_REFRESHED` fires frequently — avoid heavy operations on it
- `INITIAL_SESSION` fires on client construction — handle carefully

**`build-storage-flow`:**
1. Add `storage` piece with `bucket`, `op`, path config
2. For `upload`: incoming payload must contain file data
3. For `signed-url`: set `expiresIn` for URL lifetime
4. Chain `upload → mutation` to also insert file metadata into a table

Pitfalls:
- Large file uploads may need chunked handling (50MB limit)
- `signed-url` generates URL string, not file content
- Storage RLS is separate from table RLS
- `getPublicUrl` (op: `public-url`) is synchronous, no await needed

### Rules

1. "Query filters use `{{payload.field}}` for dynamic values. Static filters always return the same data."
2. "Mutations for `update`/`delete` require a `filter`. Without it, update is a no-op and delete removes ALL rows."
3. "Realtime and auth-hook are entry points — never wire another piece TO them."
4. "Use `on` edge property with realtime/auth-hook to route events by type."
5. "Storage `upload → mutation` is the standard pattern for file-plus-metadata."
6. "Error wires on query/mutation/storage catch Supabase API errors."
7. "The Supabase client is configured in `app.yaml` — all pieces share the same client."

### Edge properties

| Property | Type | Values | Description |
|---|---|---|---|
| `error` | boolean | `[true]` | Marks error path for query/mutation/storage failures |
| `on` | string | `INSERT`/`UPDATE`/`DELETE` (realtime), auth events (auth-hook) | Conditional wire by event type |
| `carries` | string | any | Informational: which contract flows through this wire |

---

## Filter Template Resolution (`{{payload.field}}`)

Core mechanism making Supabase queries dynamic. Applies to: `query.filter`, `mutation.filter`, `realtime.filter`, `storage.path`, `storage.bucket`, and any property marked "Supports `{{payload.field}}` templates."

**Algorithm:**
1. Walk the property value (string, object, nested)
2. For each string, find `{{...}}` patterns
3. Extract field name from between braces
4. Look up in incoming `payload`
5. Replace template with payload value
6. If payload field is missing, keep template as literal string (don't fail)

Missing fields = template kept literal = Supabase will reject the filter = error message clearly shows what's wrong. Intentional — silent masking makes debugging impossible.

---

## Error Handling Design

**Key decision:** Unlike ara-app's function processor (which throws when there's no error wire), Supabase processors return the error in the contract shape and continue delivery. Rationale: database errors are common and often expected (e.g., duplicate key). The contract's `error` field carries the message — downstream pieces can check for it.

Pattern:
```ts
try {
  const result = await executeOperation(client, config, payload);
  return { result, targets: buildTargets(node.id, result, ctx) };
} catch (err) {
  const errorWires = ctx.getOutgoing(node.id).filter(e => e.properties?.error === true);
  if (errorWires.length > 0) {
    const errorSignal = { pieceId: node.id, error: err.message, payload, timestamp: new Date().toISOString() };
    return { result: errorSignal, targets: errorWires.map(w => ({ edgeId: w.id, payload: errorSignal })) };
  }
  // No error wire — return error in contract shape, continue delivery
  return { result: { data: null, error: err.message }, targets: buildTargets(...) };
}
```

---

## Supabase Client (offline mode)

The factory accepts `config.url` and `config.key` from `app.yaml`. Creates a real client if both present, or falls back to offline mode.

**Offline mode returns mock data:**
- `query` → `{ data: [], count: 0 }`
- `mutation` → `{ data: null, status: 201 }`
- `storage` → `{ data: null, path: "offline" }`
- `realtime` and `auth-hook` → passthrough (they just shape the event)

This allows multi-language composition testing without a live Supabase instance.

---

## Processor Context

```ts
interface SupabaseContext {
  pieces: Map<string, SupabasePiece>;
  getOutgoing: (nodeId: string) => EngineEdge[];
  getIncoming: (nodeId: string) => EngineEdge[];
  client: any;  // SupabaseClient or null (offline)
  offline: boolean;
  emitEvent: (event: any) => void;
}
```

The grammar.ts `processNode` method builds this context and passes it to processor functions. Each processor receives `(node: EngineNode, payload: any, ctx: SupabaseContext)`.

---

## File Structure

```
lang-supabase/
  grammar.yaml
  package.json
  tsconfig.json

  src/
    grammar.ts              ← SupabaseGrammar class (BootableGrammar) + createLanguage factory
    client.ts               ← Client creation (real or offline mock)
    resolve-templates.ts    ← {{payload.field}} template resolver
    types.ts                ← SupabasePiece, SupabaseContext, output interfaces
    processors/
      query.ts
      mutation.ts
      realtime.ts
      auth-hook.ts
      storage.ts
    index.ts                ← exports

  test/
    query.test.ts
    mutation.test.ts
    realtime.test.ts
    auth-hook.test.ts
    storage.test.ts
    resolve-templates.test.ts
    integration.test.ts     ← cross-processor flow tests
```

---

## Implementation Steps (13 steps, in order)

### Step 1: Create grammar.yaml + Validate
Write the full grammar.yaml. Run `vict language-validate --yaml '<content>'`. Iterate until zero errors.

### Step 2: Create package scaffolding
`package.json` (depends on @vict/engine + @vict/grammar via file: links), `tsconfig.json` (ES2022, ESM). Run `npm install`.

### Step 3: Create src/types.ts
Define: SupabasePiece, SupabaseContext, QueryResult, MutationResult, RealtimeEvent, AuthEvent, StorageResult. Verify: `npx tsc --noEmit`.

### Step 4: Create src/resolve-templates.ts
Template resolver function. Write its test file too. Run tests.

### Step 5: Create processors (one at a time, test each)
Order: realtime → auth-hook → query → mutation → storage (simplest first).
After each: write test file, run `npm test`.

### Step 6: Create src/client.ts
Factory for real or offline client. Test both modes.

### Step 7: Create src/grammar.ts
SupabaseGrammar class implementing BootableGrammar. preBoot, boot, processNode (switch for 5 types), processError, validateEdge, validateGraph. createLanguage() factory. Integration test.

### Step 8: Create src/index.ts
Export createLanguage, SupabaseGrammar, types.

### Step 9: Run full test suite
`cd lang-supabase && npm test`. Target: 50+ tests.

### Step 10: Create test app and boot
`test-lang-app/` with: `app.yaml` (loads ara-app + supabase), `blueprint.yaml` (empty), `handlers/.gitkeep`.
Boot: `npx tsx runtime/src/cli.ts ./test-lang-app --port=4321`. Verify `vict languages`, `vict language supabase`, `vict brief`.

### Step 11: Build single-language Supabase flow
Build and execute a flow within supabase only (e.g., realtime → query). Verify execution succeeds and event log shows trace.

### Step 12: Build cross-language flow
ara-app source → supabase query → ara-app sink. NO `--language` flags. Verify execution succeeds transparently.

### Step 13: Document gaps
Write down every point where:
- The creation guide was insufficient
- You had to guess (not documented)
- You needed to read source code

---

## Corrections from Live API Docs

These are things I got wrong from training data, corrected by fetching live Supabase docs:

| What training data said | What live docs actually say |
|---|---|
| Auth events missing `INITIAL_SESSION` and `MFA_CHALLENGE_VERIFIED` | Both exist in current API |
| Realtime filter is a generic object | It's a **string** in PostgREST format: `"column=eq.value"` |
| DELETE events are filterable | **NOT filterable** — Postgres limitation |
| Storage op `signed-url-object` | Actual name: `createSignedUrls` (takes array) |
| Missing storage ops | `move`, `copy`, `exists`, `info`, `listV2`, `update` (file replace), `getPublicUrl` all exist |
| Query pagination uses standalone `offset` | API uses `.range(from, to)` for pagination |
| Query has `.rangeAdjacent`, `.overlaps`, `.containedBy` filters | All exist, plus `.match()`, `.or()`, `.not()`, `.filter()` (raw) |

---

## Simulation Gaps (WhatsApp + ChatGPT)

These were found by simulating the language against real use cases:

1. **`realtime` needs `filter` property** — Without it, subscriptions fire for ALL rows in a table. Useless for per-conversation filtering. Fixed in spec.
2. **`query` needs dynamic `{{payload.field}}` filters** — Static filters can't respond to "which conversation did the user tap?" Fixed: template resolution.
3. **Missing `storage` type** — Both WhatsApp (media) and ChatGPT (image uploads) need file operations. Without storage, can't handle any binary data. Fixed: added storage type.
4. **3-language composition is the killer demo** — ara-app source → lang-ai agent → supabase mutation validates the entire platform. Must test this.

---

## Reference Files in Repo

| File | Content |
|---|---|
| `docs/ref/supabase-js-api.md` | Full Supabase JS v2 API reference (384 lines, fetched live 2026-05-27) |
| `docs/spec/11-language-creation.md` | Language creation guide (the playbook for building this) |
| `AGENTS.md` | Project overview, architecture, rules |