# Unified Boot — Spec
## Make @vict/runtime grammar-agnostic using existing contracts

---

## PURPOSE

Remove app-flow imports from `@vict/runtime`. Make `boot()` accept pre-constructed grammars and pre-parsed blueprints — the same inputs `bootMulti()` already accepts. No new interfaces.

---

## CONTRACTS USED (ALL EXISTING)

No new interfaces. The runtime already has everything it needs:

- **`GrammarDefinition`** — from `@vict/engine`. The grammar contract.
- **`BootableGrammar`** — from `@vict/engine`. Lifecycle: `preBoot()` → `engine.load()` → `boot()`.
- **`ParsedBlueprintData`** — from `runtime/multi-runtime.ts`. Already defined. Engine data + pieces/flows/effects.
- **`BootConfig`** — from `runtime/types.ts`. Updated to drop app-flow-specific fields.
- **`AppInstance`** — from `runtime/types.ts`. Updated to use `GrammarDefinition` instead of `AppGrammar`.

---

## APP-FLOW FACTORY

App-flow owns its own construction. A factory function returns everything the runtime needs.

```typescript
// app-flow/src/boot-factory.ts

import { AppGrammar, HandlerRegistry, parseGrammar, parseBlueprint } from './index.js';
import type { GrammarData, FunctionHandler, EffectHandler, ExternalHandler } from './types.js';
import type { ParsedBlueprintData } from '@vict/runtime';

export interface AppFlowEntryConfig {
  /** Raw grammar YAML string */
  grammarYaml: string;

  /** Raw blueprint YAML string */
  blueprintYaml: string;

  /** Function handlers, keyed by handler name */
  handlers?: Record<string, FunctionHandler>;

  /** Effect handlers, keyed by effect handler name */
  effectHandlers?: Record<string, EffectHandler>;

  /** External handlers, keyed by external handler name */
  externals?: Record<string, ExternalHandler>;
}

export interface AppFlowEntry {
  /** Constructed AppGrammar instance */
  grammarInstance: AppGrammar;
  /** Pre-parsed blueprint data for engine load */
  parsedBlueprint: ParsedBlueprintData;
}

/**
 * Builds everything the runtime needs to boot an app-flow grammar.
 * Call this, then pass the result to runtime.boot().
 */
export function createAppFlowEntry(config: AppFlowEntryConfig): AppFlowEntry {
  // 1. Parse grammar
  const parsedGrammar = parseGrammar(config.grammarYaml);

  // 2. Build GrammarData
  const grammarData: GrammarData = {
    id: parsedGrammar.id,
    types: parsedGrammar.types.map(t => t.name),
    validConnections: parsedGrammar.validConnections,
    effectPhases: new Map(parsedGrammar.effectTypes.map(e => [e.name, e.phase])),
  };

  // 3. Create handler registry
  const registry = new HandlerRegistry();
  if (config.handlers) {
    for (const [name, handler] of Object.entries(config.handlers)) {
      registry.registerHandler(name, handler);
    }
  }
  if (config.effectHandlers) {
    for (const [name, handler] of Object.entries(config.effectHandlers)) {
      registry.registerEffectHandler(name, handler);
    }
  }
  if (config.externals) {
    for (const [name, handler] of Object.entries(config.externals)) {
      registry.registerExternal(name, handler);
    }
  }

  // 4. Create grammar instance
  const grammarInstance = new AppGrammar(grammarData, registry);

  // 5. Parse blueprint
  const parsed = parseBlueprint(config.blueprintYaml);

  return {
    grammarInstance,
    parsedBlueprint: {
      engine: parsed.engine,
      pieces: parsed.pieces,
      flows: parsed.flows,
      effects: parsed.effects,
    },
  };
}
```

---

## UPDATED RUNTIME TYPES

### BootConfig (updated)

```typescript
// runtime/src/types.ts

import type { GraphEngine, RuntimeEvent, LoggedEvent, GrammarSchema, LoadResult, GrammarDefinition } from '@vict/engine';
import type { ParsedBlueprintData } from './multi-runtime.js';

export interface BootConfig {
  /** Pre-built grammar instance */
  grammarInstance: GrammarDefinition;

  /** Pre-parsed blueprint data */
  parsedBlueprint: ParsedBlueprintData;
}
```

### AppInstance (updated)

Replace `AppGrammar` with `GrammarDefinition`. Replace `DataLayer` and `HandlerRegistry` with `any` — the runtime doesn't know about grammar-specific internals.

