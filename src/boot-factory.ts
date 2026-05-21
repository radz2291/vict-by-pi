// ============================================================
// BOOT FACTORY — Constructs layout grammar + blueprint for runtime
// ============================================================
//
// Owns layout-specific construction: parsing YAML, building
// LayoutGrammar, validating screens. Returns everything the
// grammar-agnostic runtime needs.
//
// Key detail: layout contributes ZERO engine nodes and ZERO edges.
// Its data lives entirely in the parallel tree (screens).
// The engine graph is for the companion grammar. The layout tree is for
// the renderer. They compose through shared piece IDs.

import { LayoutGrammar } from './grammar.js';
import { parseLayoutBlueprint } from './parser.js';
import { validateLayoutBlueprint } from './validators.js';
import { Renderer } from './renderer.js';
import { LayoutEngine } from './layout-engine.js';
import type { LayoutEntry, LayoutEntryConfig, Screen } from './types.js';
import type { ParsedBlueprintData } from '@vict/engine';

// ── Factory ─────────────────────────────────────────────────

/**
 * Builds everything the runtime needs to boot a layout grammar.
 * Call this, then pass the result to bootMulti() along with
 * the companion grammar's entry.
 */
export function createLayoutEntry(config: LayoutEntryConfig): LayoutEntry {
  // 1. Parse layout blueprint
  const parsed = parseLayoutBlueprint(config.layoutYaml);

  // 2. Validate screens
  const piecePool = new Map<string, any>();
  if (config.companionPieces) {
    for (const piece of config.companionPieces) {
      piecePool.set(piece.id, piece);
    }
  }
  const validation = validateLayoutBlueprint(parsed.screens, piecePool);
  if (!validation.valid) {
    const messages = validation.errors.map(e => `  - ${e.message}`).join('\n');
    throw new Error(`Layout blueprint validation failed:\n${messages}`);
  }

  // 3. Create grammar instance
  const grammar = new LayoutGrammar();

  // 4. Set the screens on the grammar
  grammar.screens = parsed.screens;

  // 5. Set piece pool for cross-reference
  if (config.companionPieces) {
    grammar.setPiecePool(config.companionPieces);
  }

  return {
    grammar,
    parsedBlueprint: {
      engine: {
        grammar: 'layout',
        nodes: [],    // Layout contributes zero engine nodes
        edges: [],    // Layout contributes zero engine edges
      },
      pieces: [],     // Layout doesn't contribute pieces to the pool
      flows: [],
      effects: [],
    },
    checkParser: (yaml: string): ParsedBlueprintData => {
      const p = parseLayoutBlueprint(yaml);
      return {
        engine: { grammar: 'layout', nodes: [], edges: [] },
        pieces: [],
        flows: [],
        effects: [],
      };
    },
    screens: parsed.screens,
  };
}

// ── Helper: Create Renderer from Entry ───────────────────────

/**
 * Create a Renderer from a layout entry and companion grammar pieces.
 * Useful for setting up rendering after boot.
 */
export function createRenderer(screens: Screen[], companionPieces?: any[]): Renderer {
  const pieceMap = new Map<string, any>();
  if (companionPieces) {
    for (const piece of companionPieces) {
      pieceMap.set(piece.id, piece);
    }
  }
  const renderer = new Renderer(pieceMap);
  return renderer;
}

// ── Helper: Create Layout Engine ─────────────────────────────

/**
 * Create a fresh LayoutEngine for managing interactive state.
 */
export function createLayoutEngine(): LayoutEngine {
  return new LayoutEngine();
}