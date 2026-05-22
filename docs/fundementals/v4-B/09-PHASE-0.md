# Phase 0 — Explore, Map, Scaffold

You are refactoring the Vict framework from its current architecture (v1) to v4-B.

## Context

The Vict framework lives at `/Users/YBRJ/Desktop/RZ/Vict/`. It currently has 6 packages with 345 passing tests. We are migrating to a new architecture defined in the v4-B spec docs.

## Your task

Do NOT write any production code. This phase is exploration and documentation only.

### Step 1: Read the v4-B spec

Read ALL 6 files in order:

```
/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/01-PROPOSAL.md
/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/02-PRINCIPLES.md
/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/03-ARCHITECTURE.md
/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/04-AGENT.md
/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/05-GATEWAY.md
/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/06-TEMPLATES.md
```

### Step 2: Explore the current codebase

For each package, read the key files and run tests:

```
/Users/YBRJ/Desktop/RZ/Vict/engine/       → src/types.ts, src/engine.ts, src/runtime.ts, package.json
/Users/YBRJ/Desktop/RZ/Vict/app-flow/     → src/grammar.ts, src/validators.ts, src/parser.ts, src/processors/*.ts, package.json
/Users/YBRJ/Desktop/RZ/Vict/pi-service/   → src/grammar.ts, src/validators.ts, src/parser.ts, src/processors/*.ts, package.json
/Users/YBRJ/Desktop/RZ/Vict/layout/       → src/grammar.ts, src/validators.ts, src/parser.ts, package.json
/Users/YBRJ/Desktop/RZ/Vict/runtime/      → src/runtime.ts, src/multi-runtime.ts, src/combined-grammar.ts, src/app-parser.ts, package.json
/Users/YBRJ/Desktop/RZ/Vict/gateway/      → src/gateway.ts, src/types.ts, package.json
```

Run tests in each package:
```bash
cd /Users/YBRJ/Desktop/RZ/Vict/<package> && npm test
```

Record the test count for each package.

### Step 3: Create the migration map

Write `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/08-MIGRATION-MAP.md`

For EVERY source file in the current codebase, list where it goes in v4-B. Use this format:

```
CURRENT: engine/src/types.ts
→ v4-B:  @vict/engine/src/types.ts
ACTION:  stays + modify (add ShapeChecker types, delivery mode types, edit types)
```

ACTION categories:
- **stays as-is** — no changes
- **stays + modify** — stays in same package but needs changes (describe what)
- **move to \<target\>** — relocate without changes
- **move to \<target\> + modify** — relocate and change (describe what)
- **DELETE** — no longer needed (explain why)

Group by v4-B destination package:
- @vict/engine
- @vict/grammar (NEW)
- @vict/lang-app (was app-flow)
- @vict/lang-ai (was pi-service)
- @vict/lang-space (was layout)
- @vict/runtime (absorbs gateway)
- @vict/agent (NEW)

### Step 4: Create the scaffold

Append a section to the migration map file listing every file that will exist in v4-B. Mark each:

- `[EXISTS]` — file exists in current codebase, stays in place
- `[MOVE FROM X]` — file exists, moving from package X
- `[NEW]` — file doesn't exist yet
- `[DELETE]` — file exists but won't in v4-B

### Step 5: Verify

Confirm:
- Total test count across all packages
- Which tests pass, which fail (if any)
- The dependency graph between current packages (read each package.json)
- That you've accounted for every .ts file in the project (excluding node_modules and dist)

Write all findings into the migration map file.
