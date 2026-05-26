# Phase 15B — Multi-Language Composition Evaluation Report (Run 2)

## Part 1 Answers

1. **How many languages are loaded?** — 2: `ara-app` (lang-app) and `pi-chat` (lang-ai).
2. **How many total types are available?** — 12: `source`, `function`, `sink`, `store`, `external`, `fan`, `join`, `gate` from ara-app (8) + `chat-input`, `agent`, `chat-store`, `session-control` from pi-chat (4).
3. **Can you see which types belong to which language?** — Yes. `vict languages` lists each language with its `types` array. `vict language ara-app` shows only ara-app's 8 types. Clear and unambiguous.
4. **Are there any shared type names between languages?** — No. All type names are unique across both languages.
5. **Does the brief show a coherent merged grammar?** — Yes. `vict brief --format compact` shows a single merged view: all 12 types, 7 behaviors (from ara-app only), 30 connection rules (28 intra-language + 2 cross-language). It feels like one coherent grammar, not fragmented.

**Confusion noted:** The `connectsTo` arrays in `vict language ara-app` include cross-language annotations like `"agent (pi-chat)"` and `"agent (pi-chat) [incoming]"` and `"sink (ara-app) [incoming]"`. This is helpful but the notation `[incoming]` is ambiguous — does it mean the cross-connection is incoming TO this type, or that this type receives FROM that language? The parenthetical language tag is great; the `[incoming]` suffix needs clarification.

---

## Part 2 Answers

- **Did it work?** — Yes. The pre-built same-language flow (source → function with map behavior → sink) executed perfectly.
- **Any errors?** — None.
- **Was the output what you expected?** — Yes. `vict test process-test --payload '{"text":"hello"}'` returned `{"processed":true,"original":"hello"}`. Full execution traversed all 3 nodes and produced a `flow-done` event.

---

## Part 3 Answers

1. **Could you add pieces from different languages without any special flags or syntax?** — Yes. The cross-language pieces were declared in separate blueprint YAML files and wired via `cross-flows` in `app.yaml`. No special flags needed — the CLI treats all pieces uniformly once the merged graph is loaded. Dynamic addition (`vict add-piece extra-agent agent`) also worked with no language flag.
2. **Did `vict trace` show the full path across language boundaries?** — Yes. `vict trace user-message` showed the full path: `user-message` (source, ara-app) → `ai-respond` (agent, pi-chat) → `show-response` (sink, ara-app), including both cross-language edges with their `carries` names.
3. **Did the graph look correct?** — Yes. `vict graph` showed two flows: `test-flow` (intra-language) and `user-to-ai` (cross-language), each with correct piece types and connection annotations.

---

## Part 4 Answers