```typescript
export interface AppInstance {
  /** The running engine */
  engine: GraphEngine;

  /** The grammar instance */
  grammar: GrammarDefinition;

  // ── Execution ──

  /** Inject data at a node */
  inject(nodeId: string, payload: any): Promise<void>;

  /** Set the active execution flow */
  setFlow(flowName: string): void;

  // ── Data ──

  /** Read from a data store (grammar-specific, may not exist on all grammars) */
  read(storeId: string): any[];

  // ── Events ──

  /** Listen to engine events */
  onEvent(listener: (event: RuntimeEvent) => void): () => void;

  /** Listen to grammar events */
  onGrammarEvent(listener: (event: any) => void): () => void;

  // ── Agent Queryability ──

  describe(): GrammarSchema;
  getEngineLog(): LoggedEvent[];
  getGrammarLog(): any[];
  clearLogs(): void;
  check(blueprintYaml: string): LoadResult;
  execute(nodeId: string, payload: any): Promise<ExecutionResult>;
  inspect(): InspectionResult;
}
```

---

## UPDATED BOOT FUNCTION

```typescript
// runtime/src/runtime.ts

import { GraphEngine } from '@vict/engine';
import type { RuntimeEvent, LoggedEvent, BootableGrammar } from '@vict/engine';
import type { BootConfig, AppInstance, ExecutionResult, InspectionResult } from './types.js';

export async function boot(config: BootConfig): Promise<AppInstance> {
  const { grammarInstance: grammar, parsedBlueprint } = config;

  // 1. Pre-load pieces/flows into grammar (for validation during engine.load())
  if ('preBoot' in grammar) {
    (grammar as BootableGrammar).preBoot!({
      pieces: parsedBlueprint.pieces,
      flows: parsedBlueprint.flows,
      effects: parsedBlueprint.effects,
    });
  }

  // 2. Create engine + register grammar
  const engine = new GraphEngine();
  engine.registerGrammar(grammar);

  // 3. Load blueprint into engine
  const loadResult = engine.load(parsedBlueprint.engine);
  if (!loadResult.success) {
    throw new Error(`Blueprint load failed:\n${loadResult.errors.map(e => `  - ${e.message}`).join('\n')}`);
  }

  // 4. Post-load initialization via BootableGrammar lifecycle
  if ('boot' in grammar && typeof (grammar as BootableGrammar).boot === 'function') {
    await (grammar as BootableGrammar).boot!(
      {
        pieces: parsedBlueprint.pieces,
        flows: parsedBlueprint.flows,
        effects: parsedBlueprint.effects,
      },
      (nodeId) => engine.getOutgoing(nodeId)
    );
  }

  // 5. Return AppInstance
  const grammarEvents: any[] = [];

  return {
    engine,
    grammar,

    async inject(nodeId: string, payload: any): Promise<void> {
      await engine.inject(nodeId, payload);
    },

    read(storeId: string): any[] {
      if ('dataLayer' in grammar && (grammar as any).dataLayer) {
        return (grammar as any).dataLayer.read(storeId);
      }
      return [];
    },

    onEvent(listener: (event: RuntimeEvent) => void): () => void {
      return engine.onEvent(listener);
    },

    onGrammarEvent(listener: (event: any) => void): () => void {
      if ('onEvent' in grammar && typeof (grammar as any).onEvent === 'function') {
        return (grammar as any).onEvent(listener);
      }
      return () => {};
    },

    setFlow(flowName: string): void {
      if ('setExecutionFlow' in grammar) {
        (grammar as any).setExecutionFlow(flowName);
      }
    },

    // ── Agent Queryability ──

    describe() {
      return engine.describe();
    },

    getEngineLog() {
      return engine.getEventLog();
    },

    getGrammarLog() {
      return [...grammarEvents];
    },

    clearLogs() {
      engine.clearEventLog();
      grammarEvents.length = 0;
    },

    check(blueprintYaml: string) {
      // Note: check requires re-parsing the blueprint YAML.
      // This is a compromise — the runtime needs a parser to validate
      // new YAML without modifying the running app.
      // For now, consumers can call engine.check() directly with
      // pre-parsed data. This method will be revisited.
      throw new Error('check() requires a YAML parser — use engine.check() with pre-parsed data');
    },

    async execute(nodeId: string, payload: any): Promise<ExecutionResult> {
      const engineEvents: LoggedEvent[] = [];
      const capturedGrammarEvents: any[] = [];
      const start = Date.now();

      const unsubEngine = engine.onEvent(e => engineEvents.push(
        { t: Date.now() - start, event: e }
      ));
      const unsubGrammar = this.onGrammarEvent(e => capturedGrammarEvents.push(e));

      try {
        await engine.inject(nodeId, payload);
      } catch {
        // inject may throw — capture in result
      }

      unsubEngine();
      unsubGrammar();

      const errors = engineEvents
        .filter(e => e.event.type === 'node-error')
        .map(e => e.event.error);

      return {
        success: errors.length === 0,
        events: engineEvents,
        grammarEvents: capturedGrammarEvents,
        errors,
        duration: Date.now() - start,
      };
    },

    inspect(): InspectionResult {
      const grammarSchema = engine.describe();

      const pieces = ('pieces' in grammar) ?
        [...(grammar as any).pieces.values()].map((p: any) => ({
          id: p.id, type: p.type, does: p.does, ...p.properties,
        })) : [];

      const flows = ('flows' in grammar) ?
        [...(grammar as any).flows.values()].map((f: any) => ({
          name: f.name, does: f.does, connectionCount: f.connections.length,
        })) : [];

      const dataStores = ('dataLayer' in grammar) ?
        (grammar as any).dataLayer.snapshot() : {};

      const eventLog = engine.getEventLog();
      const errors = eventLog
        .filter(e => e.event.type === 'node-error')
        .map(e => e.event.error);

      return {
        grammar: grammarSchema,
        pieces,
        flows,
        dataStores,
        eventLog,
        errors,
      };
    },
  };
}
```

