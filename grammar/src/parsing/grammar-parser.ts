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
  ContractDefinition,
  ContractField,
  FieldType,
  BehaviorDefinition,
  GuideDefinition,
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
  outputFormat?: string;
  sideEffects?: 'none' | 'internal-only' | 'full';
}

interface YamlEffect {
  name: string;
  phase: string;
  description?: string;
}

interface YamlContractField {
  name: string;
  type: string;
  required: boolean;
  values?: string[];
  of?: string;
  description?: string;
}

interface YamlContract {
  name: string;
  fields: YamlContractField[];
}

interface YamlBehaviorField {
  name: string;
  type: string;
  required: boolean;
  description: string;
}

interface YamlBehavior {
  name: string;
  description: string;
  body?: string;
  fields?: YamlBehaviorField[];
}

interface YamlGuideProcedure {
  steps: string[];
  pitfalls?: string[];
}

interface YamlEdgeProperty {
  type: string;
  values?: string[];
  description: string;
  example?: Record<string, any>;
}

interface YamlGuide {
  procedures?: Record<string, YamlGuideProcedure>;
  rules?: string[];
  'edge-properties'?: Record<string, YamlEdgeProperty>;
}

interface YamlGrammar {
  name: string;
  types: YamlType[];
  effects?: YamlEffect[];
  contracts?: YamlContract[];
  behaviors?: YamlBehavior[];
  guide?: YamlGuide;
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

  // Validate that types is an array
  if (g.types !== undefined && !Array.isArray(g.types)) {
    throw new Error('Invalid grammar YAML: "types" must be an array, got ' + typeof g.types);
  }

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
    outputFormat: t.outputFormat,
    sideEffects: t.sideEffects,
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

  if (g.contracts !== undefined && !Array.isArray(g.contracts)) {
    throw new Error('Invalid grammar YAML: "contracts" must be an array, got ' + typeof g.contracts);
  }

  const contracts: ContractDefinition[] = (g.contracts ?? []).map(c => ({
    name: c.name,
    fields: c.fields.map((f): ContractField => ({
      name: f.name,
      type: f.type as FieldType,
      required: f.required,
      values: f.values,
      of: f.of,
      description: f.description,
    })),
  }));

  const behaviors: BehaviorDefinition[] = (g.behaviors ?? []).map(b => ({
    name: b.name,
    description: b.description,
    body: b.body,
    fields: b.fields,
  }));

  let guide: GuideDefinition | undefined;
  if (g.guide) {
    guide = {};
    if (g.guide.procedures) {
      guide.procedures = {};
      for (const [key, proc] of Object.entries(g.guide.procedures)) {
        guide.procedures[key] = {
          steps: proc.steps,
          pitfalls: proc.pitfalls,
        };
      }
    }
    if (g.guide.rules) {
      guide.rules = g.guide.rules;
    }
    if ((g.guide as any)['edge-properties']) {
      (guide as any)['edge-properties'] = (g.guide as any)['edge-properties'];
    }
  }

  return {
    id: g.name,
    types,
    effectTypes,
    validConnections,
    contracts: contracts.length > 0 ? contracts : undefined,
    behaviors: behaviors.length > 0 ? behaviors : undefined,
    guide,
  };
}
