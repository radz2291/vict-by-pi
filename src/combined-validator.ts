// ============================================================
// COMBINED VALIDATOR — Wraps grammar validation as engine Validator plug
// ============================================================
//
// Routes validateEdge/validateGraph to the owning grammar.
// Same-language → owning grammar validates.
// Cross-language → checks cross-connections.

import type {
  GrammarDefinition,
  EngineNode,
  EngineEdge,
  ValidationResult,
  ValidationError,
  Validator,
} from '@vict/engine';
import type { CrossConnection } from './app-parser.js';

export class CombinedValidator implements Validator {
  private typeOwnership = new Map<string, string>();
  private grammars = new Map<string, GrammarDefinition>();
  private crossConnections: CrossConnection[];

  constructor(
    grammars: Map<string, GrammarDefinition>,
    typeOwnership: Map<string, string>,
    crossConnections: CrossConnection[]
  ) {
    this.grammars = grammars;
    this.typeOwnership = typeOwnership;
    this.crossConnections = crossConnections;
  }

  validateEdge(edge: EngineEdge, nodes: EngineNode[]): ValidationResult {
    const fromNode = nodes.find(n => n.id === edge.from);
    const toNode = nodes.find(n => n.id === edge.to);

    if (!fromNode || !toNode) {
      return { valid: true, errors: [] };
    }

    const fromGrammarId = this.typeOwnership.get(fromNode.type);
    const toGrammarId = this.typeOwnership.get(toNode.type);

    if (!fromGrammarId || !toGrammarId) {
      return { valid: true, errors: [] };
    }

    // Same grammar → owning grammar validates
    if (fromGrammarId === toGrammarId) {
      return this.grammars.get(fromGrammarId)!.validateEdge(edge, nodes);
    }

    // Cross-grammar → check cross-connections
    const fromType = `${fromGrammarId}.${fromNode.type}`;
    const toType = `${toGrammarId}.${toNode.type}`;
    const allowed = this.crossConnections.some(
      cc => cc.from === fromType && cc.to === toType
    );

    if (!allowed) {
      return {
        valid: false,
        errors: [{
          message: `Cross-grammar connection not allowed: ${fromType} → ${toType}`,
          edgeId: edge.id,
        }],
      };
    }

    return { valid: true, errors: [] };
  }

  validateGraph(nodes: EngineNode[], edges: EngineEdge[]): ValidationResult {
    const errors: ValidationError[] = [];

    for (const [grammarId, grammar] of this.grammars) {
      const grammarNodes = nodes.filter(n => this.typeOwnership.get(n.type) === grammarId);
      const grammarNodeIds = new Set(grammarNodes.map(n => n.id));

      const grammarEdges = edges.filter(
        e => grammarNodeIds.has(e.from) || grammarNodeIds.has(e.to)
      );

      const result = grammar.validateGraph(grammarNodes, grammarEdges);
      errors.push(...result.errors);
    }

    const realErrors = errors.filter(e => !e.message.includes('not used'));
    const warnings = errors.filter(e => e.message.includes('not used'));

    return { valid: realErrors.length === 0, errors: [...realErrors, ...warnings] };
  }
}
