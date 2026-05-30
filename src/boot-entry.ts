// ============================================================
// BOOT ENTRY — Convenience wrapper for multi-language boot
// ============================================================
//
// Creates a GrammarEntry (matching runtime's GrammarEntry interface)
// from grammar + blueprint YAML strings. Optionally registers
// handler modules (from import.meta.glob or similar).
//
// Apps CAN construct entries manually. This reduces boilerplate.

import type { ParsedBlueprintData } from '@vict/engine';
import type { GrammarDefinition } from '@vict/engine';
import { parseGrammar, parseBlueprint } from '@vict/grammar';
import { AppGrammar } from './module.js';
import type { GrammarData } from './module.js';
import { HandlerRegistry } from './handler-registry.js';

export interface AppGrammarEntryConfig {
  /** Raw grammar.yaml string */
  grammarYaml: string;
  /** Raw blueprint.yaml string */
  blueprintYaml: string;
  /** Optional handler modules (path → module) from import.meta.glob */
  handlerModules?: Record<string, any>;
}

export interface AppGrammarEntry {
  /** AppGrammar instance */
  grammar: GrammarDefinition;
  /** Parsed blueprint data */
  parsedBlueprint: ParsedBlueprintData;
}

/**
 * Create a GrammarEntry for bootMulti() from grammar + blueprint YAML.
 *
 * Parses both YAML strings, creates an AppGrammar instance,
 * optionally registers handler modules, and returns the entry.
 */
export function createAppGrammarEntry(config: AppGrammarEntryConfig): AppGrammarEntry {
  const { grammarYaml, blueprintYaml, handlerModules } = config;

  // 1. Parse grammar.yaml
  const parsedGrammar = parseGrammar(grammarYaml);

  // 2. Parse blueprint.yaml
  const parsedBlueprint = parseBlueprint(blueprintYaml);

  // 3. Build GrammarData from parsed grammar
  const grammarData: GrammarData = {
    id: parsedGrammar.id,
    types: parsedGrammar.types.map(t => t.name),
    validConnections: parsedGrammar.validConnections,
    effectPhases: new Map(parsedGrammar.effectTypes.map(e => [e.name, e.phase])),
    contracts: parsedGrammar.contracts as any,
    typeDefinitions: parsedGrammar.types,
    behaviors: parsedGrammar.behaviors,
    guide: parsedGrammar.guide as any,
  };

  // 4. Create grammar instance
  const handlerRegistry = new HandlerRegistry();
  const grammar = new AppGrammar(grammarData, handlerRegistry);

  // 5. Register handler modules if provided
  if (handlerModules) {
    handlerRegistry.loadHandlersFromModules(handlerModules);
  }

  // 6. Build ParsedBlueprintData
  const parsedBlueprintData: ParsedBlueprintData = {
    engine: parsedBlueprint.engine,
    pieces: parsedBlueprint.pieces,
    flows: parsedBlueprint.flows,
    effects: parsedBlueprint.effects,
  };

  return {
    grammar,
    parsedBlueprint: parsedBlueprintData,
  };
}
