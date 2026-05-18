// ============================================================
// FULL STACK INTEGRATION — YAML → Parser → Engine → Grammar
// ============================================================
//
// Proves the fractal pattern:
//   grammar.yaml   → parser → grammar registers types & rules
//   blueprint.yaml → parser → engine loads graph → grammar processes
//   Different grammar.yaml → same engine, same result

import { describe, it, expect } from 'vitest';
import { GraphEngine } from '@vict/engine';
import { parseGrammar, parseBlueprint } from '../src/parser.js';
import { AppGrammar } from '../src/grammar.js';
import type { GrammarData } from '../src/grammar.js';
import { HandlerRegistry } from '../src/handler-registry.js';
import { DataLayer } from '../src/data-layer.js';
import type { AppPiece, AppFlow, AppEffect } from '../src/types.js';

// ── The ara-app grammar.yaml ────────────────────────────────

const GRAMMAR_YAML = `
grammar:
  name: ara-app
  types:
    - name: input
      description: Entry point
      connectsTo: [function]
      processor: input
    - name: function
      description: Transforms payloads
      connectsTo: [function, output, data, external]
      processor: function
    - name: output
      description: Renders data
      connectsTo: []
      processor: output
    - name: data
      description: Reactive store
      connectsTo: [function]
      processor: data
    - name: external
      description: Gateway
      connectsTo: [function]
      processor: external
  effects:
    - name: auth
      phase: pre
    - name: validation
      phase: pre
    - name: caching
      phase: wrap
    - name: error
      phase: post
`;

const MESSENGER_YAML = `
app:
  name: Test Messenger
  description: A test messenger app
grammar: ara-app
fusion:
  pool:
    - id: send-tap
      type: input
      does: User taps send
      kind: tap
    - id: send-message
      type: function
      does: Send a message
      handler: send-msg
      contains: [validate-msg, add-timestamp, save-msg]
    - id: validate-msg
      type: function
      does: Validate message
      handler: validate
    - id: add-timestamp
      type: function
      does: Add timestamp
      handler: timestamp
    - id: save-msg
      type: function
      does: Save to store
      handler: save
    - id: chat-output
      type: output
      does: Display messages
      format: list
    - id: conversation-data
      type: data
      does: Message store
      structure: messages
  flows:
    - name: Send Message
      does: Send a text message
      connections:
        - from: send-tap
          to: send-message
          carries: message text
        - from: send-message
          to: chat-output
          carries: formatted message
`;

// ── Helper ──────────────────────────────────────────────────

function buildFromYaml(grammarYaml: string, blueprintYaml: string, handlers?: Record<string, (input: any, ctx: any) => Promise<any>>) {
  const parsedGrammar = parseGrammar(grammarYaml);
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

  const dataLayer = new DataLayer();
  const grammar = new AppGrammar(grammarData, registry, dataLayer);

  // Pre-load pieces for validation during engine.load()
  for (const piece of parsedBlueprint.pieces) {
    grammar.pieces.set(piece.id, piece);
  }
  for (const flow of parsedBlueprint.flows) {
    grammar.flows.set(flow.name, flow);
  }

  const engine = new GraphEngine();
  engine.registerGrammar(grammar);

  const loadResult = engine.load(parsedBlueprint.engine);

  grammar.loadBlueprint(
    {
      pieces: parsedBlueprint.pieces,
      flows: parsedBlueprint.flows,
      effects: parsedBlueprint.effects,
    },
    (nodeId) => engine.getOutgoing(nodeId)
  );

  return { engine, grammar, dataLayer, registry, loadResult, parsedGrammar, parsedBlueprint };
}

// ── Tests ───────────────────────────────────────────────────

