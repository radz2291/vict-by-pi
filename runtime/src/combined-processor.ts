// ============================================================
// COMBINED PROCESSOR — Routes processNode to owning language
// ============================================================
//
// Maps node type → grammar ID → grammar.processNode().
// No logic of its own. Pure dispatcher.

import type {
  GrammarDefinition,
  EngineNode,
  ProcessResult,
  ErrorResult,
  Processor,
} from '@vict/engine';

export class CombinedProcessor implements Processor {
  private typeOwnership = new Map<string, string>();
  private grammars = new Map<string, GrammarDefinition>();

  constructor(
    grammars: Map<string, GrammarDefinition>,
    typeOwnership: Map<string, string>
  ) {
    this.grammars = grammars;
    this.typeOwnership = typeOwnership;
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
