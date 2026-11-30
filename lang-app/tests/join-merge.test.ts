// ============================================================
// JOIN MERGE INTEGRATION TEST
// ============================================================
//
// Tests that fan → function → join correctly collects all fan
// outputs and emits a single merged result.

import { describe, it, expect } from 'vitest';
import { GraphEngine } from '@vict/engine';
import { parseGrammar, parseBlueprint } from '@vict/grammar';
import { AppGrammar } from '../src/module.js';
import type { GrammarData } from '../src/module.js';
import { HandlerRegistry } from '../src/handler-registry.js';
import { StateManager } from '../src/state.js';

// ── Grammar with fan + join types ──────────────────────────

const GRAMMAR_YAML = `
grammar:
  name: test-app
  types:
    - name: source
      description: Entry point
      connectsTo: [function, fan, join]
      processor: source
    - name: function
      description: Transforms payloads
      connectsTo: [function, sink, fan, join]
      processor: function
    - name: sink
      description: Renders data
      connectsTo: []
      processor: sink
    - name: fan
      description: Splits array
      connectsTo: [function, sink, join]
      processor: fan
    - name: join
      description: Merges fan outputs
      connectsTo: [function, sink]
      processor: join
`;

// ── Helper ──────────────────────────────────────────────────

function buildApp(blueprintYaml: string, handlers?: Record<string, (input: any, ctx: any) => Promise<any>>) {
  const parsedGrammar = parseGrammar(GRAMMAR_YAML);
  const parsedBlueprint = parseBlueprint(blueprintYaml);

  const grammarData: GrammarData = {
    id: parsedGrammar.id,
    types: parsedGrammar.types.map(t => t.name),
    validConnections: parsedGrammar.validConnections,
    effectPhases: new Map(parsedGrammar.effectTypes.map(e => [e.name, e.phase])),
  };

  const registry = new HandlerRegistry();
  if (handlers) {
    for (const [name, handler] of Object.entries(handlers)) {
      registry.registerHandler(name, handler);
    }
  }

  const stateManager = new StateManager();
  const grammar = new AppGrammar(grammarData, registry, stateManager);

  for (const piece of parsedBlueprint.pieces) {
    grammar.pieces.set(piece.id, piece);
  }
  for (const flow of parsedBlueprint.flows) {
    grammar.flows.set(flow.name, flow);
  }

  const engine = new GraphEngine();
  engine.registerGrammar(grammar);
  engine.load(parsedBlueprint.engine);

  grammar.loadBlueprint(
    {
      pieces: parsedBlueprint.pieces,
      flows: parsedBlueprint.flows,
      effects: parsedBlueprint.effects,
    },
    (nodeId: string) => engine.getOutgoing(nodeId)
  );

  return { engine, grammar, stateManager };
}

// ── Tests ───────────────────────────────────────────────────

