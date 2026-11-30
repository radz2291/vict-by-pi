# Unified Boot — Concept
## One boot path. Any grammar. Zero new interfaces.

---

## THE PROBLEM

The runtime has two boot paths that do the same job at different scales:

- **`boot()`** — app-flow-only. Imports `AppGrammar`, `HandlerRegistry`, `parseGrammar`, `parseBlueprint` directly from `@vict/app-flow`. It's `bootAppFlow()` wearing a fake mustache.
- **`bootMulti()`** — grammar-agnostic. Accepts pre-built grammars and pre-parsed blueprints. No grammar-specific imports in the boot logic itself. Already works.

These two paths diverge for no architectural reason. `boot()` does everything `bootMulti()` already knows how to do — it just does it with hard-coded app-flow internals. Two paths means two places to fix bugs, two patterns to learn, two surfaces that drift apart.

---

## THE INSIGHT

`bootMulti()` already solved this. It accepts:

- `grammarInstances` — pre-built `GrammarDefinition` (covers `createGrammar()`)
- `parsedBlueprints` — engine-ready data (covers `parseBlueprint()`)
- `BootableGrammar` lifecycle — `preBoot()` → `engine.load()` → `boot()` (covers `initGrammar()`)

The proposed `GrammarPlugin` interface would overlap with `BootableGrammar` — every plugin's `initGrammar()` would just call `grammar.boot()`. A parallel contract where one already exists.

The cleaner path: **make `boot()` a single-grammar specialization of `bootMulti()` logic.** No new interfaces. The grammar already provides everything through the contracts we have.

---

## THE SOLUTION

### What moves out of the runtime

The app-flow-specific construction logic — creating `HandlerRegistry`, registering handlers, creating `AppGrammar`, calling `parseGrammar`/`parseBlueprint` — moves into **app-flow itself** as a factory function:

```typescript
// app-flow/src/boot-factory.ts
export function createAppFlowEntry(config: {
  grammarYaml: string;
  blueprintYaml: string;
  handlers?: Record<string, FunctionHandler>;
  effectHandlers?: Record<string, EffectHandler>;
  externals?: Record<string, ExternalHandler>;
}): { grammarInstance: AppGrammar; parsedBlueprint: ParsedBlueprintData } {
  // Parse grammar YAML, create registry, build AppGrammar, parse blueprint
  // Returns everything the runtime needs — no imports reach back up
}
```

### What stays in the runtime

A single unified boot that works for one grammar or many:

```typescript
// Single grammar
const app = await boot({
  grammarInstance: appFlowGrammar,
  parsedBlueprint: parsedBlueprintData,
});

// Multi grammar (already works)
const app = await bootMulti({ appYaml, grammarYamls, ... });
```

Eventually, `boot()` becomes a thin wrapper around `bootMulti()` with a synthetic single-grammar app.yaml. But that's a later refinement — the first step is removing the app-flow imports from the runtime.

### What the layers look like after

```
Before (today):
  @vict/engine       → dumb core ✅
  @vict/runtime      → boot() imports from app-flow ❌
  @vict/runtime      → bootMulti() already agnostic ✅
  @vict/app-flow     → grammar + parser + handlers
  @vict/gateway      → serve(Servable) ✅

After:
  @vict/engine       → dumb core ✅
  @vict/runtime      → boot() + bootMulti() both agnostic ✅
  @vict/app-flow     → grammar + parser + handlers + factory function
  @vict/gateway      → serve(Servable) ✅
```

No new packages. No new interfaces. The existing contracts — `GrammarDefinition`, `BootableGrammar`, `ParsedBlueprintData` — are sufficient.

---

## WHY NOT GrammarPlugin

The plugin spec proposed a new `GrammarPlugin` interface with four methods. Analysis:

| GrammarPlugin method | Already covered by | Overlap |
|---|---|---|
| `parseGrammar()` | Grammar YAML + factory in grammar package | Parsing belongs to the grammar |
| `parseBlueprint()` | `ParsedBlueprintData` (already in multi-runtime) | Already exists |
| `createGrammar()` | `grammarInstances` config field | Already exists |
| `initGrammar()` | `BootableGrammar.boot()` lifecycle | Thin wrapper around existing contract |

Adding `GrammarPlugin` means every grammar implements two things: a `GrammarDefinition` AND a plugin that wraps it. At five grammars, that's five wrapper objects that just delegate to the grammar they wrap. The indirection doesn't earn its complexity.

The factory function approach is simpler: each grammar can expose a helper that constructs its `GrammarDefinition` + `ParsedBlueprintData`. Consumers call the factory, pass the result to `boot()`. The runtime never learns the grammar's name.

---

## WHAT CONSUMERS DO TODAY vs AFTER

### Gateway (uses `boot()` today)

```typescript
// Before — runtime parses app-flow internals
const app = await boot({ grammarYaml, blueprintYaml, handlers, effectHandlers });

// After — app-flow factory builds, runtime boots
const entry = createAppFlowEntry({ grammarYaml, blueprintYaml, handlers, effectHandlers });
const app = await boot({ grammarInstance: entry.grammarInstance, parsedBlueprint: entry.parsedBlueprint });
```

### Messenger (uses `bootMulti()` today)

```typescript
// Before — already grammar-agnostic, no change needed
const app = await bootMulti({
  appYaml,
  grammarYamls,
  parsedBlueprints: { 'cli': cliParsed },
  grammarInstances: { 'cli': new CliGrammar(...) },
  handlers, effectHandlers,
});

// After — identical. bootMulti already works.
```

### Pi-service (needs boot today)

```typescript
// Before — manual wiring, no runtime support
// After — build grammar, parse blueprint, call boot()
const grammar = new PiServiceGrammar(config);
const parsed = parsePiChatBlueprint(yaml);
const app = await boot({ grammarInstance: grammar, parsedBlueprint: parsed });
```

---

## THE GROWTH

```
Today:    boot() imports app-flow. bootMulti() is agnostic. Two paths.
Step 1:   App-flow factory function. boot() stops importing app-flow.
Step 2:   boot() accepts grammarInstance + parsedBlueprint. Single-grammar path.
Step 3:   Pi-service uses boot(). Third grammar uses boot(). Pattern established.
Later:    boot() becomes thin wrapper around bootMulti() with synthetic app.yaml.
Eventually: One boot path. Any number of grammars. Zero grammar-specific imports in runtime.
```

---

## TRIGGER CONDITION

Build this when pi-service needs a boot path. The standalone `bootPiService()` is the immediate need — but if we're writing a boot function anyway, we should write it against the grammar-agnostic runtime, not as another special case. Two boot paths is the right time to unify. Three would be late.
