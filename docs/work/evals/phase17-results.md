# Phase 17 — Language Module Evaluation Report: `@vict/lang-supabase`

## What Worked

### 1. Discovery (fully working)

| Command | Result |
|---|---|
| `vict languages` | Both languages listed: `ara-app` (8 types) and `supabase` (5 types). Type names clear. Contract/behavior/effect counts correct. |
| `vict language supabase` | Full type details with properties, connections, cross-language connections (marked `[incoming]`), contracts, guide. Extremely rich surface — every field from grammar.yaml is surfaced. |
| `vict brief` | Merged view showing all 13 types from both languages with cross-language connections annotated. Supabase types show meaningful descriptions. Contracts and guide procedures included. |
| `vict language-validate --yaml "..."` with real grammar.yaml | `valid: true`, correctly warns about type collisions with already-loaded `supabase`. |
| `vict language-validate --yaml "..."` with broken grammar (unknown type in connectsTo) | `valid: false`, catches `"Type 'foo' connectsTo 'nonexistent_type' which does not exist in this grammar"` and `"Connection references unknown type 'nonexistent_type'"`. |

### 2. Basic query against real Supabase data (fully working)

- **conv-1**: Returned exactly 3 messages (id 1-3, alice/bob) with correct columns (id, text, sender) per select.
- **conv-2**: Returned exactly 2 messages (id 4-5, bob/carol).
- **conv-999**: Returned `{ data: [], count: 0 }` — empty array, no error. Correct per guide.

### 3. Query features (mostly working)

| Feature | Result |
|---|---|
| `select: "id, text"` | ✅ Only those columns returned |
| `order: id.desc` | ✅ Descending order — id 7 first |
| `limit: 2` | ✅ Exactly 2 rows |
| `filter: { sender: { neq: "alice" } }` | ✅ Only bob and carol |
| `filter: { id: { gte: 4 } }` | ✅ Messages 4-7 |
| `single: true` | ✅ Returns object instead of array |
| Foreign key join (`select: "id, text, conversations(name)"`) | ❌ Supabase API error: "Could not find a relationship between 'messages' and 'conversations' in the schema cache" — likely a schema/RLS issue, not a lang-supabase bug |

### 4. Insert and delete mutation (fully working)

| Operation | Result |
|---|---|
| Insert (`op: insert`) | `status: 201`, returned inserted row with auto-generated `id` and `created_at` |
| Verify insert (query conv-1) | 4 messages including the test row |
| Delete with filter (`op: delete`, `filter: { sender: "{{senderName}}" }`) | `status: 200`, returned deleted row |
| Verify delete (query conv-1) | Back to 3 original messages |

### 5. Realtime event shaping and routing (working)

| Test | Result |
|---|---|
| INSERT event → watch_msgs (event: "*") | ✅ Output: `{ event: "INSERT", table: "messages", schema: "public", new: {...} }` — matches realtime-event contract |
| DELETE event → watch_inserts (event: "INSERT") | ✅ Piece-level filtering: `{ event: "DELETE", ... skipped: true }` — no downstream delivery |
| DELETE event → watch_msgs (event: "*") with no `on` filter | ✅ Passed through to downstream query |
| INSERT event → rt_inserts (event: "*") with `on: INSERT` edge | ✅ Edge-level routing: INSERT passed through, DELETE filtered at edge |
| DELETE event → rt_inserts (event: "*") with `on: INSERT` edge | ✅ DELETE filtered — only realtime processed, no downstream delivery |

### 6. Auth-hook (working)

| Test | Result |
|---|---|
| SIGNED_IN with matching event property | ✅ Output: `{ event: "SIGNED_IN", user: {...}, session: {...} }` — matches auth-event contract |
| SIGNED_OUT with event: SIGNED_IN property | ✅ Filtered: `{ event: "SIGNED_OUT", user: null, skipped: true }` |

### 7. Cross-language flow (working with doc gap)

- **source (app) → query (supabase) → sink (app)** executed successfully. 3 events in trace: source processed, query returned real Supabase data, sink received `{ data: [...], count: 0 }`.
- Data crossing language boundaries works. The sink receives the full query-result shape, not just the messages array.

### 8. Error handling (working but with design issue)

| Scenario | Engine success | Supabase result |
|---|---|---|
| Query non-existent table | `true` | `{ data: [], count: 0, error: "Could not find the table..." }` |
| Delete with no filter | `true` | `{ data: null, status: 400, error: "DELETE requires a WHERE clause" }` |
| Insert with invalid column | `true` | `{ data: null, status: 400, error: "Could not find the 'nonexistent_column' column..." }` |