describe('Fan → Join merge integration', () => {
  it('collects all fan outputs and emits a single merged result', async () => {
    const blueprintYaml = `
pieces:
  - id: fetch-orders
    type: source
    does: Fetch orders
  - id: charge-each
    type: fan
    does: Charge each item
    over: items
    as: item
  - id: charge-one
    type: function
    does: Charge one item
    handler: charge-one
  - id: all-done
    type: join
    does: Wait for all
  - id: summary
    type: sink
    does: Show summary
    format: list

flows:
  - name: orders
    connections:
      - { from: fetch-orders, to: charge-each }
      - { from: charge-each, to: charge-one }
      - { from: charge-one, to: all-done }
      - { from: all-done, to: summary }
`;

    const { engine, grammar } = buildApp(blueprintYaml, {
      'charge-one': async (input: any) => {
        const item = input.item || input;
        return { sku: item.sku, qty: item.qty, charged: true, amount: item.qty * 10 };
      },
    });

    grammar.setExecutionFlow('orders');

    const events: any[] = [];
    engine.onEvent(e => events.push(e));

    await engine.inject('fetch-orders', {
      items: [{ sku: 'A', qty: 1 }, { sku: 'B', qty: 2 }]
    });

    // The summary sink must receive exactly ONE delivery
    const summaryEvents = events.filter(e => e.nodeId === 'summary' && e.type === 'node-processed');
    expect(summaryEvents).toHaveLength(1);

    // The merged result must contain both items
    const summaryPayload = summaryEvents[0].payload;
    expect(summaryPayload.results).toHaveLength(2);
    expect(summaryPayload.count).toBe(2);

    // Verify individual items in the merged result
    const skus = summaryPayload.results.map((r: any) => r.sku).sort();
    expect(skus).toEqual(['A', 'B']);
  });

  it('handles fan with single item (degenerate case)', async () => {
    const blueprintYaml = `
pieces:
  - id: source
    type: source
    does: Source
  - id: fan
    type: fan
    does: Split
    over: items
    as: item
  - id: process
    type: function
    does: Process
    handler: process
  - id: join
    type: join
    does: Collect
  - id: sink
    type: sink
    does: Output

flows:
  - name: test
    connections:
      - { from: source, to: fan }
      - { from: fan, to: process }
      - { from: process, to: join }
      - { from: join, to: sink }
`;

    const { engine, grammar } = buildApp(blueprintYaml, {
      'process': async (input: any) => {
        return { processed: true, sku: (input.item || input).sku };
      },
    });

    grammar.setExecutionFlow('test');

    const events: any[] = [];
    engine.onEvent(e => events.push(e));

    await engine.inject('source', { items: [{ sku: 'X' }] });

    const sinkEvents = events.filter(e => e.nodeId === 'sink' && e.type === 'node-processed');
    expect(sinkEvents).toHaveLength(1);
    expect(sinkEvents[0].payload.results).toHaveLength(1);
    expect(sinkEvents[0].payload.count).toBe(1);
  });

  it('passes through when no fan upstream (single wire)', async () => {
    const blueprintYaml = `
pieces:
  - id: source
    type: source
    does: Source
  - id: join
    type: join
    does: Collect
  - id: sink
    type: sink
    does: Output

flows:
  - name: test
    connections:
      - { from: source, to: join }
      - { from: join, to: sink }
`;

    const { engine, grammar } = buildApp(blueprintYaml);

    grammar.setExecutionFlow('test');

    const events: any[] = [];
    engine.onEvent(e => events.push(e));

    await engine.inject('source', { message: 'hello' });

    // Join should pass through immediately (no fan upstream)
    const sinkEvents = events.filter(e => e.nodeId === 'sink' && e.type === 'node-processed');
    expect(sinkEvents).toHaveLength(1);
    expect(sinkEvents[0].payload).toEqual({ message: 'hello' });
  });

  it('preserves each item in the merged result', async () => {
    const blueprintYaml = `
pieces:
  - id: source
    type: source
    does: Source
  - id: fan
    type: fan
    does: Split
    over: items
    as: item
  - id: process
    type: function
    does: Process
    handler: process
  - id: join
    type: join
    does: Collect
  - id: sink
    type: sink
    does: Output

flows:
  - name: test
    connections:
      - { from: source, to: fan }
      - { from: fan, to: process }
      - { from: process, to: join }
      - { from: join, to: sink }
`;

    const { engine, grammar } = buildApp(blueprintYaml, {
      'process': async (input: any) => {
        const item = input.item || input;
        return { sku: item.sku, processed: true };
      },
    });

    grammar.setExecutionFlow('test');

    const events: any[] = [];
    engine.onEvent(e => events.push(e));

    await engine.inject('source', { items: [{ sku: 'A' }, { sku: 'B' }, { sku: 'C' }] });

    const sinkEvents = events.filter(e => e.nodeId === 'sink' && e.type === 'node-processed');
    expect(sinkEvents).toHaveLength(1);

    const results = sinkEvents[0].payload.results;
    expect(results).toHaveLength(3);

    const skus = results.map((r: any) => r.sku);
    expect(skus).toEqual(['A', 'B', 'C']);

    // Each result should have processed: true
    for (const r of results) {
      expect(r.processed).toBe(true);
    }
  });
});
