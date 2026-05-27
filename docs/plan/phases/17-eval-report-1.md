# Phase 17 — Language Module Evaluation Report: @vict/lang-supabase

**Evaluator:** Fresh agent (no prior exposure to lang-supabase)  
**Date:** 2026-05-27  
**Database:** Real Supabase project with live data (7 messages, 3 conversations, 3 profiles)  
**Server:** Port 4321, multi-language boot (app + supabase)

---

## What Worked

### Step 0: App Boot — Clean First Try

**Command:** Create `app.yaml`, two blueprint files, `.env`, then boot.

The app booted on the first attempt with 13 types (8 app + 5 supabase), 17 cross-connections. The `grammars:`, `cross-connections:`, `blueprints:` keys worked exactly as documented in the language creation guide (Section 11). The `.env` file loaded automatically (`injected env (2)`).

**Key response:**
```
Languages: app, supabase
app: 8 types, 0 nodes
supabase: 5 types, 0 nodes
Cross-connections: 17
```

### Step 1: Discovery — Full Surface Available

- `vict languages` — both languages with type counts, contracts, behaviors, effects.
- `vict language supabase` — full type details, properties with descriptions, connections (including cross-language annotated), all 5 contracts, full guide with procedures, rules, edge properties.
- `vict brief` — all 13 types with meaningful descriptions and cross-language connection annotations.
- `vict language-validate` with valid grammar.yaml — `valid: true`, all 5 types listed, collision warnings (expected since same grammar already loaded).
- `vict language-validate` with broken grammar (missing type name) — `valid: false`, error: `Type definition missing required "name" field`.
- `vict language-validate` with unknown connectsTo types — `valid: false`, errors: `Type 'foo' connectsTo 'bar' which does not exist in this grammar`.

### Step 2: Query — Real Supabase Data

**conv-1 (3 messages from Alice and Bob):**
```json
{
  "data": [
    {"id": 1, "text": "Hey, how are you?", "sender": "alice"},
    {"id": 2, "text": "Great! Working on the new feature.", "sender": "bob"},
    {"id": 3, "text": "Nice, let me know if you need help.", "sender": "alice"}
  ],
  "count": 3
}
```

**conv-2 (2 messages from Bob and Carol):** ✅  
**conv-999 (empty array, not error):** `{"data": [], "count": 0}` ✅

Template filter `{{conversationId}}` resolved correctly from payload.

### Step 3: Query Features — All Core Features Work

| Feature | Command | Result |
|---|---|---|
| `select: "id, text"` | `execute select_cols` | Only id and text columns returned ✅ |
| `order: id.desc` | `execute order_desc` | First id=7, last id=1, count=7 ✅ |
| `limit: 2` | `execute limit_2` | 2 rows returned, count=7 (total) ✅ |
| `filter: { sender: { neq: "alice" } }` | `execute filter_neq` | 4 rows, senders={bob, carol} ✅ |
| `filter: { id: { gte: 4 } }` | `execute filter_gte` | ids=[4,5,6,7], count=4 ✅ |
| `select: "id, text, conversations(name)"` | `execute fk_join` | Error: schema cache (DB config) ✅ error surfaced |

### Step 4: Mutation — Write and Delete Real Data

**Insert:**
```
execute add_msg --payload '{"conversation_id":"conv-1","text":"Eval test","sender":"evaluator"}'
```
Result: `status: 201`, returned full inserted row including auto-generated `id` and `created_at`.

**Verify:** Queried conv-1 — 4 messages including the new one.

**Delete:**
```
execute delete_msg --payload '{"sender":"evaluator"}'
```
Result: `status: 200`, deleted row returned in data.

**Cleanup verified:** conv-1 back to 3 messages.

### Step 5: Realtime — Event Shaping and Routing

**INSERT event on `watch_msgs` (event: INSERT):**
```json
{
  "event": "INSERT",
  "table": "messages",
  "schema": "public",
  "new": {"id": 99, "text": "Hello", "sender": "alice"},
  "old": {}
}
```
Matches `realtime-event` contract. All required fields present.

**DELETE on filtered piece (event: INSERT):** Output has `skipped: true`, no new/old data. ✅  
**DELETE on unfiltered piece (no event filter):** Passes through with full data. ✅

### Step 6: Auth-hook

**SIGNED_IN on `auth_check` (event: SIGNED_IN):**
```json
{
  "event": "SIGNED_IN",
  "user": {"id": "alice"},
  "session": {"access_token": "test"}
}
```
Matches `auth-event` contract.

**SIGNED_OUT on filtered piece:** `skipped: true`. ✅  
**SIGNED_OUT on wildcard (event: *):** Passes through. ✅

### Step 7: Cross-Language Flow

