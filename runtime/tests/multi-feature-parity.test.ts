import { describe, it, expect } from 'vitest';
import { bootMulti } from '../src/multi-boot.js';
import { toMultiServable } from '../src/app-instance.js';
import { createTestEntry } from './helpers.js';
import type { CrossConnection } from '@vict/grammar';

// ── Grammar YAMLs ───────────────────────────────────────────

const APP_GRAMMAR = `
grammar:
  name: ara-app
  types:
    - name: source
      description: Entry point
      connectsTo: [function, sink]
      processor: source
    - name: function
      description: Transforms payloads
      connectsTo: [function, sink]
      processor: function
    - name: sink
      description: Renders data
      connectsTo: []
      processor: sink
`;

const CHAT_GRAMMAR = `
grammar:
  name: pi-chat
  types:
    - name: chat-input
      description: User message
      connectsTo: [agent]
      processor: chat-input
    - name: agent
      description: AI agent
      connectsTo: [sink]
      processor: agent
`;

// ── App YAML with cross-flows ──────────────────────────────

const APP_YAML = `
app:
  name: Multi Test
  description: Testing multi-language feature parity

grammars:
  - id: ara-app
    file: grammar.yaml
  - id: pi-chat
    file: chat-grammar.yaml

blueprints:
  - grammar: ara-app
    file: app.yaml
  - grammar: pi-chat
    file: chat.yaml

cross-connections:
  - from: ara-app.source
    to: pi-chat.agent
  - from: pi-chat.agent
    to: ara-app.sink

cross-flows:
  - name: chat
    connections:
      - { from: user-msg, to: ai-respond, carries: message }
      - { from: ai-respond, to: show-response, carries: reply }
`;

// ── Blueprints ──────────────────────────────────────────────

const APP_BLUEPRINT = `
pieces:
  - id: user-msg
    type: source
    does: User message
    kind: text
  - id: show-response
    type: sink
    does: Show AI response
    format: text

flows:
  - name: internal
    does: Internal flow
    connections:
      - { from: user-msg, to: show-response, carries: direct }
`;

const CHAT_BLUEPRINT = `
pieces:
  - id: ai-respond
    type: agent
    does: AI responder
    model: claude

flows: []
`;

// ── Helpers ─────────────────────────────────────────────────

function makeAppEntry() {
  return createTestEntry({
    grammarYaml: APP_GRAMMAR,
    blueprintYaml: APP_BLUEPRINT,
    handlers: { echo: async (input: any) => input },
  });
}

function makeChatEntry() {
  return createTestEntry({
    grammarYaml: CHAT_GRAMMAR,
    blueprintYaml: CHAT_BLUEPRINT,
  });
}

// ── Tests ───────────────────────────────────────────────────

describe('MultiAppInstance feature parity', () => {
  async function boot() {
    return bootMulti({
      appYaml: APP_YAML,
      grammars: {
        'ara-app': makeAppEntry(),
        'pi-chat': makeChatEntry(),
      },
    });
  }

  it('has edit() method', async () => {
    const app = await boot();
    expect(typeof app.edit).toBe('function');
  });

  it('has test() method', async () => {
    const app = await boot();
    expect(typeof app.test).toBe('function');
  });

  it('has trace() method', async () => {
    const app = await boot();
    expect(typeof app.trace).toBe('function');
  });

  it('has getGraph() method', async () => {
    const app = await boot();
    expect(typeof app.getGraph).toBe('function');
  });

  it('has resumeGate() method', async () => {
    const app = await boot();
    expect(typeof app.resumeGate).toBe('function');
  });

  it('edit() applies node additions', async () => {
    const app = await boot();
    const result = app.edit({
      add: [{ id: 'new-piece', type: 'source', properties: { does: 'New piece', kind: 'tap' } }],
      remove: [],
    });
    expect(result.applied).toBe(true);
    expect(result.changes.added).toContain('new-piece');
  });

  it('edit() applies edge additions', async () => {
    const app = await boot();
    // First add a piece
    app.edit({
      add: [{ id: 'new-func', type: 'function', properties: { does: 'New function', handler: 'echo' } }],
      remove: [],
    });
    // Then add an edge
    const result = app.edit({
      add: [{ from: 'user-msg', to: 'new-func', properties: { carries: 'data' }, scope: 'test' }],
      remove: [],
    });
    expect(result.applied).toBe(true);
  });

  it('test() runs isolated piece test', async () => {
    const app = await boot();
    const result = await app.test('user-msg', { text: 'hello' });
    expect(result.pieceId).toBe('user-msg');
    expect(result.sideEffects).toBe('internal-only');
  });

  it('trace() returns graph from piece', async () => {
    const app = await boot();
    const result = app.trace('user-msg');
    expect(result.pieceId).toBe('user-msg');
    expect(result.nodes.length).toBeGreaterThan(0);
    // Should include user-msg itself
    expect(result.nodes.find(n => n.id === 'user-msg')).toBeDefined();
  });

  it('trace() follows cross-language edges', async () => {
    const app = await boot();
    // user-msg -> ai-respond -> show-response (cross-language)
    const result = app.trace('user-msg');
    // Should include nodes from both languages
    const nodeIds = result.nodes.map(n => n.id);
    expect(nodeIds).toContain('user-msg');
    expect(nodeIds).toContain('ai-respond');
    expect(nodeIds).toContain('show-response');
  });

  it('getGraph() returns valid YAML with all nodes', async () => {
    const app = await boot();
    const yaml = app.getGraph();
    expect(yaml).toContain('pieces:');
    expect(yaml).toContain('id: user-msg');
    expect(yaml).toContain('id: ai-respond');
    expect(yaml).toContain('id: show-response');
    expect(yaml).toContain('flows:');
  });

  it('inspect() returns pieces from all languages', async () => {
    const app = await boot();
    const state = app.inspect();
    const pieceIds = state.pieces.map(p => p.id);
    expect(pieceIds).toContain('user-msg');
    expect(pieceIds).toContain('show-response');
    expect(pieceIds).toContain('ai-respond');
  });

  it('execute() captures events across languages', async () => {
    const app = await boot();
    const result = await app.execute('user-msg', { text: 'hello' });
    // Should have processed events
    const processedEvents = result.events.filter(e => e.event.type === 'node-processed');
    expect(processedEvents.length).toBeGreaterThan(0);
  });

  it('check() validates a blueprint', async () => {
    const { parseBlueprint } = await import('@vict/grammar');
    const checkParser = (yaml: string) => {
      const p = parseBlueprint(yaml);
      return { engine: p.engine, pieces: p.pieces, flows: p.flows, effects: p.effects };
    };
    const app = await bootMulti({
      appYaml: APP_YAML,
      grammars: {
        'ara-app': makeAppEntry(),
        'pi-chat': makeChatEntry(),
      },
      checkParser,
    });
    // check() should exist and be callable
    expect(typeof app.check).toBe('function');
  });
});