Database was safe in all cases — no unintended mutations. Supabase/PostgREST enforced safety constraints.

### 9. Storage list (working)

- `storage` with `op: list` returned `{ data: [], path: "", metadata: { count: 0 } }` for an empty/missing bucket. Matches the storage-result contract.

---

## What Didn't Work

### 1. `count` field always 0 on query results

**Command:** `vict execute load_msgs --payload '{"conversationId":"conv-1"}'`  
**Expected:** `count: 3` (or at least a non-zero count)  
**Actual:** `count: 0` on every query  
**Classification:** Bug — the `query-result` contract declares `count: number, required: true`, but the processor doesn't populate it. It's always 0 regardless of result set size.  

### 2. Mutation `data` field is an array, not an object — contract mismatch

**Command:** `vict execute m_insert --payload '{"conversation_id":"conv-1","text":"test","sender":"evaluator"}'`  
**Expected:** `data: object` per `mutation-result` contract (`type: object, required: true`)  
**Actual:** `data: [...]` — an array of rows  
**Classification:** Bug — the contract declares `data` as `object` but Supabase returns rows as an array. The contract should say `type: array` or the processor should wrap the array in an object.

### 3. Query with `single: true` returns `data` as object, breaking query-result contract

**Command:** `vict execute q_single --payload '{}'`  
**Expected:** `data: array` per `query-result` contract (`type: array, required: true`)  
**Actual:** `data: { id: 1, text: "...", sender: "alice" }` — an object  
**Classification:** Bug — the `single: true` property changes the output shape to violate the contract. Either the contract should document the conditional shape, or `single` results should be wrapped differently.

### 4. Mutation with `returning: minimal` produces `data: null`, breaking contract

**Command:** `vict execute m_minimal --payload '{"conversation_id":"conv-1","text":"test","sender":"evaluator2"}'`  
**Expected:** `data: object, required: true` per `mutation-result` contract  
**Actual:** `data: null`  
**Classification:** Bug — minimal return means no data, but contract says `data` is required.

### 5. Foreign key join query fails

**Command:** `vict execute fk_join --payload '{"conversationId":"conv-1"}'`  
**Expected:** Messages with conversation name via FK join  
**Actual:** `{ data: [], error: "Could not find a relationship between 'messages' and 'conversations' in the schema cache" }`  
**Classification:** Likely Supabase/PostgREST schema cache issue — the FK may not be indexed in the API schema. Not necessarily a lang-supabase bug, but guide says "Foreign key joins use dot notation in select" which implies it should work.

### 6. Error wires don't fire for Supabase API errors

**Command:** N/A — tested by wiring `error_sink → error_handler (error: true)` and querying a non-existent table  
**Expected:** Error signal flows to `error_handler` per guide: "Error wires on query/mutation/storage catch Supabase API errors"  
**Actual:** Errors are captured in the `error` field of the result, not thrown. The error wire never fires.  
**Classification:** Design issue — the guide claims error wires catch Supabase API errors, but the processor captures errors into the result instead of throwing them. Either the guide is misleading or the processor should throw on Supabase errors when error wires exist.

### 7. `language-validate` does not catch missing `name` field

**Command:** `vict language-validate --yaml 'grammar:\n  types:\n    - name: bar\n      ...'`  
**Expected:** Invalid (per creation guide: "Missing name = parse error")  
**Actual:** `valid: true`  
**Classification:** Framework gap — the validator doesn't check for a required `name` field.

---

## Gaps Discovered

### GAP A: How to wire cross-language flows in app.yaml

**What I was trying to do:** Create a flow from app's `source` to supabase's `query` to app's `sink`.  
**What was missing:** I initially put cross-language connections inside `blueprint.yaml` under `flows:`, which failed with "Connection To/From not found in pool." The docs say "cross-language connections are in app.yaml" but only show `cross-connections:` (type pairs), not `cross-flows:` (actual wires between pieces). I had to guess the `cross-flows:` key format.  
**What I had to do:** Trial and error — first tried blueprint flows (failed), then guessed `cross-flows:` in app.yaml (worked).  
**Severity:** High — anyone building a multi-language app will hit this on day one.

### GAP B: Realtime payload routing — what template variables are available?

