import { describe, it, expect } from 'vitest';
import { bootMulti } from '../src/multi-runtime.js';
import { parseCliBlueprint } from '../../cli/src/index.js';

// ── Grammar YAMLs ───────────────────────────────────────────

const APP_FLOW_GRAMMAR = `
grammar:
  name: test-app-flow
  types:
    - name: input
      description: Entry point
      connectsTo: [function]
      processor: input
    - name: function
      description: Transforms payloads
      connectsTo: [function, output, data]
      processor: function
    - name: output
      description: Renders data
      connectsTo: []
      processor: output
    - name: data
      description: Reactive store
      connectsTo: [function]
      processor: data
`;

const CLI_GRAMMAR = `
grammar:
  name: test-cli
  types:
    - name: menu
      description: Displays choices
      connectsTo: [action]
      processor: menu
    - name: action
      description: Prompts user
      connectsTo: []
      processor: action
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
    to: app-flow.input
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
      type: input
      does: Tap button
      kind: tap
    - id: process
      type: function
      does: Process data
      handler: echo
    - id: display
      type: output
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
      type: input
      does: Tap
    - id: save
      type: function
      does: Save
      handler: save-it
    - id: items
      type: data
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

// ── CLI blueprint ───────────────────────────────────────────

const CLI_BLUEPRINT_YAML = `
cli:
  title: Test CLI
  pool:
    - id: main-menu
      type: menu
      does: Main menu
      items:
        - label: "Go"
          goesTo: send
    - id: send
      type: action
      does: Send
      prompts:
        - ask: "Value"
          field: value
  connections:
    - from: main-menu
      to: send
      carries: selection
      on: "1"
    - from: send
      to: tap
      carries: user data
`;

// ── Helpers ─────────────────────────────────────────────────

function makeConfig(overrides: { appFlowBlueprint?: string; appYaml?: string } = {}) {
  return {
    appYaml: overrides.appYaml ?? APP_YAML,
    grammarYamls: {
      'app-flow': APP_FLOW_GRAMMAR,
      'cli': CLI_GRAMMAR,
    },
    blueprintYamls: {
      'app-flow': overrides.appFlowBlueprint ?? APP_FLOW_BLUEPRINT,
    },
    parsedBlueprints: {
      'cli': parseCliBlueprint(CLI_BLUEPRINT_YAML),
    },
    handlers: {
      echo: async (input: any) => input,
    },
  };
}

describe('bootMulti()', () => {
  it('boots a multi-grammar app', async () => {
    const app = await bootMulti(makeConfig());

    expect(app.engine).toBeDefined();
    expect(app.grammar).toBeDefined();
  });

  it('loads all nodes from all grammars into one engine', async () => {
    const app = await bootMulti(makeConfig());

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
    const app = await bootMulti(makeConfig());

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
      grammarYamls: {
        'app-flow': APP_FLOW_GRAMMAR,
        'cli': CLI_GRAMMAR,
      },
      blueprintYamls: {
        'app-flow': DATA_BLUEPRINT,
      },
      parsedBlueprints: {
        'cli': parseCliBlueprint(CLI_BLUEPRINT_YAML),
      },
      handlers: {
        'save-it': async (input: any) => ({ id: '1', value: input }),
      },
    });

    // Inject into app-flow
    await app.inject('tap', 'hello');

    const items = app.read('app-flow', 'items');
    expect(items).toHaveLength(1);
    expect(items[0].value).toBe('hello');
  });

  it('rejects type conflicts between grammars', async () => {
    const conflictingGrammar = `
grammar:
  name: conflicting
  types:
    - name: input
      description: Conflicting input
      connectsTo: [function]
      processor: input
`;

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
      grammarYamls: {
        'app-flow': APP_FLOW_GRAMMAR,
        'conflict': conflictingGrammar,
      },
      blueprintYamls: {
        'app-flow': APP_FLOW_BLUEPRINT,
        'conflict': APP_FLOW_BLUEPRINT,
      },
    })).rejects.toThrow('Type conflict');
  });

  it('rejects missing grammar YAML', async () => {
    await expect(bootMulti({
      appYaml: APP_YAML,
      grammarYamls: {
        'app-flow': APP_FLOW_GRAMMAR,
        // 'cli' missing
      },
      parsedBlueprints: {
        'cli': parseCliBlueprint(CLI_BLUEPRINT_YAML),
      },
      blueprintYamls: {
        'app-flow': APP_FLOW_BLUEPRINT,
      },
    })).rejects.toThrow('Missing grammar YAML');
  });
});
