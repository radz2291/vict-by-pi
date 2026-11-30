// ============================================================
// COMBINED DISPATCHERS TEST — Validator, Processor, Editor
// ============================================================

import { describe, it, expect } from 'vitest';
import { CombinedValidator } from '../src/combined-validator.js';
import { CombinedProcessor } from '../src/combined-processor.js';
import { CombinedEditor } from '../src/combined-editor.js';
import type { GrammarDefinition, EngineNode } from '@vict/engine';

// ── Mock Grammar ────────────────────────────────────────────

function makeMockGrammar(id: string, types: string[], validConns: [string, string][]): GrammarDefinition {
  return {
    id,
    types,
    validConnections: validConns,
    validateEdge(edge, nodes) {
      const fromNode = nodes.find(n => n.id === edge.from);
      const toNode = nodes.find(n => n.id === edge.to);
      if (!fromNode || !toNode) return { valid: true, errors: [] };
      const valid = validConns.some(([f, t]) => f === fromNode.type && t === toNode.type);
      return valid
        ? { valid: true, errors: [] }
        : { valid: false, errors: [{ message: `Invalid: ${fromNode.type} → ${toNode.type}`, edgeId: edge.id }] };
    },
    validateGraph(nodes) {
      const errors: { message: string; nodeId?: string }[] = [];
      for (const n of nodes) {
        if (!n.id) errors.push({ message: 'Missing ID', nodeId: n.id });
      }
      return { valid: errors.length === 0, errors };
    },
    async processNode(node, payload) {
      return { result: { grammarId: id, processed: node.id, payload }, targets: [] };
    },
    async processError() {
      return { action: 'stop' as const };
    },
  };
}

function makeNode(id: string, type: string): EngineNode {
  return { id, type, properties: {}, children: [], parent: null };
}

// ── CombinedValidator ───────────────────────────────────────

describe('CombinedValidator', () => {
  function makeValidator() {
    const grammarA = makeMockGrammar('app-flow', ['source', 'function'], [['source', 'function']]);
    const grammarB = makeMockGrammar('cli', ['menu', 'action'], [['menu', 'action']]);

    const grammars = new Map<string, GrammarDefinition>([
      ['app-flow', grammarA],
      ['cli', grammarB],
    ]);

    const typeOwnership = new Map<string, string>([
      ['source', 'app-flow'],
      ['function', 'app-flow'],
      ['menu', 'cli'],
      ['action', 'cli'],
    ]);

    const crossConnections = [
      { from: 'cli.action', to: 'app-flow.source' },
    ];

    return new CombinedValidator(grammars, typeOwnership, crossConnections);
  }

  it('validates same-grammar edge via owning grammar', () => {
    const validator = makeValidator();
    const edge = { id: 'e1', from: 'tap', to: 'run', properties: {}, scope: null };
    const nodes = [makeNode('tap', 'source'), makeNode('run', 'function')];

    const result = validator.validateEdge(edge, nodes);
    expect(result.valid).toBe(true);
  });

  it('rejects invalid same-grammar edge', () => {
    const validator = makeValidator();
    const edge = { id: 'e1', from: 'run', to: 'tap', properties: {}, scope: null };
    const nodes = [makeNode('run', 'function'), makeNode('tap', 'source')];

    const result = validator.validateEdge(edge, nodes);
    expect(result.valid).toBe(false);
  });

  it('allows cross-grammar edge in cross-connections', () => {
    const validator = makeValidator();
    const edge = { id: 'e1', from: 'send', to: 'msg-input', properties: {}, scope: 'cli' };
    const nodes = [makeNode('send', 'action'), makeNode('msg-input', 'source')];

    const result = validator.validateEdge(edge, nodes);
    expect(result.valid).toBe(true);
  });

  it('rejects cross-grammar edge not in cross-connections', () => {
    const validator = makeValidator();
    const edge = { id: 'e1', from: 'send', to: 'process', properties: {}, scope: 'cli' };
    const nodes = [makeNode('send', 'action'), makeNode('process', 'function')];

    const result = validator.validateEdge(edge, nodes);
    expect(result.valid).toBe(false);
    expect(result.errors[0].message).toContain('Cross-grammar');
  });

  it('validates graph per-grammar', () => {
    const validator = makeValidator();
    const nodes = [makeNode('tap', 'source'), makeNode('run', 'function')];
    const edges = [{ id: 'e1', from: 'tap', to: 'run', properties: {}, scope: null }];

    const result = validator.validateGraph(nodes, edges);
    expect(result.valid).toBe(true);
  });
});

// ── CombinedProcessor ───────────────────────────────────────

describe('CombinedProcessor', () => {
  it('routes processNode to owning grammar', async () => {
    const grammarA = makeMockGrammar('app-flow', ['source'], []);
    const grammarB = makeMockGrammar('cli', ['menu'], []);

    const grammars = new Map([
      ['app-flow', grammarA],
      ['cli', grammarB],
    ]);
    const typeOwnership = new Map([
      ['source', 'app-flow'],
      ['menu', 'cli'],
    ]);

    const processor = new CombinedProcessor(grammars, typeOwnership);

    const sourceResult = await processor.processNode(makeNode('tap', 'source'), { data: 1 });
    expect(sourceResult.result.grammarId).toBe('app-flow');

    const menuResult = await processor.processNode(makeNode('main', 'menu'), { data: 2 });
    expect(menuResult.result.grammarId).toBe('cli');
  });

  it('returns passthrough for unknown type', async () => {
    const processor = new CombinedProcessor(new Map(), new Map());
    const result = await processor.processNode(makeNode('x', 'unknown'), { data: 1 });
    expect(result.result).toEqual({ data: 1 });
    expect(result.targets).toHaveLength(0);
  });

  it('routes processError to owning grammar', async () => {
    const grammarA = makeMockGrammar('app-flow', ['source'], []);
    const grammars = new Map([['app-flow', grammarA]]);
    const typeOwnership = new Map([['source', 'app-flow']]);

    const processor = new CombinedProcessor(grammars, typeOwnership);
    const result = await processor.processError(makeNode('tap', 'source'), new Error('fail'));
    expect(result.action).toBe('stop');
  });
});

// ── CombinedEditor ──────────────────────────────────────────

describe('CombinedEditor', () => {
  it('accepts all node additions by default', () => {
    const editor = new CombinedEditor();
    const result = editor.validateNodeAddition({ id: 'new', type: 'anything', properties: {} });
    expect(result.valid).toBe(true);
  });

  it('accepts all edge additions by default', () => {
    const editor = new CombinedEditor();
    const result = editor.validateEdgeAddition(
      { id: 'e1', from: 'a', to: 'b', properties: {}, scope: null },
      []
    );
    expect(result.valid).toBe(true);
  });

  it('accepts all node removals by default', () => {
    const editor = new CombinedEditor();
    const result = editor.validateNodeRemoval('any-id', []);
    expect(result.valid).toBe(true);
  });
});