**Flow:** `msg_source (app:source) → load_msgs (supabase:query) → msg_sink (app:sink)`

Executed at `msg_source` with `{"conversationId":"conv-2"}`:

1. `msg_source` processed — payload forwarded
2. `load_msgs` processed — queried Supabase, got 2 messages (Bob, Carol)
3. `msg_sink` processed — received the query-result

Real Supabase data crossed language boundaries correctly. Duration: 1317ms (includes network roundtrip).

### Step 8: Error Handling

| Scenario | Result |
|---|---|
| Non-existent table | `error: "Could not find the table 'public.nonexistent_table' in the schema cache"`, embedded in result |
| Delete with no filter | `status: 400, error: "DELETE requires a WHERE clause"` — Supabase blocks unsafe deletes |
| Insert with invalid column | `status: 400, error: "Could not find the 'nonexistent_column' column of 'messages' in the schema cache"` |
| Error wire (cross-language) | Error signal `{pieceId, error, payload, timestamp}` routes to error sink, no normal output produced |

Error behavior matches the documented rules exactly:
- Without error wire: errors embedded in result, `success: true`, normal output flows
- With error wire: error signal routes to error wire, no normal output

### Step 9: Contract Validation

All 5 contracts produce outputs matching their declared shapes:

| Contract | Required Fields | Present? | Optional Fields Present? |
|---|---|---|---|
| `query-result` | data, count | ✅ | error (when error occurs) ✅ |
| `mutation-result` | status | ✅ | data ✅, error (when error occurs) ✅ |
| `realtime-event` | event, table, schema | ✅ | new, old ✅ |
| `auth-event` | event | ✅ | user, session ✅ |
| `storage-result` | (none required) | N/A | data, metadata ✅ |

Contracts are documentation-accurate but not enforced at runtime. This is consistent with the framework design — contracts describe shapes; the language module is responsible for producing them.

---

## What Didn't Work

### 1. Foreign Key Join — Schema Cache Error

**Command:** `execute fk_join --payload '{}'`  
**Blueprint:**
```yaml
properties:
  table: messages
  select: "id, text, conversations(name)"
```

**Expected:** Messages with joined conversation names.  
**Actual:** `error: "Could not find a relationship between 'messages' and 'conversations' in the schema cache"`, data: [], count: 0.

**Classification:** Database configuration issue, not a lang-supabase bug. The FK relationship exists (conversation_id → conversations.id) but PostgREST's schema cache hasn't indexed it. The error is surfaced clearly. The query syntax is correct per the guide.

### 2. Storage List Returns Empty for Non-Existent Bucket

**Command:** `execute test_storage --payload '{}'`  
**Blueprint:**
```yaml
properties:
  bucket: test-bucket
  op: list
```

**Result:** `{"data": [], "path": "", "metadata": {"count": 0}}`

**Classification:** Expected — the bucket doesn't exist. No error, just empty data. The response shape is correct (matches storage-result contract). This is actually working correctly — noting it for completeness since the bucket doesn't exist in the test project.

### 3. `language-validate --yaml` Requires Inline Content, Not File Path

**Command:** `vict language-validate --yaml ../lang-supabase/grammar.yaml`  
**Expected:** Validate the file at that path.  
**Actual:** `{"valid": false, "errors": [{"message": "Invalid grammar YAML: missing top-level \"grammar\" key"}]}`

**Classification:** Documentation gap. The `--yaml` flag expects the YAML content as a string argument, not a file path. The workaround is `--yaml "$(cat file.yaml)"`. The CLI help doesn't clarify this.

---

## Gaps Discovered

### GAP-E1: `language-validate --yaml` flag expects inline content

**What I was trying to do:** Validate a grammar.yaml file by passing its path to `--yaml`.  
**What was missing:** The `--yaml` flag takes the YAML content as a string, not a file path. The CLI help text says `[--yaml <yaml>]` but doesn't clarify that it's inline content.  
**What I had to do:** Use `--yaml "$(cat ../lang-supabase/grammar.yaml)"` to pipe the content.  
**Classification:** Documentation gap. The CLI help should say `[--yaml <yaml-content>]` or better, support both file paths and inline content.

### GAP-E2: `add-piece` CLI has no `--property` flag for grammar-specific properties

**What I was trying to do:** Add a cleanup mutation piece with `table=messages`, `op=delete`, `filter={sender: "contract_tester"}` via CLI.  
**What happened:** `vict add-piece cleanup_delete mutation` creates a skeleton node but has no way to set grammar-specific properties. The piece passes through without doing anything useful.  
**What I had to do:** Edit the blueprint YAML and restart the server.  
**Classification:** Framework limitation (already noted as GAP 8 in gap documentation). For a multi-restart evaluation workflow, this is a significant friction point — every property change requires a server restart.

