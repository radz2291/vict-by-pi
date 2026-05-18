// ============================================================
// GRAMMAR SLOT — Where Layer 2 registers
// ============================================================
//
// The engine provides this desk. The grammar fills in the paperwork.
// Once checked in, the engine treats the grammar as the authority.
// The engine has zero opinions — it enforces the grammar's opinions.

import type { GrammarDefinition, ValidationResult, EngineNode, EngineEdge, ProcessResult, ErrorResult } from './types.js';

export class GrammarSlot {
  private grammar: GrammarDefinition | null = null;

  /** Register a grammar. Replaces any previous grammar. Only one active at a time. */
  register(grammar: GrammarDefinition): void {
    this.grammar = grammar;
  }

  /** Remove the active grammar */
  unregister(): void {
    this.grammar = null;
  }

  /** Get the currently active grammar */
  getGrammar(): GrammarDefinition | undefined {
    return this.grammar ?? undefined;
  }

  /** Check if a grammar is registered */
  isActive(): boolean {
    return this.grammar !== null;
  }

  /** Validate an edge using the grammar's rules */
  validateEdge(edge: EngineEdge, nodes: EngineNode[]): ValidationResult {
    if (!this.grammar) {
      return { valid: true, errors: [] };
    }
    return this.grammar.validateEdge(edge, nodes);
  }

  /** Validate the full graph using the grammar's rules */
  validateGraph(nodes: EngineNode[], edges: EngineEdge[]): ValidationResult {
    if (!this.grammar) {
      return { valid: true, errors: [] };
    }
    return this.grammar.validateGraph(nodes, edges);
  }

  /** Process a node using the grammar's processor */
  async processNode(node: EngineNode, payload: any): Promise<ProcessResult> {
    if (!this.grammar) {
      throw new Error(`No grammar registered — cannot process node: ${node.id}`);
    }
    return this.grammar.processNode(node, payload);
  }

  /** Handle an error using the grammar's error handler */
  async processError(node: EngineNode, error: any): Promise<ErrorResult> {
    if (!this.grammar) {
      return { action: 'stop' };
    }
    return this.grammar.processError(node, error);
  }
}
