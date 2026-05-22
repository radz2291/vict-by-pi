import { describe, it, expect } from 'vitest';
import { bootMulti } from '../src/multi-runtime.js';
import { createAppFlowEntry } from '@vict/app-flow';

// ── Grammar YAMLs ───────────────────────────────────────────

const APP_FLOW_GRAMMAR = `
grammar:
  name: test-app-flow
  types:
    - name: source
      description: Entry point
      connectsTo: [function]
      processor: source
    - name: function
      description: Transforms payloads
      connectsTo: [function, sink, store]
      processor: function
    - name: sink
      description: Renders data
      connectsTo: []
      processor: sink
    - name: store
      description: Reactive store
      connectsTo: [function]
      processor: store
`;

// ── App YAML ────────────────────────────────────────────────

const APP_YAML = `
app:
  name: Multi Test
  description: Testing multi-grammar boot

grammars:
  - id: app-flow
    file: grammar.yaml
  - id: cli
    file: cli-grammar.yaml

blueprints:
  - grammar: app-flow
    file: app-flows.yaml
  - grammar: cli
    file: cli.yaml

cross-connections:
  - from: cli.action
    to: app-flow.source
`;

// ── App-flow blueprints ─────────────────────────────────────

const APP_FLOW_BLUEPRINT = `
app:
  name: Test App
  description: Test
grammar: test-app-flow
fusion:
  pool:
    - id: tap
      type: source
      does: Tap button
      kind: tap
    - id: process
      type: function
      does: Process data
      handler: echo
    - id: display
      type: sink
      does: Show result
      format: single
  flows:
    - name: Main
      does: Main flow
      connections:
        - from: tap
          to: process
          carries: input
        - from: process
          to: display
          carries: result
`;

const DATA_BLUEPRINT = `
app:
  name: Data Test
grammar: test-app-flow
fusion:
  pool:
    - id: tap
      type: source
      does: Tap
    - id: save
      type: function
      does: Save
      handler: save-it
    - id: items
      type: store
      does: Items store
  flows:
    - name: Save
      does: Save
      connections:
        - from: tap
          to: save
          carries: x
        - from: save
          to: items
          carries: y
`;

// ── Helpers ─────────────────────────────────────────────────

function makeAppFlowEntry(blueprintYaml: string = APP_FLOW_BLUEPRINT, handlers: Record<string, any> = { echo: async (input: any) => input }) {
  return createAppFlowEntry({
    grammarYaml: APP_FLOW_GRAMMAR,
    blueprintYaml: blueprintYaml,
    handlers,
  });
}

// CLI package is dead. Build the parsed blueprint inline — the test
// only needs 2 nodes (main-menu, send) and 2 edges for multi-grammar boot.
function makeCliParsed() {
  return {
    engine: {
      grammar: 'cli',
      nodes: [
        { id: 'main-menu', type: 'menu', properties: { items: [{ label: 'Go', goesTo: 'send' }] } },
        { id: 'send', type: 'action', properties: { prompts: [{ ask: 'Value', field: 'value' }] } },
      ],
      edges: [
        { id: 'main:main-menu->send:0', from: 'main-menu', to: 'send', properties: { carries: 'selection', on: '1' }, scope: 'main' },
        { id: 'main:send->tap:0', from: 'send', to: 'tap', properties: { carries: 'user data' }, scope: 'main' },
      ],
    },
    pieces: [],
    flows: [],
    effects: [],
  };
}

