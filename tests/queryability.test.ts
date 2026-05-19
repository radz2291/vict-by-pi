import { describe, it, expect } from 'vitest';
import { boot } from '../src/runtime.js';
import { createAppFlowEntry } from '@vict/app-flow';

const GRAMMAR_YAML = `
grammar:
  name: test-app
  types:
    - name: input
      description: Entry point
      connectsTo: [function]
      properties:
        - name: kind
          description: Input kind
      processor: input
    - name: function
      description: Transforms data
      connectsTo: [function, output, data]
      properties:
        - name: handler
          description: Handler name
      processor: function
    - name: output
      description: Output
      connectsTo: []
      properties: []
      processor: output
    - name: data
      description: Data store
      connectsTo: [function]
      properties:
        - name: structure
          description: Store structure
      processor: data
  effects:
    - name: auth
      phase: pre
    - name: logging
      phase: post
`;

const BLUEPRINT_YAML = `
app:
  name: test-app
  description: Test app

grammar: test-app

fusion:
  pool:
    - id: msg-input
      type: input
      does: Message input
      kind: text

    - id: save-msg
      type: function
      does: Save message to store
      handler: saveMessage

    - id: messages
      type: data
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

const handlers = {
  saveMessage: async (input: any, ctx: any) => {
    ctx.dataLayer.write('messages', input);
    return input;
  },
};

// ── Helper ──────────────────────────────────────────────────

function bootApp() {
  const entry = createAppFlowEntry({
    grammarYaml: GRAMMAR_YAML,
    blueprintYaml: BLUEPRINT_YAML,
    handlers,
  });
  return boot({ grammarInstance: entry.grammarInstance, parsedBlueprint: entry.parsedBlueprint, checkParser: entry.checkParser });
}

// ── DESCRIBE ─────────────────────────────────────────────────

describe('describe()', () => {
  it('returns grammar schema from engine', async () => {
    const app = await bootApp();

    const schema = app.describe();

    expect(schema.id).toBe('test-app');
    expect(schema.types).toContain('input');
    expect(schema.types).toContain('function');
    expect(schema.types).toContain('data');
    expect(schema.validConnections.length).toBeGreaterThan(0);
  });
});

// ── EXECUTE ──────────────────────────────────────────────────

describe('execute()', () => {
  it('returns success for a valid flow', async () => {
    const app = await bootApp();
    app.setFlow('send-message');

    const result = await app.execute('msg-input', { text: 'Hello' });

    expect(result.success).toBe(true);
    expect(result.duration).toBeGreaterThanOrEqual(0);
  });

  it('returns events collected during execution', async () => {
    const app = await bootApp();
    app.setFlow('send-message');

    const result = await app.execute('msg-input', { text: 'Hello' });

    expect(result.events.length).toBeGreaterThan(0);
    expect(result.events.some(e => e.event.type === 'node-processed')).toBe(true);
  });

  it('returns errors when node not found', async () => {
    const app = await bootApp();
    app.setFlow('send-message');

    const result = await app.execute('nonexistent', {});

    expect(result.success).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it('returns duration > 0', async () => {
    const app = await bootApp();
    app.setFlow('send-message');

    const result = await app.execute('msg-input', { text: 'Hello' });

    expect(result.duration).toBeGreaterThanOrEqual(0);
  });
});

// ── INSPECT ──────────────────────────────────────────────────

describe('inspect()', () => {
  it('returns grammar schema', async () => {
    const app = await bootApp();

    const inspection = app.inspect();

    expect(inspection.grammar.id).toBe('test-app');
    expect(inspection.grammar.types).toContain('input');
  });

  it('returns pieces from grammar', async () => {
    const app = await bootApp();

    const inspection = app.inspect();

    expect(inspection.pieces.length).toBe(3);
    expect(inspection.pieces.map(p => p.id)).toContain('msg-input');
    expect(inspection.pieces.map(p => p.id)).toContain('save-msg');
    expect(inspection.pieces.map(p => p.id)).toContain('messages');
  });

  it('returns flows from grammar', async () => {
    const app = await bootApp();

    const inspection = app.inspect();

    expect(inspection.flows.length).toBe(1);
    expect(inspection.flows[0].name).toBe('send-message');
    expect(inspection.flows[0].connectionCount).toBe(2);
  });

  it('returns dataStores from data layer snapshot', async () => {
    const app = await bootApp();
    app.setFlow('send-message');

    await app.execute('msg-input', { text: 'Hello' });

    const inspection = app.inspect();

    expect(inspection.dataStores).toBeDefined();
    expect(inspection.dataStores['messages']).toBeDefined();
    expect(inspection.dataStores['messages'].length).toBeGreaterThanOrEqual(1);
  });

  it('returns eventLog from engine', async () => {
    const app = await bootApp();
    app.setFlow('send-message');

    await app.execute('msg-input', { text: 'Hello' });

    const inspection = app.inspect();

    expect(inspection.eventLog.length).toBeGreaterThan(0);
  });
});

// ── CHECK ────────────────────────────────────────────────────

describe('check()', () => {
  it('throws when checkParser not provided', async () => {
    const entry = createAppFlowEntry({
      grammarYaml: GRAMMAR_YAML,
      blueprintYaml: BLUEPRINT_YAML,
      handlers,
    });
    const app = await boot({ grammarInstance: entry.grammarInstance, parsedBlueprint: entry.parsedBlueprint });

    expect(() => app.check('any yaml')).toThrow('checkParser');
  });

  it('validates blueprint when checkParser provided', async () => {
    const app = await bootApp();

    const proposedYaml = `
app:
  name: proposed
  description: Proposed

grammar: test-app

fusion:
  pool:
    - id: new-input
      type: input
      does: New input
      kind: text
  flows: []
`;

    const result = app.check(proposedYaml);
    expect(result.success).toBe(true);
  });
});

// ── EVENT LOGS ───────────────────────────────────────────────

describe('getEngineLog() / clearLogs()', () => {
  it('returns engine event log', async () => {
    const app = await bootApp();
    app.setFlow('send-message');

    await app.inject('msg-input', { text: 'Hello' });

    const log = app.getEngineLog();
    expect(log.length).toBeGreaterThan(0);
  });

  it('clears logs', async () => {
    const app = await bootApp();
    app.setFlow('send-message');

    await app.inject('msg-input', { text: 'Hello' });
    expect(app.getEngineLog().length).toBeGreaterThan(0);

    app.clearLogs();
    expect(app.getEngineLog()).toEqual([]);
  });
});
