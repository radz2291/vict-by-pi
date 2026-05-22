// ============================================================
// BLUEPRINT PARSER — Parses blueprint.yaml → pieces, flows, effects
// ============================================================
//
// Two formats, same engine:
//   blueprint.yaml → ParsedBlueprint (pieces, flows, effects, engine data)
//   module.yaml    → ParsedModule    (pieces, flows, engine data)
//
// Also handles merging modules into a root blueprint.
// Extracted from app-flow/parser.ts — generalized for all languages.

import yaml from 'js-yaml';
import type { NodeDefinition, EdgeDefinition } from '@vict/engine';
import type {
  ParsedBlueprint,
  ParsedModule,
  Piece,
  Flow,
  Connection,
  Effect,
} from '../types.js';
import { validateStructure } from '../structure/piece.js';

// ── YAML Shapes ─────────────────────────────────────────────

interface YamlPiece {
  id: string;
  type: string;
  does: string;
  [key: string]: any;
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
  const effects: Effect[] = (raw.effects ?? []).map(e => ({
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
      grammar: raw.grammar ?? 'app',
      nodes,
      edges,
    },
    app: raw.app ?? { name: '', description: '' },
    grammarId: raw.grammar ?? 'app',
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
function flattenPool(pool: YamlPool): Piece[] {
  if (Array.isArray(pool)) {
    return pool.map(p => mapPiece(p));
  }

  // Bin-grouped object
  const pieces: Piece[] = [];
  for (const [binName, binPieces] of Object.entries(pool)) {
    if (!Array.isArray(binPieces)) continue;
    for (const p of binPieces) {
      pieces.push(mapPiece(p, binName));
    }
  }
  return pieces;
}

/** Map a raw YAML piece to Piece */
function mapPiece(raw: YamlPiece, bin?: string): Piece {
  const { id, type, does, contains, ...rest } = raw;

  return {
    id,
    type,
    does,
    contains: contains || undefined,
    properties: { ...rest },
    bin,
  };
}

/** Map a raw YAML flow to Flow */
function mapFlow(raw: YamlFlow): Flow {
  return {
    name: raw.name,
    does: raw.does,
    connections: (raw.connections ?? []).map((c): Connection => ({
      from: c.from,
      to: c.to,
      carries: c.carries,
      on: c.on,
    })),
    config: raw.config,
  };
}

/** Convert a Piece to an engine NodeDefinition */
function pieceToNode(piece: Piece): NodeDefinition {
  return {
    id: piece.id,
    type: piece.type,
    properties: piece.properties,
    children: piece.contains,
  };
}

/** Convert a Flow's connections to engine EdgeDefinitions */
function flowToEdges(flow: Flow): EdgeDefinition[] {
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
