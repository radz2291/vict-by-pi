# Phase 17 — Playbook Evaluation Report 4

**Evaluator:** Fresh agent (no prior exposure to lang-supabase playbooks)  
**Date:** 2026-05-28  
**Scope:** `@vict/lang-supabase` playbook catalog (5 playbooks, 8 variants)  
**Test environment:** Real Supabase project (zfqyrhjjqmcmnnrpiawl), live data  

---

## What Worked

### Step 0: Test app creation
- Created `app.yaml` with both `app` and `supabase` grammars, 13 cross-connections, and empty blueprints
- Server booted successfully with both languages: `app` (8 types) + `supabase` (5 types)
- 13 playbooks discovered on boot (8 from lang-app + 5 from lang-supabase)

### Step 1: Discovery — all playbooks found via `vict playbooks`
All 5 Supabase playbooks discovered through tag search:

| Playbook | Tags | `when` description clear? |
|---|---|---|
| `query-with-error-handling` | source, query, sink, function, error-handling, cross-language | ✅ |
| `mutation-flow` | source, mutation, sink, function, error-handling, cross-language | ✅ |
| `realtime-triggered-query` | realtime, query, sink, cross-language | ✅ |
| `auth-triggered-action` | auth-hook, function, mutation, sink, cross-language | ✅ |
| `file-upload-with-metadata` | source, storage, mutation, sink, error-handling, cross-language | ✅ |

All 5 Supabase types (query, mutation, realtime, auth-hook, storage) discoverable by tag. All cross-language tagged.

### Step 2: Playbook entries — all readable and complete
- Every `${variable}` listed in `choices` — no orphan variables
- Reasoning explains *why* each piece exists with decision points
- All piece types match `grammar.yaml` exactly
- Important warnings included (e.g., "NEVER wire realtime directly to mutation")
- Variant `when` descriptions are clear and distinguishable

### Step 3: Build from playbooks — all 5 produce working graphs

| Playbook | buildPlan | Execution | Result |
|---|---|---|---|
| **query-with-error-handling** | `allApplied: true` (4 pieces, 3 wires) | Queried messages filtered by `conversation_id` | 3 messages for conv-1 ✅ |
| **mutation-flow** | `allApplied: true` (4 pieces, 3 wires) | Inserted test message (id=29), then deleted it | Status 201/200 ✅ |
| **realtime-triggered-query** | `allApplied: true` (3 pieces, 2 wires) | Fake INSERT event → query conversations using `{{new.conversation_id}}` | Returned "Alice & Bob" ✅ |
| **auth-triggered-action** | `allApplied: true` (4 pieces, 3 wires) | Fake SIGNED_IN event → map `{{user.id}}` → mutation update profiles | Status 200 ✅ |
| **file-upload-with-metadata** | `allApplied: true` (5 pieces, 5 wires) | Upload file to `test-uploads` bucket | Storage result with path ✅ |

Note: Storage test required service role key in config to create/access the bucket (see Gaps section). The upload-only variant also tested successfully — file uploaded, result returned via sink.

### Step 4: Variants — all 8 merge correctly

| Playbook | Variant | Merge Correct? | Graph Makes Sense? |
|---|---|---|---|
| query-with-error-handling | `write-error-to-store` | ✅ | Error function → store + write function |
| query-with-error-handling | `query-no-error-handling` | ✅ | 3 pieces, no error wire |
| realtime-triggered-query | `realtime-triggered-mutation` | ✅ | Query → map + mutation chain |
| realtime-triggered-query | `realtime-with-event-routing` | ✅ | Added DELETE branch with `on: DELETE` |
| auth-triggered-action | `auth-load-user-data` | ✅ | Mutation → query (reads instead of writes) |
| auth-triggered-action | `auth-with-event-routing` | ✅ | Added sign-out branch with `on: SIGNED_OUT` |
| file-upload-with-metadata | `upload-only` | ✅ | Removed mutation tracking, wired upload→output |
| mutation-flow | `mutation-no-error-handling` | ✅ | Removed error pieces/wires |

**Two variants executed with real data:**
1. **query-no-error-handling** — queried conv-2, got 2 messages. ✅
2. **auth-with-event-routing** — sign-in branch executed (mutation update profiles, status 200). ⚠️ Sign-out branch also fired on SIGNED_IN (see Gaps).

### Step 5: Complete app built from playbooks alone
Built a 2-flow mini-app using two separate `build-plan` calls:
1. **query-with-error-handling** → source → query messages → sink (+ error handler)
2. **mutation-flow** → source → insert message → sink (+ error handler)

Executed both flows:
- Query returned 2 messages for conv-3
- Mutation inserted message (id=30), verified via second query (3 messages)
- Deleted test message via another build-plan (status 200)

**No manual `add-piece` or `add-wire` needed.** Everything from playbooks.

### Step 6: Coverage — all 4 categories satisfied
1. **Per-type:** All 5 types appear in at least one playbook ✅
2. **Entry points:** Both `realtime` and `auth-hook` have downstream patterns (including variants) ✅
3. **Error handling:** All 3 side-effect types (query, mutation, storage) have error-handling in base graphs ✅
4. **Cross-language:** All 5 playbooks tagged `cross-language` ✅

---

## What Didn't Work

### 1. `on` edge property doesn't filter auth events at runtime

