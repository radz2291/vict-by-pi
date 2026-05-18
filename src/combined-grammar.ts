// ============================================================
// COMBINED GRAMMAR — Dispatcher for merged multi-grammar graphs
// ============================================================
//
// Routes processNode/validateEdge/validateGraph to the owning
// grammar based on node type. Does not have its own logic.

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

  // type name → grammar ID
  private typeOwnership = new Map<string, string>();
  // grammar ID → GrammarDefinition
  private grammars = new Map<string, GrammarDefinition>();
  // all type names across all grammars
  private allTypes: string[] = [];
  // merged connection rules
  private mergedValidConnections: [string, string][] = [];
  // cross-connection rules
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

    // Collect all types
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

  /** Get the grammar that owns a given type */
  getOwningGrammar(type: string): GrammarDefinition | undefined {
    const grammarId = this.typeOwnership.get(type);
    if (!grammarId) return undefined;
    return this.grammars.get(grammarId);
  }

  /** Get the grammar ID that owns a given type */
  getOwningGrammarId(type: string): string | undefined {
    return this.typeOwnership.get(type);
  }

  // ── GrammarDefinition Implementation ──────────────────────

  validateEdge(edge: EngineEdge, nodes: EngineNode[]): ValidationResult {
    const fromNode = nodes.find(n => n.id === edge.from);
    const toNode = nodes.find(n => n.id === edge.to);

    if (!fromNode || !toNode) {
      return { valid: true, errors: [] }; // node existence checked by engine
    }

    const fromGrammarId = this.typeOwnership.get(fromNode.type);
    const toGrammarId = this.typeOwnership.get(toNode.type);

    // Unknown type — let it through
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

      // Only edges where at least one endpoint belongs to this grammar
      const grammarEdges = edges.filter(
        e => grammarNodeIds.has(e.from) || grammarNodeIds.has(e.to)
      );

      const result = grammar.validateGraph(grammarNodes, grammarEdges);
      errors.push(...result.errors);
    }

    // Separate warnings ("not used") from real errors, same as grammar validator
    const realErrors = errors.filter(e => !e.message.includes('not used'));
    const warnings = errors.filter(e => e.message.includes('not used'));

    return { valid: realErrors.length === 0, errors: [...realErrors, ...warnings] };
  }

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
