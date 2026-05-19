# Rebranding Proposal
## Separating the framework from the app

---

## THE INSIGHT

The current packages are named `@ara/*` — but none of them are ARA. ARA is the app (messenger, AI chat, whatever you build). The packages are the **framework** that makes building those apps possible.

Naming the framework after the app is like naming an engine "the car." They're different things.

---

## THE FRAMEWORK: VICT

The framework gets its own name: **Vict**.

```
@vict/engine       ← dumb graph executor
@vict/app-flow     ← app-flow grammar (input, function, output, data, external)
@vict/runtime      ← boot + multi-grammar merge
@vict/cli          ← CLI grammar (menu, action)
```

### Dependency graph (honest)

```
@vict/engine        ← leaf, zero deps
@vict/app-flow      ← depends on engine
@vict/cli           ← depends on engine
@vict/runtime       ← depends on engine + app-flow

apps pull in the packages they need:
  messenger/        ← depends on @vict/runtime + @vict/cli
  ai-chat/          ← depends on @vict/runtime + @vict/app-flow + @vict/screen
```

No grammar depends on another grammar. App-flow doesn't know about CLI. CLI doesn't know about app-flow. The runtime bootstraps grammars via the `BootableGrammar` protocol — adding a new grammar doesn't require touching runtime internals.

The `@vict/runtime → @vict/app-flow` dependency exists because the runtime creates and bootstraps AppGrammar instances for YAML-defined grammars. This is honest — the runtime is the app-flow runtime. A new grammar without app-flow features wouldn't need this coupling.

---

## WHY @vict/app-flow, NOT @vict/grammar

CLI is also a grammar. Screen will also be a grammar. Naming one of them "grammar" is like having three dogs and calling one of them "Dog."

The current `@ara/grammar` package is specifically the app-flow grammar — input, function, output, data, external. Its honest name is `app-flow`.

---

## WHAT ABOUT SHARED INFRASTRUCTURE

The app-flow package currently contains things that might be shared across grammars (HandlerRegistry, DataLayer, EffectRunner). Right now only one grammar uses them. The split into a separate `@vict/grammar-infra` package is **deferred** until a second grammar actually needs shared code. Extract when there's a concrete consumer, not before.

Trigger: when `@vict/cli` or `@vict/screen` needs HandlerRegistry or DataLayer, extract those into a shared package at that point.

---

## THE APPS

Apps are not framework packages. They're projects that depend on the framework.

```
messenger/
  app.yaml                  ← declares grammars + blueprints + cross-connections
  blueprint.yaml            ← app-flow blueprint
  cli.yaml                  ← CLI blueprint
  handlers/
    send-message.ts
    validate.ts
    add-timestamp.ts
    save-msg.ts
  effects/
    not-empty.ts
  package.json              ← depends on @vict/runtime + @vict/cli
```

Each app picks which grammars it needs. Same framework. Different apps.

---

## RENAME MAP

| Previous | New | What changed |
|---|---|---|
| `@ara/engine` | `@vict/engine` | Name only. Zero code changes. |
| `@ara/grammar` | `@vict/app-flow` | Name + all imports. |
| `@ara/app` | `@vict/runtime` | Name + all imports. |
| `@ara/cli` | `@vict/cli` | Name + all imports. |
| `@ara/messenger` | `messenger/` (no scope) | Drop framework prefix. It's an app, not a package. |

---

## STRUCTURAL CHANGES (done alongside the rename)

The rename also fixed three coupling problems that were cheapest to fix at rename time:

### 1. Hidden coupling: CLI → Runtime

`cli/src/run.ts` imported `MultiAppInstance` from `@ara/app` — an undeclared, direction-inverted dependency (a grammar reaching up to the runtime).

**Fix:** Defined `RunnableApp` interface in `@vict/engine`. CLI depends on that interface, not on the runtime. `MultiAppInstance` extends `RunnableApp`.

### 2. Boot protocol cage

`multi-runtime.ts` used `instanceof AppGrammar` checks and `'loadPieces' in grammar` duck-typing to bootstrap each grammar. Every new grammar would add another branch.

**Fix:** Added `BootableGrammar` interface to `@vict/engine` with `preBoot()` and `boot()` lifecycle hooks. Both `AppGrammar` and `CliGrammar` implement it. The runtime calls `boot()` uniformly — no instanceof checks, no duck-typing.

### 3. Type uniqueness contract

Grammar type names must be globally unique across all grammars in a single app. Two grammars cannot both define a type called `input`. The engine's type ownership map enforces this at boot time (crashes on conflict).

---

## EXECUTION STATUS

**Done.** All phases complete. 244 tests green.

| Phase | What | Status |
|---|---|---|
| 0 | Move `RunnableApp` to engine | ✅ Done |
| 1 | Rename `@ara/*` → `@vict/*` | ✅ Done |
| 2 | `BootableGrammar.boot()` protocol | ✅ Done |
| 3 | Document dependency graph + contracts | ✅ Done |