**Command:** `vict execute auth-event --payload '{"event": "SIGNED_IN", ...}'`  
**Context:** `auth-triggered-action` with `auth-with-event-routing` variant applied. Graph has two branches from auth-hook: main branch (no `on`) and sign-out branch (`on: "SIGNED_OUT"`).  
**Expected:** SIGNED_IN event routes only to the main branch. Sign-out branch ignores it.  
**Actual:** SIGNED_IN event fired BOTH branches. The sign-out transform and function both received the SIGNED_IN event.  
**Verdict:** Possible engine-level issue — the `on` edge property may not be enforced as a runtime filter for auth-hook events. Could also be that the auth-hook `event: "*"` bypasses the `on` filter. This needs investigation to determine if it's a playbook design issue or an engine limitation.

### 2. Storage test required service role key

**Context:** Testing `file-upload-with-metadata` playbook  
**Expected:** Anon key should work for storage operations (per grammar.yaml guide: "Anon key is safe for client-side use — RLS policies enforce security.")  
**Actual:** Bucket creation requires service role key. Anon key gets "new row violates row-level security policy" when creating buckets. The anon key also can't list buckets. After creating the bucket with service role, anon key couldn't upload (no storage RLS policy).  
**Workaround:** Added `config` with service role key to app.yaml grammar entry.  
**Verdict:** Not a playbook bug — this is expected Supabase behavior. Storage buckets and policies need to be set up before the anon key can use them. The playbook itself works correctly once the bucket exists and has appropriate policies. This is an infrastructure prerequisite, not a playbook gap.

---

## Gaps Discovered

### Gap 1: No playbook for storage operations without metadata tracking (mild)

The `upload-only` variant of `file-upload-with-metadata` handles this, but it's only accessible as a variant. An agent searching for a simple "upload a file" pattern might not think to look at `file-upload-with-metadata` and then check its variants.

**Severity:** Low. The `when` description of the variant is clear enough.

### Gap 2: `on` edge property behavior unclear for auth-hook (moderate)

The `auth-with-event-routing` variant adds wires with `on: "SIGNED_OUT"`, implying runtime event filtering. But during testing, the `on` property didn't filter — all events flowed to all branches. This creates a misleading playbook pattern.

**Impact:** Agents building auth flows with event routing will get unexpected behavior where sign-out handlers fire on every auth event.

**What I had to do instead:** Noted the behavior and continued testing. Did not read source code to determine root cause (per evaluation rules).

### Gap 3: No guidance on storage bucket prerequisites (minor)

The playbooks don't mention that storage operations require a pre-existing bucket with appropriate RLS policies. The `file-upload-with-metadata` playbook assumes the bucket exists and is writable.

**Severity:** Low. The grammar.yaml guide mentions bucket setup, but the playbook itself could note this prerequisite in its `reasoning`.

### Gap 4: Template syntax easy to get wrong in buildPlan (minor)

I made a typo `{{payload.conversationId)` (missing closing `}}`) which caused the query to return 0 results instead of an error. The template was passed through as a literal string, silently failing.

**Severity:** Low. Not a playbook issue — it's an agent error. But the playbook reasoning could explicitly remind about double-brace syntax.

---

## Overall Assessment

### ✅ Ready

A fresh agent can build working Supabase flows using only playbooks + grammar.yaml. No source code reads required.

**Evidence:**
- All 5 playbooks discovered via `vict playbooks` tag search
- All 5 playbooks understood from `reasoning`, `choices`, and `graph` alone
- All 5 playbooks applied successfully via `vict build-plan`
- All 5 playbooks executed against real Supabase data with correct results
- All 8 variants merge correctly (verified via `--variant` flag)
- Complete 2-flow app built using only playbooks (query + mutation)
- Full coverage across all 4 categories (per-type, entry point, error handling, cross-language)

**One moderate concern:** The `on` edge property behavior with auth-hook events needs investigation. If it's not filtering at runtime, the `auth-with-event-routing` and `realtime-with-event-routing` variants produce misleading patterns. This should be verified and either fixed in the engine or documented as a known limitation.

**Test data cleanup:** Database restored to original state (7 messages, 3 conversations, 3 profiles). Test bucket deleted.

---

## Fix Summary (Applied 2026-05-28)

### Fixed: Gap 2 — `on` edge property not passed through buildPlan

**Root cause:** The playbook YAML uses `on: SIGNED_OUT` on wires. But the operator's `WireDef` type only had `condition`, and `toEngineBatch` mapped `wire.condition` → `edge.properties.on`. When an agent sent `on: "SIGNED_OUT"` in a wire via `buildPlan`, the `on` field was silently ignored — the edge was created without the `on` property, so the auth-hook/realtime processors saw no filter and delivered to all branches.

**Fix:** Added `on` as an explicit field on `WireDef` and `PlaybookWire` types. Updated `toEngineBatch` to check both `wire.on` and `wire.condition` (backward compat). Now `on: "SIGNED_OUT"` in a buildPlan wire correctly maps to `edge.properties.on` and is enforced by the auth-hook and realtime processors.

**Files:** `agent/src/types.ts`, `agent/src/operator.ts`

### Fixed: Gap 3 — Storage bucket prerequisites

**Root cause:** Playbook didn't mention that buckets must exist with proper RLS policies before uploads work.

**Fix:** Added `PREREQUISITE` note to `file-upload-with-metadata` playbook reasoning about bucket creation (requires service role key) and RLS policy setup.

**File:** `lang-supabase/playbooks/storage.yaml`

### No fix needed: Gap 1 — Standalone upload playbook

**Verdict:** The `upload-only` variant covers this. The `when` description is clear enough.

### No fix needed: Gap 4 — Template syntax typo

**Verdict:** Agent error, not a framework issue. Not worth adding syntax reminders to every playbook.

### Test Results

- `agent`: 300/300 passing (no regressions)
- `lang-supabase`: 81/81 passing (no regressions)
- `runtime`: 257/257 passing (no regressions)
