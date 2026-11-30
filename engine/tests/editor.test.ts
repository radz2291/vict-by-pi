// ============================================================
// EDITOR TEST — Live editing via GraphEngine facade
// ============================================================
//
// Tests the live editing API:
// - addNode / removeNode / addEdge / removeEdge
// - Batch editing (atomic all-or-nothing)
// - Cycle detection
// - Piece isolation testing
// - State preservation guarantees

import { describe, it, expect } from 'vitest';
import { GraphEngine } from '../src/engine.js';
import type { GrammarDefinition, ProcessResult } from '../src/types.js';

// ── Test Grammar ────────────────────────────────────────────

const testGrammar: GrammarDefinition = {
  id: 'test',
  types: ['source', 'function', 'sink', 'store'],
  validConnections: [
    ['source', 'function'],
    ['function', 'sink'],
    ['function', 'function'],
    ['source', 'sink'],
    ['store', 'function'],
  ],
  validateEdge: () => ({ valid: true, errors: [] }),
  validateGraph: () => ({ valid: true, errors: [] }),
  async processNode(node, payload): Promise<ProcessResult> {
    return {
      result: { ...payload, processedBy: node.id },
      targets: [],
    };
  },
  async processError() { return { action: 'stop' }; },
};

function makeEngine(): GraphEngine {
  const engine = new GraphEngine();
  engine.registerGrammar(testGrammar);
  return engine;
}

// ── addNode ─────────────────────────────────────────────────

describe('addNode', () => {
  it('valid node → applied', () => {
    const engine = makeEngine();

    const result = engine.addNode({
      id: 'order-handler',
      type: 'function',
      properties: { handler: 'processOrder' },
    });

    expect(result.applied).toBe(true);
    expect(result.errors).toHaveLength(0);
    expect(engine.getNode('order-handler')).toBeTruthy();
    expect(engine.getNode('order-handler')!.type).toBe('function');
  });

  it('duplicate ID → rejected', () => {
    const engine = makeEngine();
    engine.addNode({ id: 'worker', type: 'function', properties: {} });

    const result = engine.addNode({ id: 'worker', type: 'sink', properties: {} });

    expect(result.applied).toBe(false);
    expect(result.errors[0].message).toContain('already exists');
    expect(engine.nodeCount).toBe(1); // only the first one
  });

  it('missing type → rejected', () => {
    const engine = makeEngine();

    const result = engine.addNode({ id: 'bad', type: '', properties: {} });

    expect(result.applied).toBe(false);
    expect(result.errors[0].message).toContain('missing type');
  });
});

// ── removeNode ──────────────────────────────────────────────

describe('removeNode', () => {
  it('isolated node → applied', () => {
    const engine = makeEngine();
    engine.addNode({ id: 'lonely', type: 'function', properties: {} });

    const result = engine.removeNode('lonely');

    expect(result.applied).toBe(true);
    expect(engine.getNode('lonely')).toBeUndefined();
  });

  it('has connected wires → rejected', () => {
    const engine = makeEngine();
    engine.addNode({ id: 'src', type: 'source', properties: {} });
    engine.addNode({ id: 'fn', type: 'function', properties: {} });
    engine.addEdge({ id: 'e1', from: 'src', to: 'fn' });

    const result = engine.removeNode('src');

    expect(result.applied).toBe(false);
    expect(result.errors[0].message).toContain('connected wire');
    expect(engine.getNode('src')).toBeTruthy(); // still exists
  });
});

// ── addEdge ─────────────────────────────────────────────────

