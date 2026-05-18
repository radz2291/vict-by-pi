// ============================================================
// RUNTIME TEST — boot() and AppInstance
// ============================================================

import { describe, it, expect } from 'vitest';
import { boot } from '../src/runtime.js';

// ── Minimal grammar for testing ─────────────────────────────

const GRAMMAR_YAML = `
grammar:
  name: test-grammar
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

// ── Minimal blueprint for testing ───────────────────────────

const MINIMAL_YAML = `
app:
  name: Test App
  description: Minimal test
grammar: test-grammar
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

describe('Runtime boot()', () => {
  it('boots a minimal app from YAML', async () => {
    const app = await boot({
      blueprintYaml: MINIMAL_YAML,
      grammarYaml: GRAMMAR_YAML,
      handlers: { echo: async (input) => input },
    });

    expect(app.engine).toBeDefined();
    expect(app.grammar).toBeDefined();
    expect(app.dataLayer).toBeDefined();
    expect(app.registry).toBeDefined();
  });

  it('injects data and processes through the flow', async () => {
    const app = await boot({
      blueprintYaml: MINIMAL_YAML,
      grammarYaml: GRAMMAR_YAML,
      handlers: {
        echo: async (input) => {
          const num = typeof input === 'number' ? input : input.value ?? input;
          return (typeof num === 'number' ? num : 0) * 2;
        },
      },
    });

    app.setFlow('Main');

    const events: any[] = [];
    app.onEvent(e => events.push(e));

    await app.inject('tap', 5);

    const processed = events.filter(e => e.type === 'node-processed');
    const fnEvent = processed.find(e => e.nodeId === 'process');
    expect(fnEvent?.payload).toBe(10);
  });

  it('reads data from stores', async () => {
    const yaml = `
app:
  name: Data Test
  description: Test
fusion:
  pool:
    - id: tap
      type: input
      does: Tap
    - id: save
      type: function
      does: Save data
      handler: save-it
    - id: items
      type: data
      does: Items store
  flows:
    - name: Save
      does: Save flow
      connections:
        - from: tap
          to: save
          carries: item
        - from: save
          to: items
          carries: data
`;
    const app = await boot({
      blueprintYaml: yaml,
      grammarYaml: GRAMMAR_YAML,
      handlers: {
        'save-it': async (input) => ({ id: '1', value: input }),
      },
    });

    app.setFlow('Save');
    await app.inject('tap', 'hello');

    const items = app.read('items');
    expect(items).toHaveLength(1);
    expect(items[0].value).toBe('hello');
  });

  it('receives grammar events', async () => {
    const yaml = `
app:
  name: Event Test
  description: Test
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
      does: Items
  flows:
    - name: Save
      does: Save flow
      connections:
        - from: tap
          to: save
          carries: x
        - from: save
          to: items
          carries: y
`;
    const app = await boot({
      blueprintYaml: yaml,
      grammarYaml: GRAMMAR_YAML,
      handlers: { 'save-it': async (input) => ({ id: '1', v: input }) },
    });

    app.setFlow('Save');

    const grammarEvents: any[] = [];
    app.onGrammarEvent(e => grammarEvents.push(e));

    await app.inject('tap', 'data');

    expect(grammarEvents.some(e => e.type === 'data-written')).toBe(true);
  });

  it('rejects invalid blueprint', async () => {
    const badYaml = `
app:
  name: Bad
  description: Bad
fusion:
  pool:
    - id: tap
      type: input
      does: Tap
  flows:
    - name: bad
      does: bad
      connections:
        - from: tap
          to: nonexistent
          carries: x
`;
    await expect(boot({ blueprintYaml: badYaml, grammarYaml: GRAMMAR_YAML })).rejects.toThrow();
  });
});
