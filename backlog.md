# Backlog

## ParsedBlueprintData lives in the wrong package

**Status:** Known issue, deferred

**Principle violated:** Dependencies flow downward (Principle 1). The engine defines contracts (Principle 4).

**Current state:**

`ParsedBlueprintData` is defined in `@vict/runtime` — a package that sits above the grammar packages. Both `@vict/app-flow` and `@vict/layout` import this type from `@vict/runtime`, creating upward dependencies:

```
app-flow → runtime → engine    ← app-flow reaches UP to runtime
layout   → runtime → engine    ← layout reaches UP to runtime
```

This means:
- You can't use a grammar without pulling in the runtime
- Changes to runtime can break grammars, even though grammars don't care about most of what runtime does
- The dependency direction is inverted — simpler packages depend on more complex ones

**What ParsedBlueprintData is:**

A contract type describing the shape of parsed YAML data:

```ts
interface ParsedBlueprintData {
  engine: BlueprintDefinition;   // nodes and edges for the graph
  pieces?: any[];                // grammar-specific building blocks
  flows?: any[];                 // connections between pieces
  effects?: any[];               // before/after hooks
}
```

It's an agreement between the engine and the grammars about what parsed data looks like. The runtime is just the middleman that passes it around. The agreement itself belongs with the other contracts in the engine.

**Who uses it:**

| Package | Why |
|---------|-----|
| `@vict/app-flow` | Boot factory fills this box with real pieces, flows, effects |
| `@vict/layout` | Boot factory fills this box (screens in engine, empty pieces/effects) |
| `@vict/runtime` | `boot()` and `bootMulti()` receive this box from each grammar |

**The fix:**

1. Move `ParsedBlueprintData` from `runtime/src/types.ts` to `engine/src/types.ts`
2. Re-export it from `runtime/src/types.ts` so runtime consumers don't break
3. Change imports in `app-flow/src/boot-factory.ts` from `@vict/runtime` to `@vict/engine`
4. Change imports in `layout/src/boot-factory.ts` and `layout/src/types.ts` from `@vict/runtime` to `@vict/engine`
5. Remove `@vict/runtime` from `app-flow/package.json` dependencies
6. Remove `@vict/runtime` from `layout/package.json` dependencies (keeping it as devDependency for tests only if needed)
7. Run all test suites to verify nothing broke

**After the fix:**

```
app-flow → engine     ← downward ✓
layout   → engine     ← downward ✓
runtime  → engine     ← downward ✓
app      → runtime, app-flow, layout, engine  ← top of tree ✓
```

**Files that change:**

| File | Change |
|------|-------|
| `engine/src/types.ts` | Add `ParsedBlueprintData` interface |
| `runtime/src/types.ts` | Remove `ParsedBlueprintData`, re-export from engine |
| `app-flow/src/boot-factory.ts` | Import from `@vict/engine` instead of `@vict/runtime` |
| `layout/src/boot-factory.ts` | Import from `@vict/engine` instead of `@vict/runtime` |
| `layout/src/types.ts` | Update inline import reference |
| `app-flow/package.json` | Remove `@vict/runtime` from dependencies |
| `layout/package.json` | Remove `@vict/runtime` from dependencies |

**What doesn't change:**

- Runtime behavior — `boot()` and `bootMulti()` still accept the same data
- Grammar boot factories — same output, same shape
- App boot sequence — `bootVictStudio()` works identically
- Engine — gains one type definition, no new dependencies