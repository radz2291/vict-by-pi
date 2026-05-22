// ============================================================
// PARSER — Reads YAML into engine data objects
// ============================================================
//
// Two formats, same engine:
//   grammar.yaml   → ParsedGrammar   (types, rules, effects)
//   blueprint.yaml → ParsedBlueprint (pieces, flows, effects)
//
// Both are graphs. Both produce data the engine can consume.
// Part of the grammar — the grammar owns its YAML format.

import yaml from 'js-yaml';
import type { NodeDefinition, EdgeDefinition } from '@vict/engine';
import type {
  ParsedGrammar,
  ParsedBlueprint,
  ParsedModule,
  AppPiece,
  AppFlow,
  AppConnection,
  AppEffect,
  GrammarTypeDefinition,
  GrammarPropertyDefinition,
  GrammarEffectDefinition,
  ContractDefinition,
} from './types.js';
import { validateStructure } from './blueprint-validators.js';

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
  processor: string;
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
}

interface YamlContract {
  name: string;
  extends?: string;
  fields: YamlContractField[];
}

interface YamlGrammar {
  name: string;
  types: YamlType[];
  effects?: YamlEffect[];
  contracts?: YamlContract[];
}

interface YamlPiece {
  id: string;
  type: string;
  does: string;
  input?: string;
  output?: string;
  [key: string]: any;       // all other fields → properties
}

interface YamlConnection {
  from: string;
  to: string;
  carries: string;
  on?: string;
}

interface YamlFlow {
  name: string;
  does: string;
  connections: YamlConnection[];
  config?: Record<string, Record<string, any>>;
}

interface YamlEffect {
  on: string;
  type: string;
  handler: string;
  rule: string;
}

type YamlPool = YamlPiece[] | Record<string, YamlPiece[]>;

interface YamlBlueprint {
  app: { name: string; description: string };
  grammar?: string;
  modules?: string[];
  fusion: {
    pool: YamlPool;
    flows: YamlFlow[];
  };
  effects?: YamlEffect[];
}

interface YamlModule {
  fusion: {
    pool?: YamlPool;
    flows?: YamlFlow[];
  };
}

// ── parseGrammar ────────────────────────────────────────────

export function parseGrammar(yamlString: string): ParsedGrammar {
  const raw = yaml.load(yamlString) as { grammar: YamlGrammar };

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

  // Parse contracts
  const contracts: ContractDefinition[] = (g.contracts ?? []).map(c => ({
    name: c.name,
    extends: c.extends,
    fields: (c.fields ?? []).map(f => ({
      name: f.name,
      type: f.type as any,
      required: f.required ?? false,
      values: f.values,
      of: f.of,
    })),
  }));

  return {
    id: g.name,
    types,
    effectTypes,
    validConnections,
    contracts,
  };
}

// ── parseBlueprint ──────────────────────────────────────────

export function parseBlueprint(yamlString: string): ParsedBlueprint {
  const raw = yaml.load(yamlString) as YamlBlueprint;

  if (!raw?.fusion) {
    throw new Error('Invalid blueprint YAML: missing "fusion" key');
  }

  // Flatten pool — supports both flat array and bin-grouped object
  const pieces = flattenPool(raw.fusion.pool ?? []);

  // Map flows
  const flows = (raw.fusion.flows ?? []).map(mapFlow);

  // Map effects
  const effects: AppEffect[] = (raw.effects ?? []).map(e => ({
    on: e.on,
    type: e.type,
    handler: e.handler,
    rule: e.rule,
  }));

  // Structural validation (skip reference checks if modules present)
  const hasModules = (raw.modules?.length ?? 0) > 0;
  const errors = validateStructure(
    pieces,
    flows,
    hasModules
  );

  if (errors.length > 0) {
    throw new Error(`Blueprint validation failed:\n${errors.map(e => `  - ${e.message}`).join('\n')}`);
  }

  // Convert to engine data
  const nodes: NodeDefinition[] = pieces.map(pieceToNode);
  const edges: EdgeDefinition[] = flows.flatMap(flowToEdges);

  return {
    engine: {
      grammar: raw.grammar ?? 'ara-app',
      nodes,
      edges,
    },
    app: raw.app ?? { name: '', description: '' },
    grammarId: raw.grammar ?? 'ara-app',
    pieces,
    flows,
    effects,
    modulePaths: raw.modules ?? [],
  };
}

