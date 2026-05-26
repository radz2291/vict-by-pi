# Language Scalability — Concerns and Decisions

**Date:** 2026-05-26
**Context:** Phase 15C completion. Framework targets 100+ languages.
**Status:** All critical concerns resolved. Minor legacy items documented.

---

## The Core Question

Can the framework support 100+ languages without structural changes? The answer is yes — but only because we removed a hardcoded language switch that would have required editing `runtime/src/cli.ts` for every new language.

---

## What Was Fixed

### The hardcoded language switch (was critical)

**Before Phase 15C:**

```typescript
// runtime/src/cli.ts — BROKEN for scaling
if (grammarName === 'ara-app') {
  grammar = new AppGrammar(grammarData);
} else if (grammarName === 'pi-chat') {
  grammar = new PiServiceGrammar({ offline: true });
} else {
  // Generic pass-through (broken — can't actually process anything)
}
```

At 100 languages this becomes a 100-branch if/else in the runtime CLI. Every new language requires editing runtime code. The generic `else` branch creates a pass-through grammar that silently drops all data.

**After Phase 15C:**

```typescript
// runtime/src/cli.ts — factory convention
const packageName = grammarDecl.package ?? grammarNameToPackage(parsedGrammar.id);
const result = await loadLanguageGrammar(parsedGrammar.id, packageName, config);
```

The CLI now uses a **factory convention**. Each language package exports `createLanguage(config)`. The CLI discovers it dynamically. Zero runtime code changes per language.

**How to add a new language (no runtime edits):**

1. Create package `@vict/lang-foo` exporting `createLanguage(config)`
2. Add to `app.yaml`: `grammars: [{ id: foo, file: grammar.yaml }]`
3. CLI auto-discovers via convention: `@vict/lang-foo`
4. Done.

---

## The Factory Contract

The contract lives in `@vict/grammar/types.ts` — the shared package that all language modules already import. No upward dependency on runtime.

```typescript
// @vict/grammar — the ONLY contract between runtime and language modules

interface LanguageFactoryConfig {
  parsedGrammar: ParsedGrammar;         // the parsed grammar.yaml
  parsedBlueprint: ParsedBlueprintData; // the parsed blueprint for this language
  appDir: string;                       // app root directory
  blueprintDir: string;                 // where the blueprint file lives
  grammarDir: string;                   // where the grammar.yaml lives
  config?: Record<string, any>;         // per-language config from app.yaml
  offline?: boolean;                    // graceful degradation mode
}

interface LanguageFactoryResult {
  grammar: GrammarDefinition;           // the constructed grammar
  parsedBlueprint: ParsedBlueprintData; // may be modified
}

type LanguageFactory = (config: LanguageFactoryConfig) => Promise<LanguageFactoryResult>;
```

Each language package must export:

```typescript
// @vict/lang-foo/src/index.ts
export async function createLanguage(config: LanguageFactoryConfig): Promise<LanguageFactoryResult> {
  // Build the GrammarDefinition from config.parsedGrammar + config.parsedBlueprint
  // Discover handlers from config.appDir if needed
  // Return { grammar, parsedBlueprint }
}
```

---

## Package Discovery Convention

The CLI maps grammar names to npm packages:

| Method | Example | Priority |
|---|---|---|
| `package:` field in app.yaml | `package: "@acme/lang-iot"` | Highest — explicit override |
| Default convention | `iot` → `@vict/lang-iot` | Default |
| Alias map (legacy) | `ara-app` → `@vict/lang-app` | Backward compat only |

For new languages, the convention `@vict/lang-{name}` works automatically. No registration, no config, no runtime edits.

---

## Remaining Concerns

### 1. Legacy alias map (minor, cosmetic)

```typescript
// runtime/src/cli.ts
const aliases: Record<string, string> = {
  'ara-app': '@vict/lang-app',  // "ara-app" ≠ "app"
  'pi-chat': '@vict/lang-ai',   // "pi-chat" ≠ "ai"
};
```

The first two languages have inconsistent naming. The grammar says `name: ara-app` but the package is `@vict/lang-app`. The grammar says `name: pi-chat` but the package is `@vict/lang-ai`. All future languages should follow the convention: grammar `name: foo` → package `@vict/lang-foo`.

