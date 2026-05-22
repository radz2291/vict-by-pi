// ============================================================
// COMBINED GRAMMAR — Legacy dispatcher for merged multi-grammar graphs
// ============================================================
//
// DEPRECATED: Use CombinedValidator, CombinedProcessor, CombinedEditor instead.
// This class remains for backward compatibility with existing tests and consumers.
// It delegates to the same logic.

import type {
  GrammarDefinition,
  EngineNode,
  EngineEdge,
  ProcessResult,
  ErrorResult,
  ValidationResult,
  ValidationError,
} from '@vict/engine';
import type { CrossConnection } from './app-parser.js';

export class CombinedGrammar implements GrammarDefinition {
  readonly id: string = 'combined';

  private typeOwnership = new Map<string, string>();
  private grammars = new Map<string, GrammarDefinition>();
  private allTypes: string[] = [];
  private mergedValidConnections: [string, string][] = [];
  private crossConnections: CrossConnection[];

  constructor(
    grammars: Map<string, GrammarDefinition>,
    typeOwnership: Map<string, string>,
    validConnections: [string, string][],
    crossConnections: CrossConnection[]
  ) {
    this.grammars = grammars;
    this.typeOwnership = typeOwnership;
    this.mergedValidConnections = validConnections;
    this.crossConnections = crossConnections;

    for (const [, grammar] of grammars) {
      this.allTypes.push(...grammar.types);
    }
  }

  get types(): string[] {
    return this.allTypes;
  }

  get validConnections(): [string, string][] {
    return this.mergedValidConnections;
  }

  getOwningGrammar(type: string): GrammarDefinition | undefined {
    const grammarId = this.typeOwnership.get(type);
    if (!grammarId) return undefined;
    return this.grammars.get(grammarId);
  }

  getOwningGrammarId(type: string): string | undefined {
    return this.typeOwnership.get(type);
  }

  // ── Validation (delegates to owning grammar) ──────────────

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

    if (fromGrammarId === toGrammarId) {
      return this.grammars.get(fromGrammarId)!.validateEdge(edge, nodes);
    }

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

  // ── Processing (routes to owning grammar) ─────────────────

  async processNode(node: EngineNode, payload: any): Promise<ProcessResult> {
    const grammarId = this.typeOwnership.get(node.type);
    if (!grammarId) {
      return { result: payload, targets: [] };
    }

    const grammar = this.grammars.get(grammarId);
    if (!grammar) {
      return { result: payload, targets: [] };
    }

    return grammar.processNode(node, payload);
  }

  async processError(node: EngineNode, error: any): Promise<ErrorResult> {
    const grammarId = this.typeOwnership.get(node.type);
    if (!grammarId) {
      return { action: 'stop' };
    }

    const grammar = this.grammars.get(grammarId);
    if (!grammar) {
      return { action: 'stop' };
    }

    return grammar.processError(node, error);
  }
}
