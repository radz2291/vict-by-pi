# Evaluator Prompt — @vict/lang-supabase

You are evaluating the Vict framework's language module system. You have never seen it before. Your job is to test whether a new language module (`@vict/lang-supabase`) works — not by reading implementation code, but by using it as it's designed to be used.

---

## What you can read

These are your ONLY sources. Read them all before starting:

1. **`AGENTS.md`** — project overview, architecture, commands, test locations
2. **`docs/spec/11-language-creation.md`** — the language creation guide (how to build a language)
3. **`engine/src/types.ts`** — shared type vocabulary (EngineNode, EngineEdge, ProcessResult, etc.)
4. **`grammar/src/types.ts`** — grammar type definitions (ParsedGrammar, LanguageFactory, etc.)
5. **`lang-supabase/grammar.yaml`** — the Supabase grammar declaration
6. **`lang-supabase/src/types.ts`** — public type interfaces for this language
7. **`lang-app/grammar.yaml`** — reference grammar (8 types, for comparison)
8. **`lang-ai/grammar.yaml`** — reference grammar (4 types, for comparison)
9. **`docs/spec/17-gap-documentation.md`** — known gaps from the builder's perspective (so you don't re-report these; find NEW gaps)

## What you may NOT read

- Any file in `lang-supabase/src/` except `types.ts` (no processors, no grammar.ts, no client.ts, no resolve-templates.ts)
- Any file in `engine/src/` except `types.ts`
- Any file in `grammar/src/` except `types.ts`
- Any file in `lang-app/src/`, `lang-ai/src/`, `lang-space/src/`
- Any file in `runtime/src/`
- No test files in `lang-supabase/test/`

If you feel you must read implementation source code to understand how something works, that's a gap — write it down.

---

## The System Under Test

**Vict** is a graph-execution framework where apps are declared in YAML and run by an engine. Language modules plug in by declaring types in `grammar.yaml` and implementing processors in TypeScript. The runtime boots apps, serves them over HTTP, and provides a CLI (`vict`) for agents to interact with running apps.

`@vict/lang-supabase` is a new language module with 5 types: `query`, `mutation`, `realtime`, `auth-hook`, `storage`. It's designed to run alongside `@vict/lang-app` (the existing app language with 8 types: source, function, sink, store, external, fan, gate, join).

The runtime server connects to a **real Supabase project** with live data (see Setup below).

---

## Supabase Test Database

The project has 3 tables with seed data:

### `messages`
| id | conversation_id | text | sender | created_at |
|---|---|---|---|---|
| 1 | conv-1 | Hey, how are you? | alice | ... |
| 2 | conv-1 | Great! Working on the new feature. | bob | ... |
| 3 | conv-1 | Nice, let me know if you need help. | alice | ... |
| 4 | conv-2 | Meeting at 3pm today? | bob | ... |
| 5 | conv-2 | Sounds good to me | carol | ... |
| 6 | conv-3 | I uploaded the new mockups | alice | ... |
| 7 | conv-3 | Looks great! | bob | ... |

### `conversations`
| id | name | created_at |
|---|---|---|
| conv-1 | Alice & Bob | ... |
| conv-2 | Project Team | ... |
| conv-3 | Design Review | ... |

### `profiles`
| id | email | display_name | created_at |
|---|---|---|---|
| alice | alice@example.com | Alice | ... |
| bob | bob@example.com | Bob | ... |
| carol | carol@example.com | Carol | ... |

All tables have RLS enabled with anonymous access policies for testing.

---

## Setup Instructions

1. Start the server:
   ```
   cd /Users/YBRJ/Desktop/RZ/Vict && npx tsx runtime/src/cli.ts ./test-lang-app --port=4321
   ```

2. You should see "injected env (2) from test-lang-app/.env" — this means Supabase credentials are loaded from `.env`.

3. Wait for "Vict listening on http://localhost:4321" in the output.

4. All CLI commands go through the agent CLI:
   ```
   cd /Users/YBRJ/Desktop/RZ/Vict/agent && npx tsx src/cli.ts --port=4321 <command>
   ```

5. Or via HTTP:
   ```
   curl http://localhost:4321/<endpoint>
   curl -X POST http://localhost:4321/<endpoint> -H 'Content-Type: application/json' -d '<json>'
   ```

6. When done, kill the server: `pkill -f "runtime/src/cli.ts.*4321"`

**Important:** The `.env` file at `test-lang-app/.env` contains `SUPABASE_URL` and `SUPABASE_ANON_KEY`. The runtime loads these automatically. The language module reads them from `process.env` as fallback when no explicit config is in `app.yaml`.

---

## Your Task

### 1. Understand the landscape

- Run `vict languages` and `vict language supabase`. What do you see? Is it complete? Is anything confusing?
- Run `vict brief`. Does it include Supabase types with meaningful descriptions?
- Check `GET /grammar` for the full connection rules. Can you figure out what connects to what?
- Try `vict language-validate` with the supabase grammar.yaml. Does it pass?
- Try `vict language-validate` with a deliberately broken grammar (missing name, bad connection). Does it catch real problems?

### 2. Build a same-domain flow (Supabase-only)

- Create a `realtime → query → mutation` flow using only Supabase types.
- Set proper properties on each piece (table, event, filter, etc.).
- Execute the flow by injecting a realtime event payload at the realtime piece.
- Does data reach the end? What shape is the data at each step?
- Check `vict event-log` after execution. Does it tell you what happened?

### 3. Build a cross-language flow (app ↔ Supabase)