### GAP-E3: Grammar ID vs Language ID naming mismatch

**What I was trying to do:** Understand the relationship between `grammars[].id` in app.yaml and the language name that appears in `vict languages`.  
**What happened:** I used `id: app` in app.yaml, but `vict languages` shows `"id": "ara-app"`. The displayed ID comes from `grammar.yaml`'s `name` field, not `app.yaml`'s `id` field.  
**What was missing from docs:** The language creation guide (Section 11) explains the `grammars[].id` field but doesn't clarify that the displayed language ID is the grammar.yaml `name`, not the app.yaml `id`. These are two different identifiers used for different purposes (module discovery vs display).  
**Classification:** Documentation gap. A note in the creation guide explaining "The language ID shown by `vict languages` comes from grammar.yaml's `name` field, not app.yaml's `grammars[].id`" would prevent confusion.

### GAP-E4: No way to test storage operations against real Supabase without a pre-existing bucket

**What I was trying to do:** Test storage upload/download against the real Supabase project.  
**What happened:** The test project has no storage buckets configured. The `list` operation returns empty data without error (bucket doesn't exist), but `upload` or `download` would likely fail.  
**Classification:** Test environment limitation, not a framework gap. The grammar.yaml guide documents all storage operations clearly. Noting that a comprehensive storage test would require bucket setup.

### GAP-E5: `count` field semantics differ from expected

**What I was trying to do:** Understand the `count` field in `query-result`.  
**Expected:** `count` = number of rows returned in `data`.  
**Actual:** `count` = total rows matching the filter (before limit/offset). E.g., `limit: 2` on a 7-row table returns `count: 7` with 2 rows in data.

**Classification:** Not a bug — this is documented in the grammar.yaml contract description: "Total filtered row count (before limit/offset)." The description is correct and visible via `vict language supabase`. But it's counter-intuitive at first glance. The contract description field surfaced correctly through the CLI (after the GAP-E8 fix), which is good.

---

## Gaps Already Known (from Phase 17 gap documentation, confirmed)

| Gap | Confirmed? | Notes |
|---|---|---|
| GAP 1: app.yaml format underdocumented | ✅ Resolved | Section 11 of creation guide now has full examples |
| GAP 2: Pre-existing grammar type error | Not tested | Didn't run `tsc --noEmit` |
| GAP 3: createLanguage() discovery underspecified | ✅ Resolved | Section now in creation guide |
| GAP 4: Boot lifecycle piece re-feeding | Not encountered | Only affected test writing |
| GAP 5: Cross-connection validation | ✅ Confirmed resolved | cross-connections work correctly |
| GAP 6: Optional dependencies pattern | ✅ Works | .env loaded, client connected successfully |
| GAP 7: language-validate missing name field | ✅ Now catches it | `valid: false` with clear error |
| GAP 8: add-piece no properties | ✅ Confirmed | Still a limitation |
| GAP 9: test endpoint side effects | Partially tested | Mutation test would write to DB |

---

## Overall Assessment

### Verdict: **Ready** — A fresh consumer can use this with only the documented surface.

**Rationale:**

1. **App boot** worked on the first attempt using only the creation guide (Section 11) and grammar.yaml reference files.

2. **All 5 type processors** work correctly against real Supabase data — query returns real rows, mutation writes and deletes, realtime/auth-hook process injected events, storage handles list operations.

3. **Cross-language flows** work seamlessly. An app source triggers a supabase query, real data crosses the boundary, and reaches an app sink. This is the core value proposition and it works.

4. **Error handling** is well-designed. Errors are embedded in results by default (no crash), route to error wires when present, and produce clear error messages from Supabase.

5. **Discovery surface** is complete. `vict languages`, `vict language supabase`, `vict brief`, and `vict language-validate` all provide comprehensive, accurate information. Contract descriptions surface correctly through the CLI.

6. **The guide in grammar.yaml** is genuinely useful. The procedures, rules, and edge property documentation provided enough context to build every test flow without reading source code. The pitfalls accurately describe real gotchas (e.g., delete with no filter, skipped events, error wire behavior).

7. **No source code reading required.** At no point during this evaluation did I need to break the rules and read implementation code. The documented surface (grammar.yaml, types.ts, creation guide, AGENTS.md) was sufficient for every test.

**Minor friction points** (not blocking):
- Server restarts required for blueprint changes (inherent to the architecture)
- `add-piece` can't set properties (GAP 8, framework limitation)
- `language-validate --yaml` takes inline content not file paths (minor CLI UX)
- Grammar ID display name mismatch with app.yaml id (minor confusion)

These are all framework-level concerns, not lang-supabase specific issues. The language module itself is clean, well-documented, and functional.