// ── parseModule ─────────────────────────────────────────────

export function parseModule(yamlString: string): ParsedModule {
  const raw = yaml.load(yamlString) as YamlModule;

  if (!raw?.fusion) {
    throw new Error('Invalid module YAML: missing "fusion" key');
  }

  const pieces = flattenPool(raw.fusion.pool ?? []);
  const flows = (raw.fusion.flows ?? []).map(mapFlow);

  // Convert to engine data
  const nodes: NodeDefinition[] = pieces.map(pieceToNode);
  const edges: EdgeDefinition[] = flows.flatMap(flowToEdges);

  return {
    engine: { nodes, edges },
    pieces,
    flows,
  };
}

// ── mergeModules ────────────────────────────────────────────

export function mergeModules(root: ParsedBlueprint, modules: ParsedModule[]): ParsedBlueprint {
  const allPieces = [...root.pieces];
  const allFlows = [...root.flows];
  const allNodes = [...root.engine.nodes];
  const allEdges = [...root.engine.edges];

  for (const mod of modules) {
    // Check for duplicate IDs
    const existingIds = new Set(allPieces.map(p => p.id));
    for (const piece of mod.pieces) {
      if (existingIds.has(piece.id)) {
        throw new Error(`Duplicate piece ID "${piece.id}" across modules`);
      }
    }

    allPieces.push(...mod.pieces);
    allFlows.push(...mod.flows);
    allNodes.push(...mod.engine.nodes);
    allEdges.push(...mod.engine.edges);
  }

  return {
    engine: {
      grammar: root.engine.grammar,
      nodes: allNodes,
      edges: allEdges,
    },
    app: root.app,
    grammarId: root.grammarId,
    pieces: allPieces,
    flows: allFlows,
    effects: root.effects,
    modulePaths: root.modulePaths,
  };
}

// ── Internal Helpers ────────────────────────────────────────

/** Flatten pool — supports flat array and bin-grouped object */
function flattenPool(pool: YamlPool): AppPiece[] {
  if (Array.isArray(pool)) {
    return pool.map(p => mapPiece(p));
  }

  // Bin-grouped object
  const pieces: AppPiece[] = [];
  for (const [binName, binPieces] of Object.entries(pool)) {
    if (!Array.isArray(binPieces)) continue;
    for (const p of binPieces) {
      pieces.push(mapPiece(p, binName));
    }
  }
  return pieces;
}

/** Map a raw YAML piece to AppPiece */
function mapPiece(raw: YamlPiece, bin?: string): AppPiece {
  // Extract known structural fields, everything else → properties
  const { id, type, does, contains, input, output, ...rest } = raw;

  return {
    id,
    type,
    does,
    contains: contains || undefined,
    input,
    output,
    properties: { ...rest },
    bin,
  };
}

/** Map a raw YAML flow to AppFlow */
function mapFlow(raw: YamlFlow): AppFlow {
  return {
    name: raw.name,
    does: raw.does,
    connections: (raw.connections ?? []).map((c): AppConnection => ({
      from: c.from,
      to: c.to,
      carries: c.carries,
      on: c.on,
    })),
    config: raw.config,
  };
}

/** Convert an AppPiece to an engine NodeDefinition */
function pieceToNode(piece: AppPiece): NodeDefinition {
  return {
    id: piece.id,
    type: piece.type,
    properties: piece.properties,
    children: piece.contains,
  };
}

/** Convert an AppFlow's connections to engine EdgeDefinitions */
function flowToEdges(flow: AppFlow): EdgeDefinition[] {
  return flow.connections.map((conn, i) => ({
    id: `${flow.name}:${conn.from}->${conn.to}:${i}`,
    from: conn.from,
    to: conn.to,
    properties: {
      carries: conn.carries,
      ...(conn.on ? { on: conn.on } : {}),
    },
    scope: flow.name,
  }));
}