- Create a `source (app) → query (supabase) → sink (app)` flow.
- The source is an ara-app type. The query is a supabase type. Wire them.
- Execute by injecting at the source with payload `{"conversationId": "conv-1"}`.
- Does the real Supabase data come back? Verify the results match the seed data above.
- Try with `conv-2` — should return 2 messages (Bob + Carol).
- Try with `conv-3` — should return 2 messages (Alice + Bob).
- Now try: `source → mutation → sink`. Insert a new message. Then query to verify it was inserted.
- Try: `source → storage → sink`. Does storage work? (Note: no storage buckets exist yet.)

### 4. Test dynamic filters (`{{payload.field}}` templates)

- Create a query piece with filter `conversation_id: "{{conversationId}}"`.
- Execute with payload `{"conversationId": "conv-1"}`.
- Does the template resolve? Do you get conv-1 messages only?
- What if the referenced field is missing from the payload? E.g., `{"otherField": "foo"}`.
- What if the payload has `conversationId: "conv-nonexistent"`?

### 5. Test query features

- **Select:** Create a query with `select: "id, text"` — do you get only those columns?
- **Order:** Create a query with `order: "id.desc"` — are results in descending order?
- **Limit:** Create a query with `limit: 2` — do you get exactly 2 rows?
- **Single:** Create a query with `single: true` and a filter that matches one row — do you get an object instead of an array?
- **Filter operators:** Create a query with filter `{ sender: { neq: "alice" } }` — do you get only non-Alice messages?
- **Join:** Create a query with `select: "id, text, conversations(name)"` — does the foreign key join work?

### 6. Test mutations

- **Insert:** Create a mutation with `op: insert`, table: messages. Execute with payload `{"conversation_id": "conv-1", "text": "Test message", "sender": "tester"}`. Does it return the inserted row?
- **Update:** Create a mutation with `op: update`, table: messages, filter: `{id: 1}`. Execute with payload containing new text. Does it update row 1?
- **Delete:** Create a mutation with `op: delete`, table: messages, filter: `{sender: "tester"}`. Does it delete the test rows?
- **Upsert:** Try an upsert with conflict on `id`. Does it insert-or-update?
- **Missing filter on update/delete:** What happens if you forget the filter?

### 7. Test realtime and auth-hook entry points

- Create a realtime piece. Inject a fake realtime event: `{"eventType": "INSERT", "table": "messages", "new": {"id": 99, "text": "Real!", "sender": "alice"}, "schema": "public"}`.
- Does it shape the output into the `realtime-event` contract?
- Try the `on` edge property: wire realtime → query with `on: INSERT`. Inject a `DELETE` event. Does it get filtered out?
- Create an auth-hook piece. Inject `{"event": "SIGNED_IN", "user": {"id": "alice"}, "session": {"access_token": "test"}}`.
- Does it shape into the `auth-event` contract?

### 8. Test edge properties and error handling

- Create an error wire from a query to a sink: `query → sink (error: true)`.
- Can you trigger the error path? (Try a query with an invalid table name.)
- Can you add properties like `on`, `carries`, `error` via `vict add-wire`?
- What if you wire in the wrong direction (sink → query)? Does the validator catch it?

### 9. Test the discovery surface

- Run `vict trace <query-id>`. Does it show the full upstream → downstream path?
- Run `vict state`. Does it show Supabase pieces correctly with their properties?
- Run `vict graph`. Does the YAML output include Supabase pieces and wires?
- Try `vict test <id>`. Does piece isolation testing work for a Supabase query?
- Run `vict language supabase`. Is the information complete? Missing anything?

### 10. Test error cases

- Add a query piece with no `table` property. Execute. What happens?
- Add a mutation with `op: delete` but no filter. Execute. What happens?
- Add a storage piece with no `op`. Execute. What happens?
- Try to add a piece with a type that doesn't exist (`bogus-type`). What error?
- Try to wire two pieces whose types aren't in `validConnections`. What error?
- Query a non-existent table (`fake_table`). What error comes back?

### 11. Validate contracts

- Look at the 5 contracts in grammar.yaml (query-result, mutation-result, realtime-event, auth-event, storage-result).
- Execute a query with real data. Does the output match `query-result` shape (`data`, `count`, `error`?)?
- Execute a mutation. Does the output match `mutation-result` shape (`data`, `status`, `error`?)?
- Inject a realtime event. Does the output match `realtime-event` shape?
- Are contracts actually enforced, or just documentation?

---

## Report Format

Produce your report in this exact structure:

### What Worked

List each thing that worked correctly. Be specific — include the exact command and the key part of the response.

### What Didn't Work

List each thing that failed or behaved unexpectedly. Include:
- What you tried (exact command)
- What you expected
- What actually happened
- Whether it's a bug, a documentation gap, or a design limitation

### Gaps Discovered

List every moment where you had to read source code, guess, or couldn't find information in the allowed docs. These are the gaps the builder needs to close. Include:
- What you were trying to do
- What was missing from the docs/types
- What you had to do instead

### Overall Assessment

One of:
- **Ready** — A fresh consumer can use this language module with only the documented surface
- **Partially working** — Some capabilities work, some require undocumented knowledge
- **Broken** — Core flows don't work or the surface is misleading

---

## Important Notes

- You must start the server yourself. Kill it when done.
- Run `vict reset` between test scenarios to get a clean graph.
- Record every command you run and every response you get.
- If a command fails, that's data — include it in the report.
- Don't skip steps. Don't assume. Test everything.
- The test app is at `./test-lang-app/` with `app.yaml` already configured for both app + supabase languages.
- The `.env` file at `test-lang-app/.env` provides Supabase credentials automatically.
- The blueprints start empty — you build everything from scratch via CLI commands.
- The Supabase project has real data (messages, conversations, profiles tables) — verify against the seed data above.