describe('Full Stack: YAML → Parser → Engine → Grammar', () => {
  it('parses grammar.yaml and derives correct rules', () => {
    const { parsedGrammar, grammar } = buildFromYaml(GRAMMAR_YAML, MESSENGER_YAML);

    expect(parsedGrammar.id).toBe('ara-app');
    expect(parsedGrammar.types).toHaveLength(5);
    expect(parsedGrammar.validConnections).toHaveLength(7);
    expect(grammar.id).toBe('ara-app');
    expect(grammar.types).toEqual(['input', 'function', 'output', 'data', 'external']);
  });

  it('parses blueprint.yaml and loads into engine', () => {
    const { loadResult, parsedBlueprint } = buildFromYaml(GRAMMAR_YAML, MESSENGER_YAML);

    expect(loadResult.success).toBe(true);
    expect(loadResult.nodeCount).toBe(7);
    expect(loadResult.edgeCount).toBe(2);
    expect(parsedBlueprint.app.name).toBe('Test Messenger');
    expect(parsedBlueprint.pieces).toHaveLength(7);
  });

  it('executes the full messenger flow from YAML', async () => {
    const callOrder: string[] = [];

    const { engine, grammar, dataLayer } = buildFromYaml(GRAMMAR_YAML, MESSENGER_YAML, {
      'validate': async (input) => { callOrder.push('validate'); return input; },
      'timestamp': async (input) => { callOrder.push('timestamp'); return { ...input, ts: 'now' }; },
      'save': async (input) => { callOrder.push('save'); return input; },
    });

    grammar.setExecutionFlow('Send Message');

    const events: any[] = [];
    engine.onEvent(e => events.push(e));

    await engine.inject('send-tap', { text: 'Hello World' });

    // Composed function ran inner handlers
    expect(callOrder).toEqual(['validate', 'timestamp', 'save']);

    // Output received the result
    const outputEvent = events.find(e => e.nodeId === 'chat-output' && e.type === 'node-processed');
    expect(outputEvent).toBeDefined();
    expect(outputEvent.payload.ts).toBe('now');
  });

  // ── THE DUMB TEST — Different grammar, same engine ──────────

  it('runs a completely different grammar on the same engine', () => {
    const WATER_TREATMENT_GRAMMAR = `
grammar:
  name: water-treatment
  types:
    - name: source
      description: Water source
      connectsTo: [filter]
      processor: input
    - name: filter
      description: Water filter
      connectsTo: [filter, tap]
      processor: function
    - name: tap
      description: Output tap
      connectsTo: []
      processor: output
`;

    const WATER_BLUEPRINT = `
app:
  name: Water Plant
  description: A water treatment plant
grammar: water-treatment
fusion:
  pool:
    - id: river
      type: source
      does: River intake
    - id: sediment-filter
      type: filter
      does: Remove sediment
      handler: sediment
    - id: carbon-filter
      type: filter
      does: Remove chemicals
      handler: carbon
    - id: drinking-tap
      type: tap
      does: Clean drinking water
  flows:
    - name: Treatment
      does: Treat water
      connections:
        - from: river
          to: sediment-filter
          carries: raw water
        - from: sediment-filter
          to: carbon-filter
          carries: filtered water
        - from: carbon-filter
          to: drinking-tap
          carries: clean water
`;

    const { loadResult, parsedGrammar, grammar } = buildFromYaml(
      WATER_TREATMENT_GRAMMAR,
      WATER_BLUEPRINT,
      {
        'sediment': async (input) => ({ ...input, sediment: 'removed' }),
        'carbon': async (input) => ({ ...input, chemicals: 'removed' }),
      }
    );

    // Different grammar loaded
    expect(parsedGrammar.id).toBe('water-treatment');
    expect(parsedGrammar.types).toHaveLength(3);  // source, filter, tap
    expect(parsedGrammar.validConnections).toEqual([
      ['source', 'filter'],
      ['filter', 'filter'],
      ['filter', 'tap'],
    ]);

    // Engine loaded the blueprint
    expect(loadResult.success).toBe(true);
    expect(loadResult.nodeCount).toBe(4);
    expect(grammar.id).toBe('water-treatment');
  });
});