1. **Did execution succeed?** — Yes. `success: true`, `errors: []`.
2. **Did data flow from lang-app source → lang-ai agent → lang-app sink?** — Yes. The event log confirms all three nodes processed in order: `user-message` → `ai-respond` → `show-response`, ending with `flow-done` at `show-response`.
3. **Were there any errors in the event log?** — None.
4. **Was the final state correct?** — Yes. The payload `{"message":"Hello, can you help me?"}` passed through unchanged (the agent node used the generic pass-through since `@vict/lang-ai` wasn't importable as a package).

**Important caveat:** The pi-chat agent used the **generic pass-through grammar** because the `@vict/lang-ai` package couldn't be imported via `import('@vict/lang-ai')`. The CLI mapped `pi-chat` → `@vict/lang-ai`, but Node couldn't resolve that package name (it exists as `@vict/lang-ai` in the monorepo via `file:` links, but not as a resolvable import from the runtime's perspective). The framework degraded gracefully — a warning was printed and a pass-through processor was used.

---

## Part 5 Answers

1. **Could you test a lang-ai piece in isolation?** — Yes. `vict test ai-respond --payload '{"message":"test"}'` returned successfully with the pass-through payload.
2. **Did `vict trace` follow connections in both directions across languages?** — Yes. `vict trace ai-respond` showed the full cross-language path including both upstream (user-message) and downstream (show-response) pieces.
3. **Did `vict state` show pieces from all languages correctly?** — Yes. Each piece includes a `"language"` field: ara-app pieces show `"language": "ara-app"`, pi-chat pieces show `"language": "pi-chat"`.

---

## Part 6 Answers

1. **Does `vict languages` clearly show what's loaded?** — Yes. Lists each language with id, typeCount, types array, contractCount, behaviorCount, effectCount. Clean and informative.
2. **Does `vict language <id>` give enough detail?** — Yes. Full type definitions with properties, validConnections, contracts, behaviors, guide, and crossConnections. Extremely detailed.
3. **Does `vict language-validate` correctly parse valid grammars?** — Yes. Returned `valid: true` with extracted type names.
4. **Does it detect type collisions with existing languages?** — Yes. Returned `valid: true` with a warning: `{"type":"collision","message":"Type 'source' collides with existing type in ara-app","existingLanguage":"ara-app"}`. Excellent — warns but doesn't reject.
5. **What about invalid YAML?** — Returns `valid: false` but the error message is poor: `"(g.types ?? []).map is not a function"`. This is a raw JavaScript error leaking through. Should say something like "types must be an array, got string".

**Empty YAML** returns a CLI usage error, not a validation response — that's acceptable.

---

## What Worked

1. **`vict brief --format compact`** — Clean merged view of 12 types, 30 connection rules, 7 behaviors. Coherent single-grammar feel.
2. **`vict languages`** — Clear listing of both loaded languages with type counts and type names.
3. **`vict language <id>`** — Rich detail including cross-connection annotations in `connectsTo` arrays (e.g., `"agent (pi-chat)"` on ara-app's source type).
4. **Same-language flow execution** — `test-input → process-test → test-output` worked perfectly with map behavior, correct payloads, clean event log.
5. **Cross-language flow tracing** — `vict trace user-message` showed the full 3-node path across ara-app and pi-chat boundaries seamlessly.
6. **Cross-language flow execution** — Data flowed correctly: source (ara-app) → agent (pi-chat) → sink (ara-app). Zero configuration friction at the graph level.
7. **Dynamic cross-language piece addition** — `vict add-piece extra-agent agent` added a pi-chat type piece from the CLI. `vict add-wire test-input extra-agent` created a cross-language wire. Both worked with no language flag.
8. **Dynamic cross-language execution** — After adding `extra-agent` and wiring it from `test-input`, execution fanned out to both the ara-app function and the pi-chat agent.
9. **Piece language attribution** — Every piece in `vict state` includes a `"language"` field. Makes it trivial to know which language owns which piece.
10. **`vict language-validate` collision detection** — Warns about type name collisions with existing languages while still marking as `valid: true`.
11. **Graceful degradation** — When `@vict/lang-ai` couldn't be imported, the framework printed a clear warning and used a generic pass-through. The app still booted and ran.
12. **`vict graph`** — Shows the merged graph as clean YAML with both flows (intra-language and cross-language) clearly separated.

## What Didn't Work

1. **Package resolution for pi-chat** — The CLI maps `pi-chat` → `@vict/lang-ai` but that package can't be resolved via `import('@vict/lang-ai')` from the runtime directory. The `file:` link in the monorepo doesn't make the package importable by bare specifier. This means the agent processor was a dumb pass-through, not the real Pi SDK-backed processor. **This is the biggest issue** — it means the full `@vict/lang-ai` language module cannot load in multi-language boot.
2. **Duplicate piece in `vict pieces` output** — After dynamically adding `extra-agent` via `vict add-piece`, the piece appeared twice in the pieces list. This is a state tracking bug (likely the engine's node list and the grammar's piece map both track it, producing a duplicate in the merged output).
3. **Poor error message for invalid grammar YAML** — `vict language-validate` with `types: not-an-array` returns `"(g.types ?? []).map is not a function"` instead of a human-readable validation error.
4. **Empty YAML to language-validate** — Returns a CLI usage error rather than a validation response `{"valid": false, "errors": [...]}`.

## Gaps Discovered

1. **app.yaml cross-flow `from`/`to` format ambiguity** — The first attempt used `ara-app.user-message` (grammarId.pieceId) format based on analogy with `cross-connections` (which use `grammarId.type` format). But cross-flow connections use bare piece IDs. This forced me to read `runtime/src/cli.ts` and `runtime/src/multi-boot.ts` source code to understand the format. **The format should be documented, or a clear error message should distinguish between the two formats.** The error message was: `"Edge source node not found: ara-app.user-message"` — which told me the format was wrong but not what the right format was.

2. **Blueprint format discovery** — My first blueprint used an `engine:` wrapper with `nodes:` and `edges:`. The parser rejected it with `"missing 'fusion' key"` — pointing to the legacy format, not suggesting the correct flat format (`pieces:` at top level). I had to read the blueprint parser source to understand the correct format. **Error message should say: "Expected top-level 'pieces' key (v4-B format) or 'fusion' key (legacy format)."**

3. **No documentation for multi-language app.yaml** — I had to read source code to understand the `cross-flows` vs `cross-connections` distinction, the `from`/`to` format differences, and how blueprints map to grammars. There's no example `app.yaml` anywhere in the repo.

4. **Package resolution mechanism unclear** — The `grammarNameToPackage()` alias mapping (`pi-chat` → `@vict/lang-ai`) is hardcoded in the CLI. An agent discovering this system wouldn't know about this mapping without reading source. The `app.yaml` grammar declaration supports a `package:` override, but the default resolution logic is opaque.

5. **Pass-through processor lacks type awareness** — When `@vict/lang-ai` falls back to generic pass-through, the agent piece just forwards the payload unchanged. There's no indication in the execution response that the processor was a fallback. The warning only appeared in server boot logs. An agent using the HTTP API would have no way to know the agent piece isn't actually processing with Pi SDK.

## Cross-Language Assessment

**Partially working** — Cross-language flows work with these caveats:

1. **Graph-level composition works perfectly.** Declaring cross-language pieces, wiring them via cross-flows, tracing across boundaries, executing through the full path — all seamless. The merged grammar view is coherent. Dynamic addition of cross-language pieces works. This is genuinely good.

2. **Language module loading is broken for `@vict/lang-ai`.** The package can't be resolved by bare specifier from the runtime's module context. The fallback pass-through means the graph structure works but the actual behavior (Pi SDK agent processing) does not. For a true multi-language app, the language module packages must be importable.

3. **The `app.yaml` format is undocumented and has non-obvious conventions.** The difference between `cross-connections` (type-level rules using `grammarId.type`) and `cross-flows` (instance-level edges using bare piece IDs) is a potential confusion point. I had to read source code to figure this out.

4. **Dynamic cross-language editing works but has a duplicate piece display bug.**

The graph engine and routing infrastructure for multi-language composition are solid. The gap is in language module packaging and documentation.

## Language Surface Assessment

**Useful, missing something** — The `/language` commands provide valuable information:

- `vict languages` — Quick overview. ✅
- `vict language <id>` — Deep detail with cross-connection annotations. ✅
- `vict language-validate` — Validates grammar and detects collisions. ✅

**What's missing:**

1. **No `vict language-validate` for cross-connection compatibility** — You can validate a grammar in isolation, but you can't ask "if I add this grammar alongside ara-app, will all my desired cross-connections be valid?" There's no way to validate the full cross-language topology before committing.

2. **Invalid YAML error messages are raw JS errors** — The validation endpoint should catch parsing errors and return structured error messages.

3. **No indication of which processor is active** — `vict language pi-chat` shows the grammar definition, but there's no indication that the actual processor is a fallback pass-through rather than the real Pi SDK processor. An agent would assume the agent type actually runs AI logic.

4. **No `vict language <id> --format compact`** — The full language detail is very verbose JSON. A compact summary mode (like `vict brief --format compact`) would be useful for quick checks.
