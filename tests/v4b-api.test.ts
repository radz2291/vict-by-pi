// ============================================================
// V4-B API TEST — AppInstance live editing, testing, graph
// ============================================================

import { describe, it, expect } from 'vitest';
import { boot } from '../src/boot.js';
import { createAppFlowEntry } from '@vict/app-flow';

const GRAMMAR_YAML = `
grammar:
  name: test-app
  types:
    - name: source
      description: Entry point
      connectsTo: [function]
      properties:
        - name: kind
      processor: source
    - name: function
      description: Transforms data
      connectsTo: [function, sink, store]
      properties:
        - name: handler
      processor: function
    - name: sink
      description: Sink
      connectsTo: []
      properties: []
      processor: sink
    - name: store
      description: Data store
      connectsTo: [function]
      properties:
        - name: structure
      processor: store
`;

const BLUEPRINT_YAML = `
app:
  name: test-app
  description: Test app

grammar: test-app

fusion:
  pool:
    - id: msg-input
      type: source
      does: Message input
      kind: text

    - id: save-msg
      type: function
      does: Save message to store
      handler: echo

    - id: messages
      type: store
      does: Message store
      structure: list

  flows:
    - name: send-message
      does: Send a message
      connections:
        - from: msg-input
          to: save-msg
          carries: text
        - from: save-msg
          to: messages
          carries: data
`;

function bootApp(handlers: Record<string, any> = { echo: async (input: any) => input }) {
  const entry = createAppFlowEntry({
    grammarYaml: GRAMMAR_YAML,
    blueprintYaml: BLUEPRINT_YAML,
    handlers,
  });
  return boot({ grammar: entry.grammar, parsedBlueprint: entry.parsedBlueprint, checkParser: entry.checkParser });
}

// ── edit() ──────────────────────────────────────────────────

describe('AppInstance.edit()', () => {
  it('applies valid batch and returns changes', async () => {
    const app = await bootApp();
    const before = app.engine.nodeCount;

    const result = app.edit({
      add: [
        { id: 'new-sink', type: 'sink', properties: {} },
      ],
      remove: [],
    });

    expect(result.applied).toBe(true);
    expect(result.changes.added).toContain('new-sink');
    expect(app.engine.nodeCount).toBe(before + 1);
  });

  it('rejects invalid batch', async () => {
    const app = await bootApp();

    const result = app.edit({
      add: [
        { id: 'msg-input', type: 'source', properties: {} }, // duplicate
      ],
      remove: [],
    });

    expect(result.applied).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it('state preservation reported correctly', async () => {
    const app = await bootApp();
    app.setFlow('send-message');
    await app.inject('msg-input', { text: 'hello' });

    const result = app.edit({
      add: [{ id: 'extra', type: 'sink', properties: {} }],
      remove: [],
    });

    expect(result.state.storesPreserved).toBe(true);
    // Data should still be there
    const items = app.read('messages');
    expect(items.length).toBeGreaterThan(0);
  });
});

// ── test() ──────────────────────────────────────────────────

describe('AppInstance.test()', () => {
  it('runs piece in isolation', async () => {
    const app = await bootApp();

    const result = await app.test('save-msg', { text: 'hello' });

    expect(result.pieceId).toBe('save-msg');
    expect(result.output).toBeDefined();
    expect(result.sideEffects).toBe(false);
    expect(result.duration).toBeGreaterThanOrEqual(0);
    expect(result.error).toBeUndefined();
  });

  it('no state mutation after test', async () => {
    const app = await bootApp();
    app.setFlow('send-message');

    // Test the save-msg handler
    await app.test('save-msg', { text: 'hello' });

    // No data should have been written to the store
    const items = app.read('messages');
    expect(items).toHaveLength(0);
  });

  it('missing piece returns error', async () => {
    const app = await bootApp();

    const result = await app.test('ghost', {});

    expect(result.error).toContain('not found');
  });

  it('no events emitted during test', async () => {
    const app = await bootApp();
    const events: any[] = [];
    app.onEvent(e => events.push(e));

    await app.test('msg-input', { text: 'hello' });

    expect(events).toHaveLength(0);
  });
});

// ── getGraph() ──────────────────────────────────────────────

describe('AppInstance.getGraph()', () => {
  it('returns YAML with all nodes', async () => {
    const app = await bootApp();

    const yaml = app.getGraph();

    expect(yaml).toContain('pieces:');
    expect(yaml).toContain('msg-input');
    expect(yaml).toContain('save-msg');
    expect(yaml).toContain('messages');
  });

  it('returns YAML with edges', async () => {
    const app = await bootApp();

    const yaml = app.getGraph();

    expect(yaml).toContain('wires:');
    expect(yaml).toContain('from: msg-input');
    expect(yaml).toContain('to: save-msg');
  });

  it('reflects live edits', async () => {
    const app = await bootApp();

    app.edit({
      add: [{ id: 'new-piece', type: 'sink', properties: {} }],
      remove: [],
    });

    const yaml = app.getGraph();
    expect(yaml).toContain('new-piece');
  });
});
