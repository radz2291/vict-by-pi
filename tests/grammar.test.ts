// ============================================================
// GRAMMAR TESTS — LayoutGrammar GrammarDefinition contract
// ============================================================

import { describe, it, expect } from 'vitest';
import { LayoutGrammar } from '../src/grammar.js';

describe('LayoutGrammar', () => {

  it('has grammar ID "layout"', () => {
    const grammar = new LayoutGrammar();
    expect(grammar.id).toBe('layout');
  });

  it('has types: container, area, overlay', () => {
    const grammar = new LayoutGrammar();
    expect(grammar.types).toEqual(['container', 'area', 'overlay']);
  });

  it('has empty validConnections', () => {
    const grammar = new LayoutGrammar();
    expect(grammar.validConnections).toEqual([]);
  });

  it('processNode returns passthrough result with empty targets', async () => {
    const grammar = new LayoutGrammar();
    const payload = { message: 'hello' };

    const result = await grammar.processNode(
      { id: 'test-node', type: 'container', properties: {}, children: [], parent: null },
      payload,
    );

    expect(result.result).toEqual(payload);
    expect(result.targets).toEqual([]);
  });

  it('processNode passes through regardless of node type', async () => {
    const grammar = new LayoutGrammar();
    const payload = { data: 42 };

    for (const type of ['container', 'area', 'overlay']) {
      const result = await grammar.processNode(
        { id: `node-${type}`, type, properties: {}, children: [], parent: null },
        payload,
      );
      expect(result.result).toEqual(payload);
      expect(result.targets).toEqual([]);
    }
  });

  it('validateEdge always returns valid', () => {
    const grammar = new LayoutGrammar();

    const result = grammar.validateEdge(
      { id: 'e1', from: 'a', to: 'b', properties: {}, scope: null },
      [],
    );

    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it('validateGraph always returns valid', () => {
    const grammar = new LayoutGrammar();

    const result = grammar.validateGraph([], []);

    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it('processError returns stop action', async () => {
    const grammar = new LayoutGrammar();

    const result = await grammar.processError(
      { id: 'node-1', type: 'container', properties: {}, children: [], parent: null },
      new Error('test error'),
    );

    expect(result.action).toBe('stop');
  });

  it('sets piece pool for cross-reference validation', () => {
    const grammar = new LayoutGrammar();

    grammar.setPiecePool([
      { id: 'piece-1', type: 'output' },
      { id: 'piece-2', type: 'input' },
    ]);

    expect(grammar.screens).toEqual([]);
  });

  it('populates screens array', () => {
    const grammar = new LayoutGrammar();
    grammar.screens = [
      { id: 'main', does: 'Main', root: { direction: 'row' as const, children: [] }, overlays: [] },
    ];

    expect(grammar.screens).toHaveLength(1);
    expect(grammar.screens[0].id).toBe('main');
  });
});