---

## check() COMPROMISE

The current `check()` calls `parseBlueprint()` — an app-flow import. Two options:

1. **Drop `check()` from `AppInstance`.** Consumers call `engine.check()` with pre-parsed data. Cleanest separation.
2. **Accept `check()` as the one exception.** Require callers to pass a parse function in config. Adds a function-typed field to `BootConfig`.

Recommendation: **Option 1 for now.** `check()` is agent-queryability sugar. The engine's `check()` already works. We can add it back as a convenience method later if needed.

---

## FILE CHANGES

### @vict/runtime
| File | Change |
|---|---|
| `src/runtime.ts` | Remove all app-flow imports. Accept `grammarInstance` + `parsedBlueprint`. Use `BootableGrammar` lifecycle. |
| `src/types.ts` | `BootConfig`: replace `grammarYaml`/`blueprintYaml`/`handlers` with `grammarInstance` + `parsedBlueprint`. `AppInstance`: replace `AppGrammar` with `GrammarDefinition`, drop `DataLayer`/`HandlerRegistry` typed fields. Move `ParsedBlueprintData` from `multi-runtime.ts` to `types.ts` (shared). |
| `src/index.ts` | Export `ParsedBlueprintData`. No changes to existing exports. |

### @vict/app-flow
| File | Change |
|---|---|
| `src/boot-factory.ts` | **New.** `createAppFlowEntry(config)` — factory function. |
| `src/index.ts` | Export `createAppFlowEntry`, `AppFlowEntry`, `AppFlowEntryConfig`. |

### @vict/gateway
| File | Change |
|---|---|
| `src/cli.ts` | Call `createAppFlowEntry()` then `boot()` instead of `boot({ grammarYaml, blueprintYaml, handlers })`. |

### Tests
| File | Change |
|---|---|
| `runtime/tests/runtime.test.ts` | Use `createAppFlowEntry()` to construct inputs. |
| `runtime/tests/queryability.test.ts` | Same. |
| `app-flow/tests/boot-factory.test.ts` | **New.** Test factory function. |

---

## BACKWARD COMPATIBILITY

This is a **breaking change** to `BootConfig` and `AppInstance`. The fields change. However:

- There are 5 consumers of `boot()` (gateway, 2 messenger files, runtime tests, gateway tests)
- Each is updated in the same commit
- `bootMulti()` is unaffected — it already uses the right shape

No gradual migration needed. The blast radius is small and known.

---

## LAYER IMPACT ASSESSMENT

| Layer | Impact |
|---|---|
| `@vict/engine` | **None.** Zero changes. |
| `@vict/runtime` | **Reduced surface.** Drops app-flow dependency entirely. `boot()` becomes grammar-agnostic. |
| `@vict/app-flow` | **New file.** `boot-factory.ts`. No existing files change. |
| `@vict/gateway` | **Adapter change.** One line in `cli.ts` changes from direct boot to factory-then-boot. |
| `@vict/pi-service` | **Future consumer.** Can now use `boot()` without the runtime knowing about pi-service. |
| `@vict/cli` | **None.** Already uses `bootMulti()`. |

Dependency direction after: runtime depends on engine only. App-flow depends on engine + runtime (for types). Gateway depends on runtime + app-flow. Clean downward flow.