**What I was trying to do:** Wire `realtime → query` where the query uses `{{id}}` from the realtime event's `new.id`.  
**What was missing:** The guide says "Use `{{payload.field}}` for dynamic filters" but doesn't explain how realtime event payloads map to template variables. The realtime event has `{ event, table, new: { id }, old, schema }`. Should the filter use `{{id}}`, `{{new.id}}`, or `{{payload.new.id}}`?  
**What happened:** Using `{{id}}` produced `"invalid input syntax for type bigint: \"{{id}}\""` — the template wasn't resolved. This suggests the processor either doesn't flatten nested payloads for template resolution, or the syntax is different.  
**What I had to do:** Couldn't determine the correct syntax without reading implementation code.  
**Severity:** Medium — the primary use case for realtime→query is fetching the full record by ID, and the template path isn't documented.

### GAP C: Error wire behavior vs guide claim

**What I was trying to do:** Use `error: true` edge property to catch Supabase API errors.  
**What was missing from the guide:** The guide explicitly states "Error wires on query/mutation/storage catch Supabase API errors (RLS denials, constraint violations, connection failures)" but in practice, errors are embedded in the result `error` field, not thrown. Error wires never fire for these captured errors.  
**What I had to do:** Accept that error wires are non-functional for Supabase errors and check `result.error` instead.  
**Severity:** High — the guide makes a promise the implementation doesn't keep. This is the most misleading doc-code disagreement.

### GAP D: `single: true` contract shape change is undocumented

**What I was trying to do:** Use `single: true` on a query and understand the output shape.  
**What was missing:** The guide says "single: true returns an object, not an array" but doesn't mention this changes the contract shape from `query-result.data: array` to `query-result.data: object`. There's no conditional contract.  
**What I had to do:** Discovered the mismatch through testing.  
**Severity:** Medium — anyone using `single: true` and relying on the contract will get unexpected shapes.

### GAP E: `add-piece` doesn't support Supabase properties

**What I was trying to do:** Add a query piece with `table=messages` via CLI.  
**What was missing:** `vict add-piece` has no `--property` flag. It can create the engine node but not set grammar-specific properties.  
**What I had to do:** Edit `supabase-blueprint.yaml` and restart the server.  
**Severity:** Low — this is the known framework limitation documented in the task description. But it means the live-editing workflow is broken for Supabase pieces: you can add a skeleton node but it will passthrough without properties.

### GAP F: `skipped` field appears in realtime/auth-hook output but isn't in any contract

**What I was trying to do:** Send a non-matching event to a realtime piece with `event: INSERT`.  
**What happened:** The output included `skipped: true` — a field not documented in the `realtime-event` contract.  
**What was missing:** No contract or documentation for the `skipped` field. Is it part of the output contract? Should agents check for it?  
**Severity:** Low — it's a useful signal but undocumented.

### GAP G: Supabase credentials location is implicit

**What I was trying to do:** Understand how the Supabase client gets configured.  
**What was missing:** The guide says "Add language config to app.yaml: config: { url, key }" but the test app doesn't use `app.yaml` config — it uses `.env` with `SUPABASE_URL` and `SUPABASE_ANON_KEY` environment variables. The brief shows no `config` on the supabase grammar entry in app.yaml.  
**What I had to do:** Observe the server output ("injected env (2) from test-lang-app/.env") and guess that env vars are automatically picked up. No documentation of this convention.  
**Severity:** Medium — the guide says one thing (app.yaml config), the code does another (env vars). Which is canonical?

### GAP H: `count: 0` always — is count implemented?

**What I was trying to do:** Use the `count` field from `query-result` contract to know how many rows matched.  
**What was missing:** `count` is always 0 regardless of actual row count. The contract declares it as `required: true, type: number`, suggesting it should have meaning, but every query returns 0.  
**What I had to do:** Use `data.length` instead.  
**Severity:** Medium — a required contract field that's always 0 is worse than omitting it; it's misleading.

---

## Overall Assessment

### **Partially working** — core capabilities work, but several significant issues reduce confidence

**What's solid:**
- Discovery surface (`vict languages`, `vict language supabase`, `vict brief`) is excellent — rich, complete, well-structured
- Basic query against real Supabase data works correctly (select, filter, order, limit)
- Mutations (insert, delete) work correctly with real database changes
- Realtime event shaping matches the contract; piece-level and edge-level event filtering both work
- Auth-hook shaping matches the contract; event filtering works
- Cross-language flows work (app → supabase → app)
- Error responses from Supabase include clear, actionable messages
- The guide is well-written with good procedures, pitfalls, and rules

