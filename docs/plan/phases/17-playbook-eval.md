# Phase 17 — Playbook Evaluation: @vict/lang-supabase

> **This is a spec, not a one-shot instruction.** It's written once and reused for every round of the playbook evaluation loop until all playbooks pass clean. Don't customize it per round — only the report content changes.

You are a fresh agent evaluating the playbooks for `@vict/lang-supabase`. You have never used these playbooks before. Your job is to test whether the playbook catalog lets you build working Supabase flows using only `vict playbooks` + `vict build-plan` — not by reading implementation code or manually wiring pieces.

---

## What you can read

Only these files. Read them all before starting:

1. **`AGENTS.md`** — project overview, architecture, commands
2. **`docs/spec/09-playbook.md`** — playbook format reference (field types, YAML structure, variant mechanics)
3. **`docs/spec/13-playbook-creation.md`** — playbook creation guide (coverage categories, evaluation methodology)
4. **`lang-supabase/grammar.yaml`** — the Supabase language declaration (types, connections, contracts, guide)
5. **`lang-app/grammar.yaml`** — reference grammar (source, function, sink, etc. — types used in cross-language playbooks)
6. **`lang-supabase/src/types.ts`** — public type interfaces (the *only* source file you may read)

## What you may NOT read

- Any playbook YAML file directly (`lang-supabase/playbooks/*.yaml`) — you discover playbooks through `vict playbooks` and `vict playbook <name>` only
- Any file in `lang-supabase/src/` except `types.ts`
- Any file in `engine/src/` or `grammar/src/`
- Any file in `lang-app/src/`, `lang-ai/src/`, `lang-space/src/`
- Any file in `runtime/src/`
- No test files anywhere
- No previous evaluation reports (you're fresh)

**If you feel you must read implementation source code or the raw playbook YAML to understand how something works, that's a gap — write it down.**

---

## Background

**Vict** is a graph-execution framework. Playbooks encode reusable graph patterns as YAML data — when to use them, why each piece exists, what the agent must decide, and how variants modify the structure. An agent discovers playbooks via `vict playbooks`, reads details via `vict playbook <name>`, resolves `${variables}` to concrete values, and applies the plan via `vict build-plan`.

`@vict/lang-supabase` has 5 types: `query`, `mutation`, `realtime`, `auth-hook`, `storage`. It runs alongside `@vict/lang-app` (8 types). The playbooks for lang-supabase are cross-language — they use source/sink from lang-app + supabase types.

The test app connects to a **real Supabase project** with live data. This is not a mock.

---

## Supabase Test Database

The Supabase project has these tables with seed data:

### `messages` (7 rows)

| id | conversation_id | text | sender |
|---|---|---|---|
| 1 | conv-1 | Hey, how are you? | alice |
| 2 | conv-1 | Great! Working on the new feature. | bob |
| 3 | conv-1 | Nice, let me know if you need help. | alice |
| 4 | conv-2 | Meeting at 3pm today? | bob |
| 5 | conv-2 | Sounds good to me | carol |
| 6 | conv-3 | I uploaded the new mockups | alice |
| 7 | conv-3 | Looks great! | bob |

### `conversations` (3 rows)

| id | name |
|---|---|
| conv-1 | Alice & Bob |
| conv-2 | Project Team |
| conv-3 | Design Review |

### `profiles` (3 rows)

| id | email | display_name |
|---|---|---|
| alice | alice@example.com | Alice |
| bob | bob@example.com | Bob |
| carol | carol@example.com | Carol |

All tables have RLS enabled with anonymous access policies. You can read, insert, update, and delete with the anon key.

**Clean up after yourself.** If you insert test rows, delete them before finishing. The database should end with the same 7 messages, 3 conversations, 3 profiles.

---

## Supabase Credentials

The Supabase credentials are available via environment variables:

```
export SUPABASE_URL=https://zfqyrhjjqmcmnnrpiawl.supabase.co
export SUPABASE_ANON_KEY=sb_publishable_HEthgiy6w1mLxQetmuMa2A_nsCFBmBY
```

Or create a `.env` file in your app directory:
```
SUPABASE_URL=https://zfqyrhjjqmcmnnrpiawl.supabase.co
SUPABASE_ANON_KEY=sb_publishable_HEthgiy6w1mLxQetmuMa2A_nsCFBmBY
```

The runtime CLI automatically loads `.env` from the app directory on boot.

---

## Step 0: Create the Test App

Before you can test playbooks, you need a running multi-language app. Create it from scratch:

1. Create a directory: `mkdir -p /Users/YBRJ/Desktop/RZ/Vict/test-lang-app`

2. Create `app.yaml` to declare both grammars and cross-connections. You'll need to figure out the correct format from `AGENTS.md` and the grammar files. **Record any guesswork as a gap.**

3. Create empty blueprint files for each grammar.

4. Start the server:
   ```
   cd /Users/YBRJ/Desktop/RZ/Vict && npx tsx runtime/src/cli.ts ./test-lang-app --port=4321
   ```

5. Verify both languages loaded:
   ```
   cd /Users/YBRJ/Desktop/RZ/Vict/agent && npx tsx src/cli.ts --port=4321 languages
   ```

6. You should see `app` (8 types) and `supabase` (5 types). If not, debug and fix.

**Everything from here assumes the server is running and both languages are loaded.**

---

## Step 1: Discovery — can you find the playbooks?

- `vict playbooks` — do you see lang-supabase playbooks in the catalog?
- `vict playbooks --format compact` — are names, tags, and `when` descriptions clear?
- For each Supabase type (query, mutation, realtime, auth-hook, storage): does searching the tags find at least one playbook?
- Are `cross-language` playbooks tagged as such?

**Record:** Could you find every type? Was it clear which playbook matches which task? Were any tags confusing?

---

## Step 2: Read playbook entries — can you understand them?

For each playbook you found in Step 1:

- `vict playbook <name>` — does it return the full entry?
- Is the `reasoning` section clear? Does it explain *why* each piece exists, not just *what*?
- Are all `${variables}` listed in `choices`? Can you figure out what to fill in without guessing?
- Are the piece types correct? (match against grammar.yaml types)
- Are variants listed with clear `when` descriptions?

**Record:** Any variable without a clear choice? Any reasoning that doesn't explain the decision? Any type that doesn't match grammar.yaml?

---

## Step 3: Build from playbooks — do they produce working graphs?

For each playbook, resolve the `${variables}` and apply via `vict build-plan`. You must construct the GraphPlan JSON yourself based on the playbook's graph and choices.

### 3a. query-with-error-handling

1. Read the playbook: `vict playbook query-with-error-handling`
2. Create a plan that queries the `messages` table filtered by `conversation_id`, with error handling
3. Apply: `vict build-plan --plan '<your GraphPlan JSON>'`
4. Execute at the source piece with `{"conversationId": "conv-1"}`
5. Do you get 3 messages?
6. Clean up: `vict reset`

### 3b. mutation-flow

1. Read the playbook: `vict playbook mutation-flow`
2. Create a plan that inserts a test message into `messages`
3. Apply and execute
4. Verify the message exists (query the table)
5. Delete the test message
6. Clean up

### 3c. realtime-triggered-query

1. Read the playbook: `vict playbook realtime-triggered-query`
2. Create a plan: realtime watching `messages` for INSERT events → query conversations
3. Apply
4. Execute at the realtime piece with a fake INSERT event payload
5. Does the query fire? Does it return data?
6. Clean up

### 3d. auth-triggered-action

1. Read the playbook: `vict playbook auth-triggered-action`
2. Create a plan: auth-hook for SIGNED_IN → mutation to update profile
3. Apply
4. Execute at the auth-hook piece with a fake SIGNED_IN event
5. Does the mutation fire?
6. Clean up

### 3e. file-upload-with-metadata

1. Read the playbook: `vict playbook file-upload-with-metadata`
2. Create a plan: source → storage upload → mutation to track
3. Apply
4. Execute with fake file data
5. Does the storage piece process? Does the chain work?
6. Clean up

### 3f. realtime-passthrough

1. Read the playbook: `vict playbook realtime-passthrough`
2. Create a plan: realtime watching `messages` for INSERT → map function extracting `id`, `text`, `sender` from `{{new.*}}` → sink
3. Apply
4. Execute at the realtime piece with a fake INSERT event payload containing `new: {id, conversation_id, text, sender}`
5. Does the map function extract the correct fields? Does the sink receive clean row data (not the raw event envelope)?
6. Clean up

### 3g. auth-multi-load

1. Read the playbook: `vict playbook auth-multi-load`
2. Create a plan: auth-hook for SIGNED_IN → map extracting user ID → [query profiles, query conversations] → [sink, sink]
3. Apply
4. Execute at the auth-hook piece with a fake SIGNED_IN event for user alice
5. Do both queries fire? Does the profile query return alice's data? Does the conversations query return all 3 conversations?
6. Clean up

**Record:** Did `buildPlan` succeed for each? Did all pieces and wires get created? Did execution produce expected results?

---

## Step 4: Variants — do they merge correctly?

For each variant in the playbooks, test the variant merge:

- `vict playbook query-with-error-handling --variant write-error-to-store` — does it return a merged graph? Is the error function replaced with a store + write function?
- `vict playbook query-with-error-handling --variant query-no-error-handling` — does it return a graph with no error pieces?
- `vict playbook realtime-triggered-query --variant realtime-triggered-mutation` — does it swap query for mutation?
- `vict playbook realtime-triggered-query --variant realtime-with-event-routing` — does it add the DELETE branch?
- `vict playbook realtime-triggered-query --variant realtime-with-update-branch` — does it add an UPDATE branch with map → mutation → sink?
- `vict playbook realtime-passthrough --variant realtime-with-event-routing` — does it add a DELETE branch with its own map and sink?
- `vict playbook realtime-passthrough --variant realtime-to-mutation` — does it replace sink with mutation + sink?
- `vict playbook auth-triggered-action --variant auth-load-user-data` — does it swap mutation for query?
- `vict playbook auth-triggered-action --variant auth-with-event-routing` — does it add the sign-out branch?
- `vict playbook auth-multi-load --variant auth-multi-load-with-write` — does it replace the second query with a mutation?
- `vict playbook file-upload-with-metadata --variant upload-only` — does it remove the tracking mutation?
- `vict playbook mutation-flow --variant mutation-no-error-handling` — does it remove error handling?

For at least **two** variants, apply the merged graph via `vict build-plan` and verify execution works.

**Record:** Did the merged graph make sense? Were removed pieces actually removed? Were added pieces correct? Any variant that produces a broken graph?

---

## Step 5: Build a complete app using only playbooks

Build a working mini-app using multiple playbooks together. No manual `add-piece` or `add-wire` — everything comes from `vict build-plan`.

The app should:
1. Have a source that triggers a query to load messages for a conversation
2. Have a source that triggers a mutation to insert a new message
3. Execute both flows with real data
4. Verify results against the seed data

**Record:** Could you build a complete app without any manual graph editing? What was missing?

## Step 5b: Build a messaging app (WhatsApp clone)

Using only playbooks, build the core flows of a messaging app. This tests whether the playbook catalog covers a realistic multi-flow application end-to-end.

The app should have these flows, each built from a separate `build-plan` call:
1. **Load messages** — `query-with-error-handling`: source → query messages for a conversation (ordered by id)
2. **Send message** — `mutation-flow`: source → insert message into messages table
3. **Receive message live** — `realtime-passthrough`: realtime watching messages for INSERT → map `{{new.*}}` → sink
4. **Sign in → load data** — `auth-multi-load`: auth-hook SIGNED_IN → map `{{user.id}}` → [query profiles, query conversations] → [sink, sink]

After building all four flows:
1. Execute the sign-in flow with `user.id = "alice"`. Verify both profile and conversations load.
2. Execute the load-messages flow with `conversationId = "conv-1"`. Verify 3 messages returned.
3. Execute the send-message flow to insert a test message. Verify it was inserted.
4. Execute the receive-message realtime flow with a fake INSERT event. Verify the map extracts clean row data.
5. Delete the test message. Verify 7 messages remain.

**Record:** Could you build a 4-flow messaging app using only playbooks? Which flows required improvisation beyond what the playbooks provided?

---

## Step 6: Coverage gaps — is anything missing?

After testing all playbooks, check the four coverage categories from `docs/spec/13-playbook-creation.md` Section 6:

1. **Per-type:** every type in grammar.yaml appears in at least one playbook's graph. Any missing?
2. **Entry point:** realtime and auth-hook are entry points. Do they have downstream patterns showing what to wire after them?
3. **Error handling:** query, mutation, and storage have `sideEffects: full`. Do they have error-handling playbooks or variants?
4. **Cross-language:** all lang-supabase playbooks use types from lang-app. Are they tagged `cross-language`?

**Record:** Any type without coverage? Any entry point without a downstream pattern?

---

## Step 7: Surface gaps — where the playbooks fail you

As you work, note every moment you:
- Couldn't find a playbook for a task you expected to be covered
- Couldn't understand the reasoning or choices
- Had to read source code or raw YAML to figure something out
- A `buildPlan` failed and you didn't know why
- A variant produced a confusing or broken graph
- Expected one thing but got another

These are the gaps that matter most.

---

## Report

Write your report to `docs/plan/phases/17-playbook-eval-report-1.md` (round 1). If this is not the first playbook evaluation round, ask the user which round number to use, or check if previous playbook reports exist and increment.

### What Worked

List each playbook and variant that worked. Be specific — exact playbook name, exact `buildPlan` command, exact results.

### What Didn't Work

For each failure:
- Exact command you ran
- What you expected
- What actually happened
- Bug, documentation gap (reasoning/choices unclear), or design issue?

### Gaps Discovered

For each gap:
- What you were trying to do
- What was missing from the playbook surface (tags, reasoning, choices, variants, coverage)
- What you had to do instead (guess? read source? build manually? give up?)

### Overall Assessment

- **Ready** — fresh agent can build working Supabase flows using only playbooks, no source code reads
- **Partially working** — some playbooks work, some require undocumented knowledge or manual graph editing
- **Broken** — playbooks don't produce working graphs or the catalog is misleading

---

## Rules

- Create the test app yourself from scratch (Step 0).
- Start the server yourself. Kill it when done.
- Discover playbooks through `vict playbooks` and `vict playbook <name>` only — don't read the YAML files directly.
- Use `vict reset` between scenarios if you want a clean graph.
- Record every command and every response.
- If a command fails, that's data — include it in the report.
- Don't skip steps. Don't assume. Test everything.
- Clean up: delete any test rows you insert. The database should end with 7 messages, 3 conversations, 3 profiles.
- Do not read source code or raw playbook YAML. If you must, that's a gap.
- Remove the test app directory when done: `rm -rf /Users/YBRJ/Desktop/RZ/Vict/test-lang-app`