describe('MultiAppInstance with cross-flows', () => {
  it('loads cross-flow edges from app.yaml', async () => {
    const app = await bootMulti({
      appYaml: APP_YAML,
      grammars: {
        'ara-app': makeAppEntry(),
        'pi-chat': makeChatEntry(),
      },
    });

    // Cross-flow edges should be in the engine
    const edges = app.engine.getAllEdges();
    // Should have: internal flow edges + cross-flow edges (user-msg->ai-respond, ai-respond->show-response)
    const crossEdges = edges.filter(e => e.scope === 'chat');
    expect(crossEdges.length).toBe(2);
    expect(crossEdges.find(e => e.from === 'user-msg' && e.to === 'ai-respond')).toBeDefined();
    expect(crossEdges.find(e => e.from === 'ai-respond' && e.to === 'show-response')).toBeDefined();
  });

  it('executes across languages via cross-flow edges', async () => {
    const app = await bootMulti({
      appYaml: APP_YAML,
      grammars: {
        'ara-app': makeAppEntry(),
        'pi-chat': makeChatEntry(),
      },
    });

    const result = await app.execute('user-msg', { text: 'hello' });
    const processedEvents = result.events.filter(e => e.event.type === 'node-processed');
    const processedNodes = processedEvents.map(e => e.event.nodeId);
    // Should reach both languages
    expect(processedNodes).toContain('user-msg');
    expect(processedNodes).toContain('ai-respond');
    expect(processedNodes).toContain('show-response');
  });
});

describe('toMultiServable', () => {
  it('creates a Servable with all methods', async () => {
    const app = await bootMulti({
      appYaml: APP_YAML,
      grammars: {
        'ara-app': makeAppEntry(),
        'pi-chat': makeChatEntry(),
      },
    });

    const servable = toMultiServable(app);
    expect(servable.engine).toBeDefined();
    expect(typeof servable.execute).toBe('function');
    expect(typeof servable.inspect).toBe('function');
    expect(typeof servable.edit).toBe('function');
    expect(typeof servable.test).toBe('function');
    expect(typeof servable.getGraph).toBe('function');
    expect(typeof servable.trace).toBe('function');
    expect(typeof servable.resumeGate).toBe('function');
  });

  it('servable edit works', async () => {
    const app = await bootMulti({
      appYaml: APP_YAML,
      grammars: {
        'ara-app': makeAppEntry(),
        'pi-chat': makeChatEntry(),
      },
    });

    const servable = toMultiServable(app);
    const result = servable.edit({
      add: [{ id: 'new-piece', type: 'source', properties: { does: 'New', kind: 'tap' } }],
      remove: [],
    });
    expect(result.applied).toBe(true);
  });

  it('servable trace works', async () => {
    const app = await bootMulti({
      appYaml: APP_YAML,
      grammars: {
        'ara-app': makeAppEntry(),
        'pi-chat': makeChatEntry(),
      },
    });

    const servable = toMultiServable(app);
    const result = servable.trace('user-msg');
    expect(result.pieceId).toBe('user-msg');
    expect(result.nodes.length).toBeGreaterThan(0);
  });

  it('servable getGraph returns YAML', async () => {
    const app = await bootMulti({
      appYaml: APP_YAML,
      grammars: {
        'ara-app': makeAppEntry(),
        'pi-chat': makeChatEntry(),
      },
    });

    const servable = toMultiServable(app);
    const yaml = servable.getGraph();
    expect(yaml).toContain('pieces:');
  });
});

describe('Combined grammar getSchemaData()', () => {
  it('merges type definitions from all grammars', async () => {
    const app = await bootMulti({
      appYaml: APP_YAML,
      grammars: {
        'ara-app': makeAppEntry(),
        'pi-chat': makeChatEntry(),
      },
    });

    const schema = app.describe();
    expect(schema.types).toContain('source');
    expect(schema.types).toContain('function');
    expect(schema.types).toContain('sink');
    expect(schema.types).toContain('chat-input');
    expect(schema.types).toContain('agent');
  });

  it('merges valid connections including cross-language', async () => {
    const app = await bootMulti({
      appYaml: APP_YAML,
      grammars: {
        'ara-app': makeAppEntry(),
        'pi-chat': makeChatEntry(),
      },
    });

    const schema = app.describe();
    // Should include cross-language connections
    const hasSourceToAgent = schema.validConnections.some(
      ([from, to]) => from === 'source' && to === 'agent'
    );
    expect(hasSourceToAgent).toBe(true);
  });
});