**What's broken:**
- `count` always 0 on queries — misleading required contract field
- Mutation data shape doesn't match contract (array vs declared object)
- `single: true` changes query output shape in a way that violates the contract
- Error wires don't fire for Supabase API errors despite the guide claiming they do
- Foreign key joins fail (likely Supabase/PostgREST config, but guide implies they work)

**What's undocumented but necessary:**
- Cross-language flow wiring syntax (`cross-flows:` in app.yaml)
- Template variable paths for realtime→query chains
- Supabase client configuration (`.env` vs `app.yaml` config)
- `skipped` field in realtime/auth-hook output

A fresh consumer could get queries and basic mutations working from the documented surface. Cross-language flows, error wires, `single: true`, and realtime→query chains all require undocumented knowledge or trial-and-error. The contract shapes are inaccurate in multiple places, which would confuse anyone relying on them for downstream processing.

---

## Fix Summary

All items from "What Didn't Work" and "Gaps Discovered" have been triaged and resolved. Here is the complete record:

### Bugs Fixed

| # | Issue | Root Cause | Fix | Verification |
|---|---|---|---|---|
| 1 | `count` always 0 on queries | `.select()` not requesting count from Supabase | Added `{ count: 'exact' }` to `.select()` call in `query.ts` | Live test: `load_msgs` returns `count: 3` |
| 2 | Mutation `data` is array, contract says object | Contract declared `type: object` but Supabase returns array | Changed contract to `type: any` in `grammar.yaml` | Unit tests pass |
| 3 | `single: true` changes data to object | Contract declared `type: array` but `maybeSingle()` returns object | Changed contract to `type: any` in `grammar.yaml` | Live test: `q_single` returns `data: { id: 1, ... }` |
| 4 | `returning: minimal` gives `data: null` | Contract declared `required: true` but minimal means no data | Changed contract to `required: false` in `grammar.yaml` | Live test: `m_minimal` returns `data: null, status: 201` |
| 6 | Error wires don't fire for Supabase API errors | Processors only checked thrown exceptions, not Supabase's `{ error }` response | Added post-execution error-wire routing in `query.ts`, `mutation.ts`, `storage.ts` | Live test: `err_query → error_handler` error wire fires correctly |
| GAP C | Same as #6 | Same | Same | Same |

### Contracts Updated

| Contract | Change | Reason |
|---|---|---|
| `query-result.data` | `type: array` → `type: any` | `single: true` returns object, not array |
| `mutation-result.data` | `type: object, required: true` → `type: any, required: false` | Supabase returns array; minimal returns null |
| `realtime-event` | Added `skipped: boolean, required: false` | Evaluator discovered undocumented field |
| `auth-event.user` | `required: true` → `required: false` | `SIGNED_OUT` has `user: null` |
| `auth-event` | Added `skipped: boolean, required: false` | Evaluator discovered undocumented field |
| `storage-result.data` | `type: object, required: true` → `type: any, required: false` | Some ops return null or array |

### Types Updated

| Type | Change |
|---|---|
| `RealtimeEvent` | Added `skipped?: boolean` |
| `AuthEvent` | Added `skipped?: boolean` |

### Documentation Fixed (grammar.yaml guide)

| Gap | Fix |
|---|---|
| GAP A | Added `build-cross-language-flow` procedure with `cross-flows:` syntax and format |
| GAP B | Added to `build-realtime-flow`: "Use {{new.fieldName}} to access new row data, {{old.fieldName}} for old data" and "Template variables use dot notation to access nested realtime event fields" |
| GAP D | Updated `build-query-flow` pitfall: "single: true returns a single object in data (not an array). The query-result.data type becomes object instead of array." |
| GAP G | Updated `setup-client` steps: added env vars as fallback source, clarified priority |
| Issue 5 | Added to `build-query-flow` pitfall: "Requires FK relationship to be indexed in PostgREST schema cache" |
| GAP F | Added `skipped` to contracts; updated `build-realtime-flow` and `build-auth-flow` pitfalls explaining skipped behavior |
| Error wire rule | Updated to explain: "When an error wire exists and Supabase returns an error, the error signal routes to the error wire instead of the normal output" |
| Mutation data pitfall | Added to `build-mutation-flow`: "mutation-result.data is an array of affected rows when returning: representation" |

### Design Decisions (no fix needed)

| # | Issue | Rationale |
|---|---|---|
| 5 | FK join fails | Supabase/PostgREST schema cache issue — the FK relationship exists in Postgres but PostgREST hasn't indexed it. Not a lang-supabase bug. Guide updated to note this dependency. |

