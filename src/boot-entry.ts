// ============================================================
// BOOT ENTRY — Convenience wrapper for multi-language boot
// ============================================================
//
// Creates a GrammarEntry (matching runtime's GrammarEntry interface)
// from layout YAML. Layout produces zero engine nodes and zero edges
// — it's structural, not data flow.
//
// Apps CAN construct entries manually. This reduces boilerplate.

import type { GrammarDefinition, ParsedBlueprintData } from '@vict/engine';
import { LayoutGrammar } from './grammar.js';
import { parseLayoutBlueprint } from './parser.js';
import type { Screen } from './types.js';

export interface LayoutGrammarEntry {
  /** LayoutGrammar instance */
  grammar: GrammarDefinition;
  /** Parsed blueprint — zero engine nodes, zero edges */
  parsedBlueprint: ParsedBlueprintData;
  /** Parsed screen definitions from layout YAML */
  screens: Screen[];
}

/**
 * Create a GrammarEntry for bootMulti() from layout YAML.
 *
 * Parses the layout YAML, creates a LayoutGrammar instance,
 * and returns the entry matching runtime's GrammarEntry interface.
 * The parsed screens are available as a property for the app to extract.
 */
export function createLayoutGrammarEntry(layoutYaml: string): LayoutGrammarEntry {
  const parsed = parseLayoutBlueprint(layoutYaml);

  const grammar = new LayoutGrammar();
  grammar.screens = parsed.screens;

  // Layout produces zero engine nodes and zero edges
  const parsedBlueprint: ParsedBlueprintData = {
    engine: {
      grammar: 'layout',
      nodes: [],
      edges: [],
    },
    pieces: [],
    flows: [],
    effects: [],
  };

  return {
    grammar,
    parsedBlueprint,
    screens: parsed.screens,
  };
}
