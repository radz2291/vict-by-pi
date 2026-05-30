// ============================================================
// BOOT ENTRY TESTS — createAppGrammarEntry()
// ============================================================

import { describe, it, expect } from 'vitest';
import { createAppGrammarEntry } from '../src/boot-entry.js';

const GRAMMAR_YAML = `
grammar:
  name: test-app

  types:
    - name: source
      description: Entry point
      connectsTo: [function]
      properties:
        - name: kind
          description: Kind
      processor: source
    - name: function
      description: Transforms
      connectsTo: [sink, store]
      properties:
        - name: handler
          description: Handler name
      processor: function
    - name: sink
      description: Output
      connectsTo: []
      properties:
        - name: format
          description: Format
      processor: sink
    - name: store
      description: Holds state
      connectsTo: [function]
      properties:
        - name: persist
          description: Persist mode
      processor: store

  validConnections:
    - [source, function]
    - [function, function]
    - [function, sink]
    - [function, store]
    - [store, function]

  effects:
    - name: auth
      phase: pre
      description: Auth check

  contracts:
    - name: error-signal
      fields:
        - name: error
          type: string
          required: true

  behaviors:
    - name: map
      description: Map fields
      fields:
        - name: mapping
          type: object
          required: true
          description: Key-value pairs

  guide:
    procedures:
      test-proc:
        steps:
          - "Step 1"
    rules:
      - "Test rule"
`;

const BLUEPRINT_YAML = `
pieces:
  - id: test-source
    type: source
    does: Test input
    kind: tap
    field: query
  - id: test-fn
    type: function
    does: Process
    handler: my-handler
  - id: test-sink
    type: sink
    does: Display
    format: list
  - id: test-store
    type: store
    does: Store data

flows:
  - name: test-flow
    does: Test flow
    connections:
      - from: test-source
        to: test-fn
        carries: data
      - from: test-fn
        to: test-sink
        carries: data
`;

const MINIMAL_BLUEPRINT_YAML = `
pieces:
  - id: src1
    type: source
    does: Source
flows: []
`;

describe('createAppGrammarEntry', () => {
  it('returns a valid GrammarEntry with grammar and parsed blueprint', () => {
    const entry = createAppGrammarEntry({
      grammarYaml: GRAMMAR_YAML,
      blueprintYaml: BLUEPRINT_YAML,
    });

    expect(entry.grammar).toBeDefined();
    expect(entry.parsedBlueprint).toBeDefined();

    // Grammar identity
    expect(entry.grammar.id).toBe('test-app');
    expect(entry.grammar.types).toContain('source');
    expect(entry.grammar.types).toContain('function');
    expect(entry.grammar.types).toContain('sink');
    expect(entry.grammar.types).toContain('store');
  });

  it('parsed blueprint has engine nodes and edges', () => {
    const entry = createAppGrammarEntry({
      grammarYaml: GRAMMAR_YAML,
      blueprintYaml: BLUEPRINT_YAML,
    });

    const bp = entry.parsedBlueprint;
    expect(bp.engine.nodes.length).toBeGreaterThan(0);
    expect(bp.engine.edges.length).toBeGreaterThan(0);
    expect(bp.pieces.length).toBe(4);
    expect(bp.flows.length).toBe(1);
  });

  it('creates an AppGrammar with pieces populated after preBoot', () => {
    const entry = createAppGrammarEntry({
      grammarYaml: GRAMMAR_YAML,
      blueprintYaml: BLUEPRINT_YAML,
    });

    const grammar = entry.grammar as any;

    // Before preBoot, pieces map is empty
    expect(grammar.pieces.size).toBe(0);

    // After preBoot, pieces are populated
    grammar.preBoot({
      pieces: entry.parsedBlueprint.pieces,
      flows: entry.parsedBlueprint.flows,
      effects: entry.parsedBlueprint.effects,
    });

    expect(grammar.pieces.size).toBe(4);
    expect(grammar.pieces.has('test-source')).toBe(true);
    expect(grammar.pieces.has('test-fn')).toBe(true);
  });

  it('registers handler modules when provided', () => {
    const handler = async (input: any) => ({ result: input });
    const entry = createAppGrammarEntry({
      grammarYaml: GRAMMAR_YAML,
      blueprintYaml: MINIMAL_BLUEPRINT_YAML,
      handlerModules: {
        '/app/handlers/my-handler.ts': { handler },
      },
    });

    const grammar = entry.grammar as any;
    expect(grammar.handlerRegistry.getHandler('my-handler')).toBe(handler);
  });

  it('registers multiple handler modules', () => {
    const handler1 = async (input: any) => ({ result: input });
    const handler2 = async (input: any) => ({ result: input });
    const entry = createAppGrammarEntry({
      grammarYaml: GRAMMAR_YAML,
      blueprintYaml: MINIMAL_BLUEPRINT_YAML,
      handlerModules: {
        '/app/handlers/create.ts': { handler: handler1 },
        '/app/handlers/delete.ts': { handler: handler2 },
      },
    });

    const grammar = entry.grammar as any;
    expect(grammar.handlerRegistry.getHandler('create')).toBe(handler1);
    expect(grammar.handlerRegistry.getHandler('delete')).toBe(handler2);
  });

  it('works without handler modules', () => {
    const entry = createAppGrammarEntry({
      grammarYaml: GRAMMAR_YAML,
      blueprintYaml: MINIMAL_BLUEPRINT_YAML,
    });

    expect(entry.grammar).toBeDefined();
    expect(entry.parsedBlueprint.engine.nodes).toBeDefined();
  });

  it('grammar supports event subscription via onEvent', () => {
    const entry = createAppGrammarEntry({
      grammarYaml: GRAMMAR_YAML,
      blueprintYaml: BLUEPRINT_YAML,
    });

    const grammar = entry.grammar as any;
    const events: any[] = [];
    const unsub = grammar.onEvent((e: any) => events.push(e));

    expect(typeof unsub).toBe('function');
    unsub();
  });

  it('grammar has stateManager for store operations', () => {
    const entry = createAppGrammarEntry({
      grammarYaml: GRAMMAR_YAML,
      blueprintYaml: BLUEPRINT_YAML,
    });

    const grammar = entry.grammar as any;
    expect(grammar.stateManager).toBeDefined();
    expect(typeof grammar.stateManager.read).toBe('function');
  });

  it('throws on invalid grammar YAML', () => {
    expect(() =>
      createAppGrammarEntry({
        grammarYaml: 'not: valid',
        blueprintYaml: MINIMAL_BLUEPRINT_YAML,
      })
    ).toThrow();
  });

  it('throws on invalid blueprint YAML', () => {
    expect(() =>
      createAppGrammarEntry({
        grammarYaml: GRAMMAR_YAML,
        blueprintYaml: 'not: valid',
      })
    ).toThrow();
  });
});