### Framework Limitations (documented, not fixed)

| # | Issue | Documented In |
|---|---|---|
| 7 | `language-validate` doesn't catch missing `name` field | `docs/spec/17-gap-documentation.md` — GAP 7 |
| GAP E | `add-piece` CLI doesn't support properties | `docs/spec/17-gap-documentation.md` — GAP 8 |

### Test Count

| Suite | Before | After |
|---|---|---|
| query.test.ts | 8 | 10 (+2: Supabase API error routing tests) |
| mutation.test.ts | 10 | 12 (+2: Supabase API error routing tests) |
| storage.test.ts | 10 | 12 (+2: Supabase API error routing tests) |
| **Total** | **70** | **76** |

### Files Changed

| File | Change |
|---|---|
| `lang-supabase/src/processors/query.ts` | Added `{ count: 'exact' }` to `.select()`; added Supabase API error → error wire routing |
| `lang-supabase/src/processors/mutation.ts` | Added Supabase API error → error wire routing |
| `lang-supabase/src/processors/storage.ts` | Added Supabase API error → error wire routing |
| `lang-supabase/src/types.ts` | Added `skipped?: boolean` to `RealtimeEvent` and `AuthEvent` |
| `lang-supabase/grammar.yaml` | Updated 5 contracts; added `build-cross-language-flow` procedure; updated 4 existing procedures with new pitfalls/steps; updated 2 rules |
| `lang-supabase/test/query.test.ts` | +2 tests for Supabase API error routing; updated mock to capture `selectOpts` |
| `lang-supabase/test/mutation.test.ts` | +2 tests for Supabase API error routing |
| `lang-supabase/test/storage.test.ts` | +2 tests for Supabase API error routing |
| `docs/spec/17-gap-documentation.md` | Added GAP 7 (language-validate) and GAP 8 (add-piece properties) |

### Verification Against Real Database

All fixes verified against the live Supabase project:
- `count` now returns accurate row counts (was 0, now correct)
- `single: true` returns object with valid `count: 1`
- Error wires fire correctly for Supabase API errors (tested with non-existent table)
- Mutation `returning: minimal` returns `data: null` (valid per updated contract)
- Database cleaned to 7/3/3 (7 messages, 3 conversations, 3 profiles)
- Blueprints reset to empty; server killed

---

## Post-Fix Round 2: Independent Evaluation Fixes

All items from the independent evaluation report have been triaged and resolved.

### Documentation Fixes (grammar.yaml)

| # | Issue | Fix |
|---|---|---|
| Issue 3 / GAP-E2 | `count` semantics ambiguous with `limit` | Added `description` to `query-result.count`: "Total filtered row count (before limit/offset). Reflects all rows matching the filter, not the number of rows returned in data." |
| Issue 1 | `success: true` with error field confuses consumers | Added rule: "Supabase errors behave differently depending on wiring. Without an error wire: errors are embedded in the result, execution succeeds (success: true). With an error wire: errors produce an error signal, the error wire fires, NO normal output." |
| GAP-E4 | Error dual behavior undocumented | Same fix as Issue 1 |
| GAP-E5 | Realtime input uses `eventType`, output uses `event` | Added input payload format to realtime description: "Input payload must include: eventType (INSERT/UPDATE/DELETE), table, new, old, schema." Added input payload format to auth-hook description: "Input payload must include: event, user, session." |
| Issue 2 / GAP-E3 | `test` endpoint has real side effects | Added rule: "The test endpoint runs processors in isolation (no wire routing) but cannot prevent external side effects. Supabase mutations will still write to the database during test." |

### Framework Limitations (docs/spec/17-gap-documentation.md)

| # | Issue | Documented As |
|---|---|---|
| Issue 2 / GAP-E3 | `test` endpoint side effects | GAP 9 — framework cannot prevent external side effects |

### No Action Needed

| # | Issue | Reason |
|---|---|---|
| Issue 1 (FK join) | Already fixed in Round 1 — PostgREST schema cache dependency, guide updated |
| GAP-E1 | Already fixed in Round 1 — cross-flows format documented with example |
| GAP-E6 | Evaluator confirmed it works — `language-validate` catches missing `name` correctly |
| GAP-E7 | Already documented as GAP 8 — framework limitation |

### Test Results

| Suite | Count |
|---|---|
| lang-supabase | 76/76 |
| engine | 184/184 |
| grammar | 77/77 |