describe('addEdge', () => {
  it('valid types, both nodes exist → applied', () => {
    const engine = makeEngine();
    engine.addNode({ id: 'src', type: 'source', properties: {} });
    engine.addNode({ id: 'fn', type: 'function', properties: {} });

    const result = engine.addEdge({
      id: 'e1',
      from: 'src',
      to: 'fn',
      properties: { carries: 'order-data' },
    });

    expect(result.applied).toBe(true);
    expect(engine.getEdge('e1')).toBeTruthy();
    expect(engine.getEdge('e1')!.from).toBe('src');
    expect(engine.getEdge('e1')!.properties.carries).toBe('order-data');
  });

  it('from node doesn\'t exist → rejected', () => {
    const engine = makeEngine();
    engine.addNode({ id: 'fn', type: 'function', properties: {} });

    const result = engine.addEdge({ from: 'ghost', to: 'fn' });

    expect(result.applied).toBe(false);
    expect(result.errors[0].message).toContain('source node not found');
  });

  it('creates cycle → rejected', () => {
    const engine = makeEngine();
    engine.addNode({ id: 'a', type: 'function', properties: {} });
    engine.addNode({ id: 'b', type: 'function', properties: {} });
    engine.addNode({ id: 'c', type: 'function', properties: {} });

    // a → b → c
    engine.addEdge({ id: 'e1', from: 'a', to: 'b' });
    engine.addEdge({ id: 'e2', from: 'b', to: 'c' });

    // c → a would create cycle
    const result = engine.addEdge({ from: 'c', to: 'a' });

    expect(result.applied).toBe(false);
    expect(result.errors[0].message).toContain('cycle');
  });

  it('self-loop → rejected', () => {
    const engine = makeEngine();
    engine.addNode({ id: 'a', type: 'function', properties: {} });

    const result = engine.addEdge({ from: 'a', to: 'a' });

    expect(result.applied).toBe(false);
    expect(result.errors[0].message).toContain('Self-loop');
  });
});

// ── removeEdge ──────────────────────────────────────────────

describe('removeEdge', () => {
  it('existing edge → removed', () => {
    const engine = makeEngine();
    engine.addNode({ id: 'src', type: 'source', properties: {} });
    engine.addNode({ id: 'fn', type: 'function', properties: {} });
    engine.addEdge({ id: 'e1', from: 'src', to: 'fn' });

    const result = engine.removeEdge('e1');

    expect(result.applied).toBe(true);
    expect(engine.getEdge('e1')).toBeUndefined();
  });

  it('removing edge that orphans a piece → warning but allowed', () => {
    const engine = makeEngine();
    engine.addNode({ id: 'src', type: 'source', properties: {} });
    engine.addNode({ id: 'fn', type: 'function', properties: {} });
    engine.addNode({ id: 'out', type: 'sink', properties: {} });
    engine.addEdge({ id: 'e1', from: 'src', to: 'fn' });
    engine.addEdge({ id: 'e2', from: 'fn', to: 'out' });

    // Remove e1 — fn becomes orphaned (no incoming)
    const result = engine.removeEdge('e1');

    expect(result.applied).toBe(true);
    // Should have a warning about orphaning
    const hasOrphanWarning = result.errors.some(e => e.message.includes('orphan'));
    expect(hasOrphanWarning).toBe(true);
  });
});

// ── Batch Editing ───────────────────────────────────────────

describe('edit (batch)', () => {
  it('all valid → all applied atomically', () => {
    const engine = makeEngine();
    engine.addNode({ id: 'existing', type: 'function', properties: {} });

    const result = engine.edit({
      add: [
        { id: 'new-node', type: 'sink', properties: {} },
      ],
      remove: [
        { type: 'node', id: 'existing' },
      ],
    });

    expect(result.applied).toBe(true);
    expect(result.changes.added).toContain('new-node');
    expect(result.changes.removed).toContain('existing');
    expect(engine.getNode('new-node')).toBeTruthy();
    expect(engine.getNode('existing')).toBeUndefined();
  });

  it('one invalid → NONE applied (atomic)', () => {
    const engine = makeEngine();
    engine.addNode({ id: 'keep-me', type: 'function', properties: {} });

    const result = engine.edit({
      add: [
        { id: 'good-node', type: 'sink', properties: {} },
        { id: '', type: 'function', properties: {} }, // bad: empty ID
      ],
      remove: [],
    });

    expect(result.applied).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
    // Nothing changed
    expect(engine.getNode('good-node')).toBeUndefined();
    expect(engine.getNode('keep-me')).toBeTruthy();
  });

  it('add node + add edge to it → both succeed (batch sees new node)', () => {
    const engine = makeEngine();
    engine.addNode({ id: 'src', type: 'source', properties: {} });

    const result = engine.edit({
      add: [
        { id: 'new-fn', type: 'function', properties: {} },
        { from: 'src', to: 'new-fn', properties: {} },
      ],
      remove: [],
    });

    expect(result.applied).toBe(true);
    expect(result.changes.added).toContain('new-fn');
    expect(engine.getNode('new-fn')).toBeTruthy();
    // Edge was created
    const outgoing = engine.getOutgoing('src');
    expect(outgoing.some(e => e.to === 'new-fn')).toBe(true);
  });

  it('remove edge + remove node → both succeed (edge removed first)', () => {
    const engine = makeEngine();
    engine.addNode({ id: 'src', type: 'source', properties: {} });
    engine.addNode({ id: 'fn', type: 'function', properties: {} });
    engine.addEdge({ id: 'e1', from: 'src', to: 'fn' });

    const result = engine.edit({
      add: [],
      remove: [
        { type: 'edge', id: 'e1' },
        { type: 'node', id: 'fn' },
      ],
    });

    expect(result.applied).toBe(true);
    expect(result.changes.removed).toContain('e1');
    expect(result.changes.removed).toContain('fn');
    expect(engine.getEdge('e1')).toBeUndefined();
    expect(engine.getNode('fn')).toBeUndefined();
  });

  it('state preservation reported correctly', () => {
    const engine = makeEngine();

    const result = engine.edit({
      add: [{ id: 'n1', type: 'function', properties: {} }],
      remove: [],
    });

    expect(result.state.storesPreserved).toBe(true);
    expect(result.state.gatesPreserved).toBe(true);
    expect(result.state.joinsPreserved).toBe(true);
  });
});

