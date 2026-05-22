// ============================================================
// RUNTIME TEST — boot() and AppInstance
// ============================================================

import { describe, it, expect } from 'vitest';
import { boot } from '../src/boot.js';
import { createTestEntry } from './helpers.js';

// ── Minimal grammar for testing ─────────────────────────────

const GRAMMAR_YAML = `
grammar:
  name: test-grammar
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

// ── Minimal blueprint (v4-B flat format) ─────────────────────

const MINIMAL_YAML = `
pieces:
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
      - { from: tap, to: process, carries: input }
      - { from: process, to: display, carries: result }
`;

// ── Helper ──────────────────────────────────────────────────

function bootApp(handlers: Record<string, any> = {}) {
  const entry = createTestEntry({
    grammarYaml: GRAMMAR_YAML,
    blueprintYaml: MINIMAL_YAML,
    handlers,
  });
  return boot({ grammar: entry.grammar, parsedBlueprint: entry.parsedBlueprint, checkParser: entry.checkParser });
}

describe('Runtime boot()', () => {
  it('boots a minimal app from YAML', async () => {
    const app = await bootApp({ echo: async (input) => input });

    expect(app.engine).toBeDefined();
    expect(app.grammar).toBeDefined();
  });

  it('injects data and processes through the flow', async () => {
    const app = await bootApp({
      echo: async (input) => {
        const num = typeof input === 'number' ? input : input.value ?? input;
        return (typeof num === 'number' ? num : 0) * 2;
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
pieces:
  - id: tap
    type: source
    does: Tap
  - id: save
    type: function
    does: Save data
    handler: save-it
  - id: items
    type: store
    does: Items store
flows:
  - name: Save
    does: Save flow
    connections:
      - { from: tap, to: save, carries: item }
      - { from: save, to: items, carries: data }
`;
    const entry = createTestEntry({
      grammarYaml: GRAMMAR_YAML,
      blueprintYaml: yaml,
      handlers: {
        'save-it': async (input) => ({ id: '1', value: input }),
      },
    });
    const app = await boot({ grammar: entry.grammar, parsedBlueprint: entry.parsedBlueprint, checkParser: entry.checkParser });

    app.setFlow('Save');
    await app.inject('tap', 'hello');

    const items = app.read('items');
    expect(items).toHaveLength(1);
    expect(items[0].value).toBe('hello');
  });

  it('receives grammar events', async () => {
    const yaml = `
pieces:
  - id: tap
    type: source
    does: Tap
  - id: save
    type: function
    does: Save
    handler: save-it
  - id: items
    type: store
    does: Items
flows:
  - name: Save
    does: Save flow
    connections:
      - { from: tap, to: save, carries: x }
      - { from: save, to: items, carries: y }
`;
    const entry = createTestEntry({
      grammarYaml: GRAMMAR_YAML,
      blueprintYaml: yaml,
      handlers: { 'save-it': async (input) => ({ id: '1', v: input }) },
    });
    const app = await boot({ grammar: entry.grammar, parsedBlueprint: entry.parsedBlueprint, checkParser: entry.checkParser });

    app.setFlow('Save');

    const grammarEvents: any[] = [];
    app.onGrammarEvent(e => grammarEvents.push(e));

    await app.inject('tap', 'data');

    expect(grammarEvents.some(e => e.type === 'data-written')).toBe(true);
  });

  it('rejects invalid blueprint', async () => {
    const badYaml = `
pieces:
  - id: tap
    type: source
    does: Tap
flows:
  - name: bad
    does: bad
    connections:
      - { from: tap, to: nonexistent, carries: x }
`;
    // parseBlueprint will throw for bad references
    expect(() => createTestEntry({
      grammarYaml: GRAMMAR_YAML,
      blueprintYaml: badYaml,
    })).toThrow();
  });

  // ── Live Edit Sync Integration ──────────────────────────────

  it('live-edited store piece receives data after syncPieces', async () => {
    const yaml = `
pieces:
  - id: tap
    type: source
    does: Tap
  - id: process
    type: function
    does: Process
    handler: echo
flows:
  - name: main
    does: Main flow
    connections:
      - { from: tap, to: process, carries: data }
`;
    const entry = createTestEntry({
      grammarYaml: GRAMMAR_YAML,
      blueprintYaml: yaml,
      handlers: { echo: async (input) => input },
    });
    const app = await boot({ grammar: entry.grammar, parsedBlueprint: entry.parsedBlueprint, checkParser: entry.checkParser });

    // Add store + wire via /edit
    const result = app.edit({
      add: [
        { id: 'my-store', type: 'store', properties: { does: 'Store data' } },
        { id: 'main:process->my-store:1', from: 'process', to: 'my-store', properties: { carries: 'data' }, scope: 'main' },
      ],
      remove: [],
    });

    expect(result.applied).toBe(true);

    // The store should now be processable (syncPieces called by edit)
    const exec = await app.execute('tap', { value: 42 });
    expect(exec.success).toBe(true);

    // Verify the store has data
    const stored = app.read('my-store');
    expect(stored.length).toBeGreaterThanOrEqual(1);
    expect(stored[0].value).toBe(42);
  });
});