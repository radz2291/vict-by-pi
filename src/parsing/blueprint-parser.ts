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
  carries?: string;
  on?: string;
  error?: boolean;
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

// v4-B flat format
interface YamlBlueprintFlat {
  pieces?: YamlPiece[];
  flows?: YamlFlow[];
  effects?: YamlEffect[];
  modules?: string[];
}

// Legacy fusion.pool format
interface YamlBlueprintLegacy {
  app: { name: string; description: string };
  grammar?: string;
  modules?: string[];
  fusion: {
    pool: YamlPool;
    flows: YamlFlow[];
  };
  effects?: YamlEffect[];
}

type YamlBlueprint = YamlBlueprintFlat | YamlBlueprintLegacy;

interface YamlModule {
  pieces?: YamlPiece[];
  flows?: YamlFlow[];
  // Legacy
  fusion?: {
    pool?: YamlPool;
    flows?: YamlFlow[];
  };
}

// ── parseBlueprint ──────────────────────────────────────────

export function parseBlueprint(yamlString: string): ParsedBlueprint {
  const raw = yaml.load(yamlString) as YamlBlueprint;

  if (!raw || (typeof raw !== 'object')) {
    throw new Error('Invalid blueprint YAML: empty or not an object');
  }

  // Detect format: v4-B flat (top-level pieces) vs legacy (fusion.pool)
  const isFlat = 'pieces' in raw && !('fusion' in raw);

  let pieces: Piece[];
  let flows: Flow[];
  let effects: Effect[];
  let grammarId: string;
  let appName: { name: string; description: string };
  let modules: string[];

  if (isFlat) {
    const flat = raw as YamlBlueprintFlat;
    pieces = (flat.pieces ?? []).map(p => mapPiece(p));
    flows = (flat.flows ?? []).map(mapFlow);
    effects = (flat.effects ?? []).map(e => ({
      on: e.on,
      type: e.type,
      handler: e.handler,
      rule: e.rule,
    }));
    grammarId = 'app';
    appName = { name: '', description: '' };
    modules = flat.modules ?? [];
  } else {
    const legacy = raw as YamlBlueprintLegacy;
    if (!legacy.fusion) {
      // Provide helpful message for common format mistakes
      if ('pieces' in raw) {
        throw new Error('Invalid blueprint YAML: found "pieces" but also other top-level keys. Use v4-B flat format (top-level "pieces" and "flows" keys) or legacy format ("fusion" key).');
      }
      throw new Error('Invalid blueprint YAML: missing top-level "pieces" key (v4-B format) or "fusion" key (legacy format)');
    }
    pieces = flattenPool(legacy.fusion.pool ?? []);
    flows = (legacy.fusion.flows ?? []).map(mapFlow);
    effects = (legacy.effects ?? []).map(e => ({
      on: e.on,
      type: e.type,
      handler: e.handler,
      rule: e.rule,
    }));
    grammarId = legacy.grammar ?? 'app';
    appName = legacy.app ?? { name: '', description: '' };
    modules = legacy.modules ?? [];
  }

  // Structural validation (skip reference checks if modules present)
  const hasModules = modules.length > 0;
  const errors = validateStructure(pieces, flows, hasModules);

  if (errors.length > 0) {
    throw new Error(`Blueprint validation failed:\n${errors.map(e => `  - ${e.message}`).join('\n')}`);
  }

  // Convert to engine data
  const nodes: NodeDefinition[] = pieces.map(pieceToNode);
  const edges: EdgeDefinition[] = flows.flatMap(flowToEdges);

  return {
    engine: {
      grammar: grammarId,
      nodes,
      edges,
    },
    app: appName,
    grammarId,
    pieces,
    flows,
    effects,
    modulePaths: modules,
  };
}

// ── parseModule ─────────────────────────────────────────────

export function parseModule(yamlString: string): ParsedModule {
  const raw = yaml.load(yamlString) as YamlModule;

  if (!raw || (typeof raw !== 'object')) {
    throw new Error('Invalid module YAML: empty or not an object');
  }

  // Detect format: v4-B flat (top-level pieces) vs legacy (fusion.pool)
  let pieces: Piece[];
  let flows: Flow[];

  if (raw.pieces) {
    // v4-B flat format
    pieces = (raw.pieces ?? []).map(p => mapPiece(p));
    flows = (raw.flows ?? []).map(mapFlow);
  } else if (raw.fusion) {
    // Legacy format
    pieces = flattenPool(raw.fusion.pool ?? []);
    flows = (raw.fusion.flows ?? []).map(mapFlow);
  } else {
    throw new Error('Invalid module YAML: missing "pieces" or "fusion" key');
  }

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
  const { id, type, does, contains, input, output, properties: rawProperties, ...rest } = raw;

  // Merge explicit properties with remaining fields
  // If YAML has `properties: { over: items }`, use that as the base
  // and spread any other unknown fields on top (e.g., `handler`, `behavior`)
  //
  // Handle double-nesting: if the user wrote
  //   properties:
  //     properties:
  //       over: items
  // the parser will see rawProperties = { properties: { over: items } }.
  // We detect this and flatten: pull out the inner `properties` object.
  let baseProperties: Record<string, any>;
  if (
    typeof rawProperties === 'object' &&
    rawProperties !== null &&
    'properties' in rawProperties &&
    typeof rawProperties.properties === 'object' &&
    rawProperties.properties !== null &&
    // Only flatten if the outer object has ONLY the `properties` key
    Object.keys(rawProperties).length === 1
  ) {
    // Double-nested: flatten properties.properties → properties
    baseProperties = rawProperties.properties;
  } else {
    baseProperties = (typeof rawProperties === 'object' && rawProperties !== null) ? rawProperties : {};
  }

  const mergedProperties = {
    ...baseProperties,
    ...rest,
  };

  return {
    id,
    type,
    does,
    contains: contains || undefined,
    input: input || undefined,
    output: output || undefined,
    properties: mergedProperties,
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
      carries: c.carries ?? `${c.from}-${c.to}`,
      on: c.on,
      error: c.error,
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
      ...(conn.error ? { error: true } : {}),
    },
    scope: flow.name,
  }));
}
