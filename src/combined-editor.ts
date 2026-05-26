// ============================================================
// COMBINED EDITOR — Routes edit validation to owning grammar
// ============================================================
//
// Validates edge additions against merged connection rules and
// cross-connection declarations. Node additions are accepted
// (engine checks duplicates, empty IDs).

import type {
  EngineNode,
  EngineEdge,
  ValidationResult,
  Editor,
  ProposedNode,
  ProposedEdge,
} from '@vict/engine';
import type { CrossConnection } from '@vict/grammar';
import type { GrammarDefinition } from '@vict/engine';

export class CombinedEditor implements Editor {
  private typeOwnership = new Map<string, string>();
  private grammars = new Map<string, GrammarDefinition>();
  private mergedValidConnections: [string, string][] = [];
  private crossConnections: CrossConnection[] = [];

  constructor(
    grammars?: Map<string, GrammarDefinition>,
    typeOwnership?: Map<string, string>,
    validConnections?: [string, string][],
    crossConnections?: CrossConnection[],
  ) {
    if (grammars) this.grammars = grammars;
    if (typeOwnership) this.typeOwnership = typeOwnership;
    if (validConnections) this.mergedValidConnections = validConnections;
    if (crossConnections) this.crossConnections = crossConnections;
  }

  validateNodeAddition(node: ProposedNode): ValidationResult {
    // Default: accept everything (engine checks duplicates, empty IDs)
    return { valid: true, errors: [] };
  }

  validateEdgeAddition(edge: ProposedEdge, nodes: EngineNode[]): ValidationResult {
    const fromNode = nodes.find(n => n.id === edge.from);
    const toNode = nodes.find(n => n.id === edge.to);

    if (!fromNode || !toNode) {
      return { valid: true, errors: [] };
    }

    // Check if this is a same-language or cross-language connection
    const fromGrammarId = this.typeOwnership.get(fromNode.type);
    const toGrammarId = this.typeOwnership.get(toNode.type);

    if (fromGrammarId && toGrammarId) {
      if (fromGrammarId === toGrammarId) {
        // Same-language: delegate to owning grammar's edge validation
        const grammar = this.grammars.get(fromGrammarId);
        if (grammar) {
          // Build a synthetic engine edge for validation
          const engineEdge = {
            id: edge.id ?? `__live_${edge.from}->${edge.to}__`,
            from: edge.from,
            to: edge.to,
            properties: edge.properties,
            scope: edge.scope,
          };
          return grammar.validateEdge(engineEdge, nodes);
        }
      } else {
        // Cross-language: check cross-connections
        const fromType = `${fromGrammarId}.${fromNode.type}`;
        const toType = `${toGrammarId}.${toNode.type}`;
        const allowed = this.crossConnections.some(
          cc => cc.from === fromType && cc.to === toType
        );
        if (!allowed) {
          return {
            valid: false,
            errors: [{
              message: `Cross-language connection not allowed: ${fromNode.type} (${fromGrammarId}) → ${toNode.type} (${toGrammarId})`,
            }],
          };
        }
      }
    }

    // Also check merged valid connections as a fallback
    const connectionAllowed = this.mergedValidConnections.some(
      ([from, to]) => from === fromNode.type && to === toNode.type
    );
    if (!connectionAllowed && this.mergedValidConnections.length > 0) {
      return {
        valid: false,
        errors: [{
          message: `Connection not allowed: ${fromNode.type} → ${toNode.type}`,
        }],
      };
    }

    return { valid: true, errors: [] };
  }

  validateNodeRemoval(id: string, affectedEdges: EngineEdge[]): ValidationResult {
    // Default: accept (engine checks for connected wires)
    return { valid: true, errors: [] };
  }
}