**Resolution:** Either rename the legacy packages to match, or keep the alias map forever as a compatibility shim. This is a naming decision, not an architecture problem. The alias map does not grow — only the two legacy entries exist.

### 2. Static import of `@vict/lang-app` in CLI (minor)

```typescript
// runtime/src/cli.ts line 39
import { AppGrammar } from '@vict/lang-app';
```

The CLI statically imports `AppGrammar` for the single-language fallback path. This means the runtime package always has `@vict/lang-app` as a devDependency. For 100 languages, the runtime should not depend on any of them.

**Resolution:** The single-language fallback path exists for backward compatibility. When all apps use `app.yaml` (multi-language), the fallback becomes unnecessary and can be removed. At that point, the static import goes away. For now it's harmless — `@vict/lang-app` is already a devDependency.

### 3. Language modules with external services (pattern established)

`@vict/lang-ai` (PiServiceGrammar) requires an external Pi SDK session. Without it, the server crashes. Phase 15C added:

- `offline` flag in the factory config
- Graceful degradation in `PiServiceGrammar.boot()` (try/catch around Pi SDK init)
- Agent processor passes through when service isn't available

**This is now a documented pattern.** Every language that depends on external services (databases, APIs, SDKs) should:

1. Check `config.offline` in `createLanguage()`
2. Wrap external service initialization in try/catch
3. Provide a degraded but non-crashing mode
4. Log a warning instead of throwing

### 4. No `createLanguage` in `@vict/lang-space` (low priority)

`@vict/lang-space` doesn't export `createLanguage()` yet. When someone uses it in a multi-language app, the CLI falls back to a generic pass-through with a warning. This is correct behavior — the language works, but pieces can't actually process.

**Resolution:** Add `createLanguage()` to `@vict/lang-space` when needed. The factory is 10-15 lines of code following the established pattern.

---

## Architecture Guarantees That Hold at Scale

These are structural properties that don't change with language count:

| Guarantee | Why it holds |
|---|---|
| Engine is language-agnostic | Engine never interprets `node.type`. All meaning comes from `GrammarDefinition`. |
| No sideways imports | Language modules never import each other. Only `@vict/engine` and `@vict/grammar`. |
| No upward imports | Language modules never import from `@vict/runtime`. |
| `@vict/grammar` is the only shared package | All cross-language contracts (types, parsing, validation, factory interface) live here. |
| Runtime is a dispatcher | `bootMulti()` takes any grammar entries. No language-specific logic. |
| HTTP surface is generic | Every endpoint calls through `Servable` interface methods. No language-specific routing. |
| `CombinedGrammar` delegates | No language-specific logic. Routes by type ownership map. |
| Language store is registry-based | New languages register their `ParsedGrammar`. No hardcoded entries. |

---

## Checklist for New Language Authors

When creating a new language `@vict/lang-foo`:

- [ ] `grammar.yaml` has `name: foo` (matches package suffix `lang-foo`)
- [ ] Package named `@vict/lang-foo` (follows convention)
- [ ] Exports `createLanguage(config)` from `src/index.ts`
- [ ] `createLanguage()` returns `{ grammar, parsedBlueprint }`
- [ ] Respects `config.offline` — no crashes without external services
- [ ] Dependencies: only `@vict/engine` and `@vict/grammar`
- [ ] No imports from `@vict/runtime` or other language modules
- [ ] `vict language-validate` passes on grammar.yaml
- [ ] At least 5 tests per type

If the package name doesn't follow convention, add `package: "@myorg/lang-foo"` to the grammar entry in `app.yaml`.

---

## File Map

| File | Role |
|---|---|
| `grammar/src/types.ts` | `LanguageFactoryConfig`, `LanguageFactoryResult`, `LanguageFactory` types |
| `runtime/src/language-factory.ts` | Re-exports from `@vict/grammar` |
| `runtime/src/cli.ts` | `loadLanguageGrammar()`, `grammarNameToPackage()` — convention-based discovery |
| `lang-app/src/module.ts` | `createLanguage()` — reference implementation |
| `lang-ai/src/grammar.ts` | `createLanguage()` — with offline mode |

---

## Document History

- **v1.0** (2026-05-26) — Initial capture from Phase 15C review