// ── Piece Isolation Testing ─────────────────────────────────

describe('test() — piece isolation testing', () => {
  it('runs processor, returns output, no state changed', async () => {
    const engine = makeEngine();
    engine.addNode({ id: 'worker', type: 'function', properties: {} });

    // Load something so we can verify it's untouched
    engine.addNode({ id: 'other', type: 'sink', properties: {} });

    const result = await engine.test('worker', { data: 42 });

    expect(result.pieceId).toBe('worker');
    expect(result.output).toEqual({ data: 42, processedBy: 'worker' });
    expect(result.sideEffects).toBe('internal-only');
    expect(result.duration).toBeGreaterThanOrEqual(0);
    expect(result.error).toBeUndefined();

    // No events emitted during test
    expect(engine.getEventLog()).toHaveLength(0);
  });

  it('contract validation on output', async () => {
    const engine = makeEngine();
    engine.addNode({
      id: 'contractual',
      type: 'function',
      properties: { output: 'order-result' },
    });

    const result = await engine.test('contractual', { orderId: 1 });

    expect(result.output).toBeTruthy();
    // output is not null, so basic contract check passes
    expect(result.contract.valid).toBe(true);
  });

  it('contract validation fails when output is null', async () => {
    // Grammar that returns null
    const nullGrammar: GrammarDefinition = {
      id: 'null-test',
      types: ['function'],
      validConnections: [],
      validateEdge: () => ({ valid: true, errors: [] }),
      validateGraph: () => ({ valid: true, errors: [] }),
      async processNode(): Promise<ProcessResult> {
        return { result: null, targets: [] };
      },
      async processError() { return { action: 'stop' }; },
    };

    const engine = new GraphEngine();
    engine.registerGrammar(nullGrammar);
    engine.addNode({
      id: 'with-contract',
      type: 'function',
      properties: { output: 'some-contract' },
    });

    const result = await engine.test('with-contract', {});

    expect(result.contract.valid).toBe(false);
    expect(result.contract.errors!.length).toBeGreaterThan(0);
  });

  it('missing piece → error', async () => {
    const engine = makeEngine();

    const result = await engine.test('ghost', { data: 1 });

    expect(result.error).toContain('not found');
    expect(result.output).toBeUndefined();
  });

  it('no processor registered → error', async () => {
    const engine = new GraphEngine(); // no grammar registered
    engine.addNode({ id: 'worker', type: 'function', properties: {} });

    const result = await engine.test('worker', { data: 1 });

    expect(result.error).toContain('No processor registered');
  });
});

// ── Editor Plug ─────────────────────────────────────────────

describe('setEditor plug', () => {
  it('editor plug receives validateNodeAddition calls', () => {
    const engine = makeEngine();
    let called = false;

    engine.setEditor({
      validateNodeAddition: (node) => {
        called = true;
        expect(node.id).toBe('custom');
        return { valid: true, errors: [] };
      },
      validateEdgeAddition: () => ({ valid: true, errors: [] }),
      validateNodeRemoval: () => ({ valid: true, errors: [] }),
    });

    const result = engine.addNode({ id: 'custom', type: 'function', properties: {} });
    expect(result.applied).toBe(true);
    expect(called).toBe(true);
  });

  it('editor plug can reject additions', () => {
    const engine = makeEngine();

    engine.setEditor({
      validateNodeAddition: () => ({
        valid: false,
        errors: [{ message: 'Custom rejection: type not allowed' }],
      }),
      validateEdgeAddition: () => ({ valid: true, errors: [] }),
      validateNodeRemoval: () => ({ valid: true, errors: [] }),
    });

    const result = engine.addNode({ id: 'blocked', type: 'function', properties: {} });
    expect(result.applied).toBe(false);
    expect(result.errors[0].message).toContain('Custom rejection');
  });
});

