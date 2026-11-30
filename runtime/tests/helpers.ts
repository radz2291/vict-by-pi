// ============================================================
// TEST HELPER — Builds app-flow entry without createAppFlowEntry
// ============================================================
//
// Replaces the old createAppFlowEntry() boot factory pattern.
// Uses @vict/grammar for parsing + AppGrammar directly.

import { parseGrammar, parseBlueprint } from '@vict/grammar';
import type { ParsedBlueprintData } from '@vict/engine';
import { AppGrammar } from '@vict/lang-app';
import type { GrammarData, FunctionHandler, EffectHandler, ExternalHandler } from '@vict/lang-app';

export interface TestEntryConfig {
  grammarYaml: string;
  blueprintYaml: string;
  handlers?: Record<string, FunctionHandler>;
  effectHandlers?: Record<string, EffectHandler>;
  externals?: Record<string, ExternalHandler>;
}

export interface TestEntry {
  grammar: AppGrammar;
  parsedBlueprint: ParsedBlueprintData;
  checkParser: (yaml: string) => ParsedBlueprintData;
}

export function createTestEntry(config: TestEntryConfig): TestEntry {
  // 1. Parse grammar
  const parsedGrammar = parseGrammar(config.grammarYaml);

  // 2. Build GrammarData
  const grammarData: GrammarData = {
    id: parsedGrammar.id,
    types: parsedGrammar.types.map(t => t.name),
    validConnections: parsedGrammar.validConnections,
    effectPhases: new Map(parsedGrammar.effectTypes.map(e => [e.name, e.phase])),
    contracts: parsedGrammar.contracts,
    typeDefinitions: parsedGrammar.types,
    behaviors: parsedGrammar.behaviors,
    guide: parsedGrammar.guide as any,
  };

  // 3. Create handler registry via AppGrammar
  const grammar = new AppGrammar(grammarData);

  // Register handlers
  if (config.handlers) {
    for (const [name, handler] of Object.entries(config.handlers)) {
      grammar.handlerRegistry.registerHandler(name, handler);
    }
  }
  if (config.effectHandlers) {
    for (const [name, handler] of Object.entries(config.effectHandlers)) {
      grammar.handlerRegistry.registerEffectHandler(name, handler);
    }
  }
  if (config.externals) {
    for (const [name, handler] of Object.entries(config.externals)) {
      grammar.handlerRegistry.registerExternal(name, handler);
    }
  }

  // 4. Parse blueprint
  const parsed = parseBlueprint(config.blueprintYaml);

  return {
    grammar,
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