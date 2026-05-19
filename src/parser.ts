// ============================================================
// PARSER — Reads pi-chat.yaml into engine data objects
// ============================================================
//
// The grammar owns its YAML format.
// Parses fusion.pool + fusion.flows into pieces, engine nodes/edges.
// Properties stay flat — no double-wrapping.

import yaml from 'js-yaml';
import type { NodeDefinition, EdgeDefinition } from '@vict/engine';
import type {
  PiChatPiece,
  PiChatFlow,
  PiChatConnection,
  PiChatEffect,
  ParsedPiChatBlueprint,
} from './types.js';

// ── YAML Shapes (what js-yaml produces) ─────────────────────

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
  fusion: {
    pool: YamlPool;
    flows: YamlFlow[];
  };
  effects?: YamlEffect[];
}

// ── parseBlueprint ──────────────────────────────────────────

export function parseBlueprint(yamlString: string): ParsedPiChatBlueprint {
  const raw = yaml.load(yamlString) as YamlBlueprint;

  if (!raw?.fusion) {
    throw new Error('Invalid blueprint YAML: missing "fusion" key');
  }

  // Flatten pool — supports flat array and bin-grouped object
  const pieces = flattenPool(raw.fusion.pool ?? []);

  // Validate structure
  const errors = validateStructure(pieces);
  if (errors.length > 0) {
    throw new Error(`Blueprint validation failed:\n${errors.map(e => `  - ${e}`).join('\n')}`);
  }

  // Map flows
  const flows = (raw.fusion.flows ?? []).map(mapFlow);

  // Map effects
  const effects: PiChatEffect[] = (raw.effects ?? []).map(e => ({
    on: e.on,
    type: e.type,
    handler: e.handler,
    rule: e.rule,
  }));

  // Convert to engine data
  const nodes: NodeDefinition[] = pieces.map(pieceToNode);
  const edges: EdgeDefinition[] = flows.flatMap(flowToEdges);

  return {
    engine: {
      grammar: raw.grammar ?? 'pi-chat',
      nodes,
      edges,
    },
    pieces,
    flows,
    effects,
  };
}

// ── Internal Helpers ────────────────────────────────────────

function flattenPool(pool: YamlPool): PiChatPiece[] {
  if (Array.isArray(pool)) {
    return pool.map(mapPiece);
  }

  const pieces: PiChatPiece[] = [];
  for (const [, binPieces] of Object.entries(pool)) {
    if (!Array.isArray(binPieces)) continue;
    for (const p of binPieces) {
      pieces.push(mapPiece(p));
    }
  }
  return pieces;
}

/** Extract id/type/does, everything else → properties (flat) */
function mapPiece(raw: YamlPiece): PiChatPiece {
  const { id, type, does, ...rest } = raw;

  // If YAML had an explicit `properties:` block, unwrap it
  const props = rest.properties && typeof rest.properties === 'object' && !Array.isArray(rest.properties)
    ? { ...rest.properties }
    : { ...rest };

  return { id, type, does, properties: props };
}

function mapFlow(raw: YamlFlow): PiChatFlow {
  return {
    name: raw.name,
    does: raw.does,
    connections: (raw.connections ?? []).map((c): PiChatConnection => ({
      from: c.from,
      to: c.to,
      carries: c.carries,
      on: c.on,
    })),
  };
}

function pieceToNode(piece: PiChatPiece): NodeDefinition {
  return {
    id: piece.id,
    type: piece.type,
    properties: piece.properties,
  };
}

function flowToEdges(flow: PiChatFlow): EdgeDefinition[] {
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

// ── Validation ──────────────────────────────────────────────

function validateStructure(pieces: PiChatPiece[]): string[] {
  const errors: string[] = [];

  // Required fields
  for (const piece of pieces) {
    if (!piece.id) errors.push(`Piece missing required field: id`);
    if (!piece.type) errors.push(`Piece missing required field: type${piece.id ? ` (id: ${piece.id})` : ''}`);
    if (!piece.does) errors.push(`Piece missing required field: does${piece.id ? ` (id: ${piece.id})` : ''}`);
  }

  // Duplicate IDs
  const seen = new Set<string>();
  for (const piece of pieces) {
    if (piece.id && seen.has(piece.id)) {
      errors.push(`Duplicate piece ID "${piece.id}"`);
    }
    if (piece.id) seen.add(piece.id);
  }

  return errors;
}