// ── Composition during live editing ─────────────────────────

describe('live editing with composition', () => {
  it('addNode with children wires composition', () => {
    const engine = makeEngine();
    engine.addNode({ id: 'inner1', type: 'function', properties: {} });
    engine.addNode({ id: 'inner2', type: 'function', properties: {} });

    const result = engine.addNode({
      id: 'outer',
      type: 'function',
      properties: {},
      children: ['inner1', 'inner2'],
    });

    expect(result.applied).toBe(true);
    expect(engine.getChildren('outer')).toHaveLength(2);
    expect(engine.getParent('inner1')!.id).toBe('outer');
  });

  it('removeNode cleans up parent references', () => {
    const engine = makeEngine();
    engine.addNode({ id: 'inner', type: 'function', properties: {} });
    engine.addNode({ id: 'outer', type: 'function', properties: {}, children: ['inner'] });

    const result = engine.removeNode('inner');

    expect(result.applied).toBe(true);
    expect(engine.getChildren('outer')).toHaveLength(0);
  });
});

// ── Edge ID Counter ─────────────────────────────────────────

describe('edge ID counter', () => {
  it('auto-generated edge IDs never collide after add/remove cycles', () => {
    const engine = makeEngine();
    engine.addNode({ id: 'a', type: 'source', properties: {} });
    engine.addNode({ id: 'b', type: 'function', properties: {} });
    engine.addNode({ id: 'c', type: 'function', properties: {} });
    engine.addNode({ id: 'd', type: 'function', properties: {} });

    // Add 5 edges
    engine.addEdge({ from: 'a', to: 'b' });  // __edge_0__
    engine.addEdge({ from: 'a', to: 'c' });  // __edge_1__
    engine.addEdge({ from: 'b', to: 'c' });  // __edge_2__
    engine.addEdge({ from: 'c', to: 'd' });  // __edge_3__
    engine.addEdge({ from: 'b', to: 'd' });  // __edge_4__

    const outgoingA = engine.getOutgoing('a');
    expect(outgoingA.length).toBe(2);

    // Remove 3 edges
    engine.removeEdge(outgoingA[0].id);  // remove __edge_0__
    engine.removeEdge(outgoingA[1].id);  // remove __edge_1__
    const outgoingC = engine.getOutgoing('c');
    engine.removeEdge(outgoingC[0].id);  // remove __edge_3__

    // Now size = 2, but counter should be at 5
    // Add more edges — these must NOT collide with __edge_2__ or __edge_4__
    const e5 = engine.addEdge({ from: 'a', to: 'b' });
    expect(e5.applied).toBe(true);  // should be __edge_5__, not __edge_2__

    const e6 = engine.addEdge({ from: 'a', to: 'c' });
    expect(e6.applied).toBe(true);  // should be __edge_6__, not __edge_3__

    const e7 = engine.addEdge({ from: 'a', to: 'd' });
    expect(e7.applied).toBe(true);  // should be __edge_7__, not __edge_4__

    // Verify all 3 new edges exist from 'a'
    const final = engine.getOutgoing('a');
    expect(final.length).toBe(3);
  });

  it('batch edit auto-generated edge IDs never collide after removals', () => {
    const engine = makeEngine();
    engine.addNode({ id: 'a', type: 'source', properties: {} });
    engine.addNode({ id: 'b', type: 'function', properties: {} });
    engine.addNode({ id: 'c', type: 'function', properties: {} });

    // Add and remove edges individually
    const e1 = engine.addEdge({ from: 'a', to: 'b' });
    engine.addEdge({ from: 'a', to: 'c' });
    // Find the actual edge ID from the result
    const e1Id = engine.getOutgoing('a').find(e => e.to === 'b')!.id;
    engine.removeEdge(e1Id);

    // Now add via batch — should not collide with remaining edge
    const result = engine.edit({
      add: [
        { from: 'a', to: 'b' },  // auto-generated ID
      ],
      remove: [],
    });

    expect(result.applied).toBe(true);
    expect(engine.getOutgoing('a').length).toBe(2);
  });

  it('edge counter resets when a new blueprint is loaded', () => {
    const engine = makeEngine();

    // Add nodes and edges via live editing
    engine.addNode({ id: 'a', type: 'source', properties: {} });
    engine.addNode({ id: 'b', type: 'function', properties: {} });
    engine.addEdge({ from: 'a', to: 'b' }); // __edge_0__
    engine.addEdge({ from: 'a', to: 'b' }); // __edge_1__
    expect(engine.edgeCount).toBe(2);

    // Load a fresh blueprint — counter should reset to 0, then set to edge count after load
    const result = engine.load({
      nodes: [
        { id: 'x', type: 'source', properties: {} },
        { id: 'y', type: 'function', properties: {} },
      ],
      edges: [
        { from: 'x', to: 'y', properties: {} },  // loader creates __edge_0__
      ],
    });

    expect(result.success).toBe(true);
    expect(engine.edgeCount).toBe(1);

    // Add a new edge — should get __edge_1__ (counter = 1 after load)
    const e = engine.addEdge({ from: 'x', to: 'y' });
    expect(e.applied).toBe(true);
    const newEdges = engine.getOutgoing('x');
    expect(newEdges.length).toBe(2);
    // The new auto-generated edge should be __edge_1__
    expect(newEdges.some(e => e.id === '__edge_1__')).toBe(true);
  });

  it('survives 100 add/remove cycles without collision', () => {
    const engine = makeEngine();
    engine.addNode({ id: 'a', type: 'source', properties: {} });
    engine.addNode({ id: 'b', type: 'function', properties: {} });

    for (let i = 0; i < 100; i++) {
      const result = engine.addEdge({ from: 'a', to: 'b' });
      expect(result.applied).toBe(true);

      const outgoing = engine.getOutgoing('a');
      const edge = outgoing[outgoing.length - 1];
      engine.removeEdge(edge.id);
    }

    // After 100 cycles, the edge map should have 0 edges
    // but the counter should be at 100
    expect(engine.getOutgoing('a').length).toBe(0);

    // Add one more — should get __edge_100__ (not __edge_0__)
    const final = engine.addEdge({ from: 'a', to: 'b' });
    expect(final.applied).toBe(true);

    // Verify the edge exists
    expect(engine.getOutgoing('a').length).toBe(1);
    const lastEdge = engine.getOutgoing('a')[0];
    expect(lastEdge.id).toBe('__edge_100__');
  });

  // ── Warnings ────────────────────────────────────────────────

  it('warns when wire from write-behavior function goes to its target store', () => {
    const engine = makeEngine();
    engine.addNode({ id: 'writer', type: 'function', properties: { behavior: 'write', store: 'data-store' } });
    engine.addNode({ id: 'data-store', type: 'store', properties: {} });

    const result = engine.edit({
      add: [{ from: 'writer', to: 'data-store', properties: { carries: 'data' } }],
      remove: [],
    });

    expect(result.applied).toBe(true);  // Not blocked
    expect(result.warnings.length).toBe(1);
    expect(result.warnings[0].message).toContain('write behavior');
    expect(result.warnings[0].message).toContain('duplicate');
    expect(result.warnings[0].nodeId).toBe('writer');
  });

  it('does not warn when write-behavior function wires to a different store', () => {
    const engine = makeEngine();
    engine.addNode({ id: 'writer2', type: 'function', properties: { behavior: 'write', store: 'store-a' } });
    engine.addNode({ id: 'store-b', type: 'store', properties: {} });

    const result = engine.edit({
      add: [{ from: 'writer2', to: 'store-b', properties: { carries: 'data' } }],
      remove: [],
    });

    expect(result.applied).toBe(true);
    expect(result.warnings.length).toBe(0);
  });

  it('returns empty warnings on validation failure', () => {
    const engine = makeEngine();
    engine.addNode({ id: 'a', type: 'source', properties: {} });

    const result = engine.edit({
      add: [{ from: 'a', to: 'nonexistent', properties: {} }],
      remove: [],
    });

    expect(result.applied).toBe(false);
    expect(result.warnings).toEqual([]);
  });
});