describe('bootMulti()', () => {
  it('boots a multi-grammar app', async () => {
    const app = await bootMulti({
      appYaml: APP_YAML,
      grammars: {
        'app-flow': makeAppFlowEntry(),
        'cli': { grammar: { id: 'cli', types: ['menu', 'action'], validConnections: [['menu', 'action']], validateEdge: () => ({ valid: true, errors: [] }), validateGraph: () => ({ valid: true, errors: [] }), processNode: async () => ({ result: {}, targets: [] }), processError: async () => ({ action: 'stop' }) }, parsedBlueprint: makeCliParsed() },
      },
    });

    expect(app.engine).toBeDefined();
    expect(app.grammar).toBeDefined();
  });

  it('loads all nodes from all grammars into one engine', async () => {
    const app = await bootMulti({
      appYaml: APP_YAML,
      grammars: {
        'app-flow': makeAppFlowEntry(),
        'cli': { grammar: { id: 'cli', types: ['menu', 'action'], validConnections: [['menu', 'action']], validateEdge: () => ({ valid: true, errors: [] }), validateGraph: () => ({ valid: true, errors: [] }), processNode: async () => ({ result: {}, targets: [] }), processError: async () => ({ action: 'stop' }) }, parsedBlueprint: makeCliParsed() },
      },
    });

    // app-flow: tap, process, display = 3
    // cli: main-menu, send = 2
    // total = 5
    expect(app.engine.nodeCount).toBe(5);
    // app-flow: tap→process, process→display = 2
    // cli: main-menu→send, send→tap = 2
    // total = 4
    expect(app.engine.edgeCount).toBe(4);
  });

  it('can inject into the merged engine', async () => {
    const app = await bootMulti({
      appYaml: APP_YAML,
      grammars: {
        'app-flow': makeAppFlowEntry(),
        'cli': { grammar: { id: 'cli', types: ['menu', 'action'], validConnections: [['menu', 'action']], validateEdge: () => ({ valid: true, errors: [] }), validateGraph: () => ({ valid: true, errors: [] }), processNode: async () => ({ result: {}, targets: [] }), processError: async () => ({ action: 'stop' }) }, parsedBlueprint: makeCliParsed() },
      },
    });

    const events: any[] = [];
    app.onEvent(e => events.push(e));

    // Inject directly into app-flow input
    await app.inject('tap', { value: 42 });

    const processed = events.filter(e => e.type === 'node-processed');
    expect(processed.length).toBeGreaterThanOrEqual(2);
    expect(processed.find(e => e.nodeId === 'tap')).toBeDefined();
    expect(processed.find(e => e.nodeId === 'process')).toBeDefined();
  });

  it('can read from a grammar-specific data layer', async () => {
    const app = await bootMulti({
      appYaml: APP_YAML,
      grammars: {
        'app-flow': makeAppFlowEntry(DATA_BLUEPRINT, {
          'save-it': async (input: any) => ({ id: '1', value: input }),
        }),
        'cli': { grammar: { id: 'cli', types: ['menu', 'action'], validConnections: [['menu', 'action']], validateEdge: () => ({ valid: true, errors: [] }), validateGraph: () => ({ valid: true, errors: [] }), processNode: async () => ({ result: {}, targets: [] }), processError: async () => ({ action: 'stop' }) }, parsedBlueprint: makeCliParsed() },
      },
    });

    // Inject into app-flow
    await app.inject('tap', 'hello');

    const items = app.read('app-flow', 'items');
    expect(items).toHaveLength(1);
    expect(items[0].value).toBe('hello');
  });

  it('rejects type conflicts between grammars', async () => {
    const conflictingGrammar: any = {
      id: 'conflicting',
      types: ['source'],  // conflicts with app-flow's 'source'
      validConnections: [],
      validateEdge: () => ({ valid: true, errors: [] }),
      validateGraph: () => ({ valid: true, errors: [] }),
      processNode: async () => ({ result: {}, targets: [] }),
      processError: async () => ({ action: 'stop' }),
    };

    const conflictAppYaml = `
app:
  name: Conflict Test
grammars:
  - id: app-flow
    file: grammar.yaml
  - id: conflict
    file: conflict.yaml
blueprints:
  - grammar: app-flow
    file: app.yaml
  - grammar: conflict
    file: conflict.yaml
`;

    await expect(bootMulti({
      appYaml: conflictAppYaml,
      grammars: {
        'app-flow': makeAppFlowEntry(),
        'conflict': { grammar: conflictingGrammar, parsedBlueprint: makeAppFlowEntry().parsedBlueprint },
      },
    })).rejects.toThrow('Type conflict');
  });

  it('rejects missing grammar entry', async () => {
    await expect(bootMulti({
      appYaml: APP_YAML,
      grammars: {
        'app-flow': makeAppFlowEntry(),
        // 'cli' missing
      },
    })).rejects.toThrow('Missing grammar entry');
  });
});
