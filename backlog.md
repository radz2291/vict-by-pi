# Backlog

Framework gaps discovered during the PRINCIPLES.md audit. Each violates a principle we hold. Ordered by severity.

---

## 1. ~~pi-service depends on app-flow for shared infrastructure~~ ✅ RESOLVED

**Violated:** Grammars don't know about each other.

**What was done:**
- pi-service now owns its own parser (`src/parser.ts`) — reads `pi-chat.yaml`, produces clean output with flat properties (no `properties.properties` double-wrapping)
- pi-service now owns its own `ChatStore` (`src/chat-store.ts`) — purpose-built message storage with `parseWriteIntent`
- Both are exported from `@vict/pi-service` under the generic field name `dataLayer` (runtime reads this)
- pi-service `package.json` depends only on `@vict/engine` and `@vict/runtime` — zero app-flow imports
- Gateway integration test (8 tests) proves the full chain works: own parser → boot → serve → HTTP endpoints

**Date resolved:** 2026-05-19

---

## 2. Boot sequence is convention, not enforcement

**Violates:** Boot is a fixed lifecycle: preBoot → load → boot.

**Should:** Impossible to get the order wrong.

**Today:** Correct in `runtime.ts` and `multi-runtime.ts`. Nothing prevents a consumer from calling `engine.load()` before `preBoot()`, which would validate against empty grammar state and pass invalid blueprints.

**Fix options:**
- Engine rejects `load()` before `preBoot()` is signaled
- Runtime is the only public API for boot — direct engine access is lower-level
- PreBoot mechanism was added precisely because validation ran against empty grammar state — this already burned us once

---

## 3. ~~Runtime lists @vict/app-flow as unused dependency~~ ✅ RESOLVED

**Violated:** Dependencies flow downward. Runtime is grammar-agnostic.

**What was done:**
- Moved `@vict/app-flow` from `dependencies` to `devDependencies` in `runtime/package.json`
- Runtime source code has zero app-flow imports — only tests use `createAppFlowEntry` as a test fixture

**Date resolved:** 2026-05-19

---

## 4. "What is a running app" has three overlapping interfaces

**Violates:** Nothing directly — but creates confusion about the canonical shape.

**Should:** One canonical interface, extended per layer.

**Today:**
- `RunnableApp` (engine) — `engine`, `inject`, `read`, `onEvent`
- `AppInstance` (runtime) — adds `execute`, `inspect`, `check`, `onGrammarEvent`, `setFlow`
- `Servable` (gateway) — `engine`, `execute`, `inspect`, `check`

Three interfaces across three packages. Partially overlapping. Not wrong, but messy.

**Fix options:**
- `RunnableApp` stays as the minimal engine contract
- `AppInstance` extends it with runtime capabilities
- `Servable` either extends or composes `AppInstance`
- Or: accept that each layer defines what it needs, and document the relationship

---

## 5. Cross-grammar events have no type safety

**Violates:** Nothing directly — but `any` is a gap.

**Should:** The runtime can type-check events from any grammar.

**Today:** `onGrammarEvent()` in `AppInstance` uses `any`. Grammar event types are hardcoded per grammar (`GrammarEventType` in app-flow, `PiChatEventType` in pi-service). A consumer listening to both needs to import both and cast manually.

**Fix options:**
- Shared event vocabulary at the runtime layer
- Generic event type parameter on `AppInstance`
- Accept `any` until multi-grammar apps with cross-grammar event listeners are common

---

## Document History

- **v1.1** (2026-05-19) — Resolved #1 (pi-service self-contained), #3 (runtime dead dep → devDep)
- **v1.0** (2026-05-19) — Extracted from PRINCIPLES.md audit
