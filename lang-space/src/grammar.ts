// ============================================================
// LAYOUT GRAMMAR — GrammarDefinition implementation
// ============================================================
//
// Layout types don't use the delivery loop. They form a parallel
// tree, not a data flow. processNode is passthrough — no targets.
// The real work is in the parser, renderer, and layout engine.

import type {
  GrammarDefinition,
  EngineNode,
  EngineEdge,
  ProcessResult,
  ErrorResult,
  ValidationResult,
  BootableGrammar,
  GrammarBootData,
} from '@vict/engine';
import type { LanguageFactoryConfig, LanguageFactoryResult } from '@vict/grammar';
import type { Screen, LayoutValidationError } from './types.js';
import { validateEdge, validateGraph } from './validators.js';

// ── Layout Grammar ───────────────────────────────────────────

export class LayoutGrammar implements BootableGrammar {
  readonly id = 'layout';
  readonly types = ['container', 'area', 'overlay'];
  readonly validConnections: [string, string][] = [];

  // Screens — populated during boot
  screens: Screen[] = [];

  // Piece pool for cross-reference validation (from companion grammar)
  private piecePool: Map<string, any> = new Map();

  /**
   * Set the piece pool for cross-reference validation.
   * Called during boot with companion grammar pieces.
   */
  setPiecePool(pieces: any[]): void {
    this.piecePool = new Map();
    for (const piece of pieces) {
      this.piecePool.set(piece.id, piece);
    }
  }

  // ── BootableGrammar Lifecycle ──────────────────────────────

  preBoot(data?: GrammarBootData): void {
    // Layout has no engine nodes, so preBoot is a no-op.
    // Screens are set separately via setScreens().
  }

  boot(data?: GrammarBootData, getOutgoing?: (nodeId: string) => EngineEdge[]): void {
    // Layout has no engine nodes, so boot is a no-op.
    // Screens and rendering are managed externally.
  }

  // ── GrammarDefinition Implementation ──────────────────────

  validateEdge(edge: EngineEdge, nodes: EngineNode[]): ValidationResult {
    return validateEdge(edge, nodes);
  }

  validateGraph(nodes: EngineNode[], edges: EngineEdge[]): ValidationResult {
    return validateGraph(nodes, edges);
  }

  async processNode(node: EngineNode, payload: any): Promise<ProcessResult> {
    // Passthrough — layout types don't transform data.
    // They form a structural tree, not a data flow.
    return { result: payload, targets: [] };
  }

  async processError(node: EngineNode, error: any): Promise<ErrorResult> {
    return { action: 'stop' };
  }
}

// ── Language Factory ──────────────────────────────────────────
// Standard factory for the runtime CLI to construct this grammar.
// Convention: @vict/lang-space exports createLanguage().

export async function createLanguage(config: LanguageFactoryConfig): Promise<LanguageFactoryResult> {
  const { parsedBlueprint } = config;

  const grammar = new LayoutGrammar();

  return { grammar, parsedBlueprint };
}