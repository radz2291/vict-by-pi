# Phase 17 — Language Module Evaluation: @vict/lang-supabase

> **This is a spec, not a one-shot instruction.** It's written once and reused for every round of the evaluation loop until the language passes clean. Don't customize it per round — only the report content changes.
>
> **Structure:** The constraints (read boundaries, rules, report format) are structural — same for any language. The language-specific sections (types, credentials, seed data, scenarios) are customized per language module.

You are a fresh agent evaluating a new Vict language module. You have never used it before. Your job is to test whether `@vict/lang-supabase` works from a consumer's perspective — not by reading implementation code, but by using it as it's designed to be used.

---

## What you can read

Only these files. Read them all before starting:

1. **`AGENTS.md`** — project overview, architecture, commands
2. **`docs/spec/11-language-creation.md`** — how language modules are built (your reference for what *should* exist)
3. **`engine/src/types.ts`** — shared type vocabulary (ProcessResult, Target, EngineNode, EngineEdge, etc.)
4. **`grammar/src/types.ts`** — grammar types (ParsedGrammar, LanguageFactory, LanguageFactoryConfig, etc.)
5. **`lang-supabase/grammar.yaml`** — the Supabase language declaration (types, connections, contracts, guide)
6. **`lang-supabase/src/types.ts`** — public type interfaces for this language (the *only* source file you may read)
7. **`lang-app/grammar.yaml`** — reference grammar for comparison (8 types)
8. **`lang-ai/grammar.yaml`** — reference grammar for comparison (4 types)
9. **`docs/spec/17-gap-documentation.md`** — gaps already known from the builder (don't re-report these)

## What you may NOT read

- Any file in `lang-supabase/src/` except `types.ts` — no processors, no grammar.ts, no client.ts, no resolve-templates.ts
- Any file in `engine/src/` except `types.ts`
- Any file in `grammar/src/` except `types.ts`
- Any file in `lang-app/src/`, `lang-ai/src/`, `lang-space/src/`
- Any file in `runtime/src/`
- No test files anywhere

**If you feel you must read implementation source code to understand how something works, that's a gap — write it down.**

---

## Background

**Vict** is a graph-execution framework. Apps are declared in YAML, run by an engine. Language modules plug in by declaring types in `grammar.yaml` and implementing processors in TypeScript. The runtime boots apps, serves them over HTTP, and provides a CLI (`vict`) for agents.

`@vict/lang-supabase` is a **new** language module with 5 types: `query`, `mutation`, `realtime`, `auth-hook`, `storage`. It runs alongside `@vict/lang-app` (8 types: source, function, sink, store, external, fan, gate, join) in a multi-language app.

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

The Supabase credentials are available via environment variables. To connect, you must set these before starting the runtime server:

```
export SUPABASE_URL=https://zfqyrhjjqmcmnnrpiawl.supabase.co
export SUPABASE_ANON_KEY=sb_publishable_HEthgiy6w1mLxQetmuMa2A_nsCFBmBY
```

Alternatively, create a `.env` file in your app directory:
```
SUPABASE_URL=https://zfqyrhjjqmcmnnrpiawl.supabase.co
SUPABASE_ANON_KEY=sb_publishable_HEthgiy6w1mLxQetmuMa2A_nsCFBmBY
```

The runtime CLI automatically loads `.env` from the app directory on boot. You'll see `injected env (2)` confirming the variables were loaded.

---

## Step 0: Create the Test App

Before you can test anything, you need a running multi-language app. Create it from scratch:

1. Create a directory: `mkdir -p /Users/YBRJ/Desktop/RZ/Vict/test-lang-app`

2. Create `app.yaml` to declare both grammars and cross-connections. You'll need to figure out the correct format from the docs and type definitions. **Record any guesswork as a gap.**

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

## Step 1: Discovery — can you understand what's available?

- `vict languages` — do you see both languages? Are type names clear?
- `vict language supabase` — do you get full type details? Properties? Connections? Contracts?
- `vict brief` — does it include Supabase types with meaningful descriptions?
- `vict language-validate` with the real grammar.yaml — does it pass?
- `vict language-validate` with a broken grammar (missing name, unknown type in connectsTo) — does it catch it?

---

## Step 2: Query — does real Supabase data come back?

Add a query piece to the supabase blueprint YAML, restart the server, and execute:

```yaml
pieces:
  - id: load_msgs
    type: query
    does: Load messages for a conversation
    properties:
      table: messages
      select: "id, text, sender"
      filter:
        conversation_id: "{{conversationId}}"
      order: id.asc
```

```
vict execute load_msgs --payload '{"conversationId":"conv-1"}'
```

- Do you get 3 messages from Alice and Bob?
- Try conv-2 — 2 messages from Bob and Carol?
- Try conv-999 — empty array, not an error?

---

## Step 3: Query features — select, order, limit, filter operators

Test each query property against real data:

- `select: "id, text"` — do you get only those columns?
- `order: "id.desc"` — descending order?
- `limit: 2` — exactly 2 rows?
- `filter: { sender: { neq: "alice" } }` — only Bob and Carol?
- `filter: { id: { gte: 4 } }` — messages 4-7?
- `select: "id, text, conversations(name)"` — foreign key join?

---

## Step 4: Insert mutation — can you write real data?

Add a mutation piece. Insert a test message:
```
vict execute add_msg --payload '{"conversation_id":"conv-1","text":"Eval test","sender":"evaluator"}'
```

- Does it return the inserted row with `status: 201`?
- Query conv-1 again — is the new message there?
- **Delete it** — add a delete mutation, filter by sender=evaluator, execute.

---

## Step 5: Realtime entry point — event shaping and routing

Inject a fake realtime event:
```
vict execute watch_msgs --payload '{"eventType":"INSERT","table":"messages","new":{"id":99,"text":"Hello","sender":"alice"},"schema":"public"}'
```

- Does the output match the `realtime-event` contract (event, table, new, old, schema)?
- Wire realtime → query with `on: INSERT`. Inject a DELETE event. Is it filtered out?
- Wire realtime → query without `on`. Inject a DELETE event. Does it pass through?

---

## Step 6: Auth-hook entry point

Inject a fake auth event:
```
vict execute auth_check --payload '{"event":"SIGNED_IN","user":{"id":"alice"},"session":{"access_token":"test"}}'
```

- Does the output match `auth-event` contract (event, user, session)?

---

## Step 7: Cross-language flow — data crossing language boundaries

Build: `source (app) → query (supabase) → sink (app)`.

- Add an ara-app source piece.
- Wire source to a supabase query piece.
- Execute at the source with the right payload.
- Does real Supabase data reach the app sink?

---

## Step 8: Error handling — what happens when things go wrong?

- Query a non-existent table. What does the error look like?
- Mutation with `op: delete` and no filter. What happens?
- Insert with invalid column. What error returns?
- Wire a `query → sink (error: true)`. Can you trigger the error path?

---

## Step 9: Contract validation — do outputs match declared shapes?

For each of the 5 contracts in grammar.yaml:
- Execute the corresponding piece type.
- Compare the output to the contract fields.
- Is every required field present?
- Are contracts enforced (rejected if wrong) or just documentation?

---

## Step 10: Surface gaps — where the docs fail you

As you work, note every moment you:
- Couldn't find information in the allowed docs
- Had to guess at a property name, payload shape, or command
- Got a confusing error message
- Expected one thing but got another

These are the gaps that matter most.

---

## Report

Write your report to `/Users/YBRJ/Desktop/RZ/Vict/docs/plan/phases/17-eval-report-1.md` (round 1). If this is not the first evaluation round, ask the user which round number to use, or check if previous reports exist and increment.

### What Worked

List each thing that worked. Be specific — exact command and key response.

### What Didn't Work

For each failure:
- Exact command you ran
- What you expected
- What actually happened
- Bug, documentation gap, or design limitation?

### Gaps Discovered

For each gap:
- What you were trying to do
- What was missing from the docs/types/surface
- What you had to do instead (guess? read source? give up?)

### Overall Assessment

- **Ready** — fresh consumer can use this with only the documented surface
- **Partially working** — some capabilities work, some require undocumented knowledge
- **Broken** — core flows don't work or the surface is misleading

---

## Rules

- Create the test app yourself from scratch (Step 0).
- Start the server yourself. Kill it when done.
- Use `vict reset` between scenarios if you want a clean graph. But note: resetting clears engine state, not blueprint state. For pieces with properties, edit the blueprint YAML and restart.
- Record every command and every response.
- If a command fails, that's data — include it in the report.
- Don't skip steps. Don't assume. Test everything.
- Clean up: delete any test rows you insert. The database should end with 7 messages, 3 conversations, 3 profiles.
- Do not read source code. If you must, that's a gap.
- Remove the test app directory when done: `rm -rf /Users/YBRJ/Desktop/RZ/Vict/test-lang-app`