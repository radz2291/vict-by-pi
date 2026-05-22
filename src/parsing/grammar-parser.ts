// ============================================================
// GRAMMAR PARSER — Parses grammar.yaml → types + connections
// ============================================================
//
// Reads the grammar.yaml format (grammar.types, grammar.effects)
// and produces a ParsedGrammar. Works for any language module's
// grammar.yaml — app-flow, pi-service, layout, etc.

import yaml from 'js-yaml';
import type {
  ParsedGrammar,
  GrammarTypeDefinition,
  GrammarPropertyDefinition,
  GrammarEffectDefinition,
} from '../types.js';

// ── YAML Shapes (what js-yaml produces) ─────────────────────

interface YamlProperty {
  name: string;
  description?: string;
  values?: string[];
  type?: string;
}

interface YamlType {
  name: string;
  description?: string;
  connectsTo: string[];
  properties?: YamlProperty[];
  processor?: string;
}

interface YamlEffect {
  name: string;
  phase: string;
  description?: string;
}

interface YamlGrammar {
  name: string;
  types: YamlType[];
  effects?: YamlEffect[];
}

interface YamlRoot {
  grammar: YamlGrammar;
}

// ── parseGrammar ────────────────────────────────────────────

export function parseGrammar(yamlString: string): ParsedGrammar {
  const raw = yaml.load(yamlString) as YamlRoot;

  if (!raw?.grammar) {
    throw new Error('Invalid grammar YAML: missing top-level "grammar" key');
  }

  const g = raw.grammar;

  const types: GrammarTypeDefinition[] = (g.types ?? []).map(t => ({
    name: t.name,
    description: t.description ?? '',
    connectsTo: t.connectsTo ?? [],
    properties: (t.properties ?? []).map((p): GrammarPropertyDefinition => ({
      name: p.name,
      description: p.description,
      values: p.values,
      type: p.type,
    })),
    processor: t.processor,
  }));

  const effectTypes: GrammarEffectDefinition[] = (g.effects ?? []).map(e => ({
    name: e.name,
    phase: e.phase as 'pre' | 'wrap' | 'post',
    description: e.description,
  }));

  // Derive valid connections from type.connectsTo
  const validConnections: [string, string][] = types.flatMap(t =>
    t.connectsTo.map(target => [t.name, target] as [string, string])
  );

  return {
    id: g.name,
    types,
    effectTypes,
    validConnections,
  };
}
