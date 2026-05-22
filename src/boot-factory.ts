// ============================================================
// BOOT FACTORY — Constructs app-flow grammar + blueprint for runtime
// ============================================================
//
// Owns app-flow-specific construction: parsing YAML, creating
// HandlerRegistry, building AppGrammar. Returns everything the
// grammar-agnostic runtime needs.

import { AppGrammar } from './grammar.js';
import type { GrammarData } from './grammar.js';
import { HandlerRegistry } from './handler-registry.js';
import { parseGrammar, parseBlueprint } from './parser.js';
import type {
  FunctionHandler,
  EffectHandler,
  ExternalHandler,
} from './types.js';
import type { ParsedBlueprintData } from '@vict/engine';

// ── Config ──────────────────────────────────────────────────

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

  /**
   * Auto-discovered handler modules (e.g. Vite's import.meta.glob).
   * Each module's `handler` export is registered by filename.
   * Drop a file in handlers/ — no other changes needed.
   */
  handlerModules?: Record<string, any>;

  /** Auto-discovered effect handler modules */
  effectModules?: Record<string, any>;

  /** Auto-discovered external handler modules */
  externalModules?: Record<string, any>;
}

export interface AppFlowEntry {
  /** Constructed AppGrammar instance */
  grammar: AppGrammar;

  /** Pre-parsed blueprint data for engine load */
  parsedBlueprint: ParsedBlueprintData;

  /** Parser function for check() support */
  checkParser: (yaml: string) => ParsedBlueprintData;
}

// ── Factory ─────────────────────────────────────────────────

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
    contracts: parsedGrammar.contracts,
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

  // Auto-discovered modules — convention over manual registration
  if (config.handlerModules) {
    registry.loadHandlersFromModules(config.handlerModules);
  }
  if (config.effectModules) {
    registry.loadEffectsFromModules(config.effectModules);
  }
  if (config.externalModules) {
    registry.loadExternalsFromModules(config.externalModules);
  }

  // 4. Create grammar instance
  const grammarInstance = new AppGrammar(grammarData, registry);

  // 5. Parse blueprint
  const parsed = parseBlueprint(config.blueprintYaml);

  return {
    grammar: grammarInstance,
    parsedBlueprint: {
      engine: parsed.engine,
      pieces: parsed.pieces,
      flows: parsed.flows,
      effects: parsed.effects,
    },
    checkParser: (yaml: string): ParsedBlueprintData => {
      const p = parseBlueprint(yaml);
      return {
        engine: p.engine,
        pieces: p.pieces,
        flows: p.flows,
        effects: p.effects,
      };
    },
  };
}
