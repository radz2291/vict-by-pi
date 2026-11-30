// ============================================================
// HTTP TEST — Runtime HTTP server (absorbed from gateway)
// ============================================================
//
// Tests the full HTTP surface:
// - Legacy gateway endpoints (backward compat)
// - New v4-B endpoints (grammar, state, graph, edit, test, trace)

import { describe, it, expect, afterEach } from 'vitest';
import { serve } from '../src/http.js';
import { boot } from '../src/boot.js';
import { createTestEntry } from './helpers.js';
import { toServable } from '../src/app-instance.js';
import type { HttpInstance, AppInstance } from '../src/types.js';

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
  effects: []
`;

const BLUEPRINT_YAML = `
pieces:
  - id: msg-input
    type: source
    does: Message input
    kind: text

  - id: save-msg
    type: function
    does: Save message to store
    handler: saveMessage

  - id: messages
    type: store
    does: Message store
    structure: list

flows:
  - name: send-message
    does: Send a message
    connections:
      - { from: msg-input, to: save-msg, carries: text }
      - { from: save-msg, to: messages, carries: data }
`;

const handlers = {
  saveMessage: async (input: any, ctx: any) => {
    ctx.stateManager.write('messages', input);
    return input;
  },
};

// ── Helpers ─────────────────────────────────────────────────

let server: HttpInstance | null = null;

afterEach(() => {
  if (server) {
    server.close();
    server = null;
  }
});

async function setupApp(): Promise<{ url: string; app: AppInstance }> {
  const entry = createTestEntry({ grammarYaml: GRAMMAR_YAML, blueprintYaml: BLUEPRINT_YAML, handlers });
  const app = await boot({ grammar: entry.grammar, parsedBlueprint: entry.parsedBlueprint, checkParser: entry.checkParser });
  app.setFlow('send-message');
  const servable = toServable(app);
  server = await serve(servable, { port: 0 });
  return { url: server.url, app };
}

async function get(url: string): Promise<any> {
  const res = await fetch(url);
  return res.json();
}

async function post(url: string, body: any): Promise<any> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return res.json();
}

async function del(url: string): Promise<any> {
  const res = await fetch(url, { method: 'DELETE' });
  return res.json();
}

// ── Legacy Gateway Tests ────────────────────────────────────

describe('HTTP — legacy gateway endpoints', () => {
  it('GET /describe returns GrammarSchema', async () => {
    const { url } = await setupApp();
    const result = await get(`${url}/describe`);

    expect(result.id).toBe('test-app');
    expect(result.types).toContain('source');
    expect(result.types).toContain('function');
    expect(result.validConnections.length).toBeGreaterThan(0);
  });

  it('GET /inspect returns InspectionResult', async () => {
    const { url } = await setupApp();
    const result = await get(`${url}/inspect`);

    expect(result.grammar).toBeDefined();
    expect(result.grammar.id).toBe('test-app');
    expect(result.pieces).toBeDefined();
    expect(result.flows).toBeDefined();
    expect(result.dataStores).toBeDefined();
  });

  it('GET /event-log returns LoggedEvent[]', async () => {
    const { url } = await setupApp();
    const result = await get(`${url}/event-log`);

    expect(Array.isArray(result)).toBe(true);
  });

  it('DELETE /event-log returns { ok: true }', async () => {
    const { url } = await setupApp();
    const result = await del(`${url}/event-log`);

    expect(result.ok).toBe(true);

    const log = await get(`${url}/event-log`);
    expect(log).toEqual([]);
  });

  it('POST /execute returns ExecutionResult', async () => {
    const { url } = await setupApp();
    const result = await post(`${url}/execute`, {
      nodeId: 'msg-input',
      payload: { text: 'Hello' },
    });

    expect(result.success).toBe(true);
    expect(result.events.length).toBeGreaterThan(0);
    expect(result.duration).toBeGreaterThanOrEqual(0);
  });

  it('POST /check returns LoadResult', async () => {
    const { url } = await setupApp();
    const result = await post(`${url}/check`, {
      yaml: `
pieces:
  - id: new-input
    type: source
    does: New input
    kind: text
flows: []
`,
    });

    expect(result.success).toBe(true);
    expect(result.nodeCount).toBe(1);
  });

  it('unknown route returns error', async () => {
    const { url } = await setupApp();
    const result = await get(`${url}/unknown`);

    expect(result.error).toContain('Unknown route');
  });

  it('POST /execute returns error for missing nodeId', async () => {
    const { url } = await setupApp();
    const result = await post(`${url}/execute`, { payload: {} });

    expect(result.error).toContain('nodeId');
  });

  it('POST /check returns error when app does not support check', async () => {
    const entry = createTestEntry({ grammarYaml: GRAMMAR_YAML, blueprintYaml: BLUEPRINT_YAML, handlers });
    const app = await boot({ grammar: entry.grammar, parsedBlueprint: entry.parsedBlueprint });
    const servable = toServable(app);
    server = await serve(servable, { port: 0 });

    const result = await post(`${server.url}/check`, { yaml: 'anything' });

    expect(result.error).toContain('check');
  });
});

// ── New v4-B Endpoints ─────────────────────────────────────

describe('HTTP — v4-B endpoints', () => {
  it('GET /grammar returns merged grammar (same as /describe)', async () => {
    const { url } = await setupApp();
    const result = await get(`${url}/grammar`);

    expect(result.id).toBe('test-app');
    expect(result.types).toContain('source');
  });

  it('GET /state returns same as /inspect', async () => {
    const { url } = await setupApp();
    const result = await get(`${url}/state`);

    expect(result.grammar).toBeDefined();
    expect(result.pieces).toBeDefined();
    expect(result.flows).toBeDefined();
  });

  it('GET /graph returns live graph YAML', async () => {
    const { url } = await setupApp();
    const result = await get(`${url}/graph`);

    expect(result.yaml).toBeDefined();
    expect(result.yaml).toContain('pieces:');
    expect(result.yaml).toContain('msg-input');
    expect(result.yaml).toContain('save-msg');
  });

  it('POST /edit applies valid batch', async () => {
    const { url } = await setupApp();

    const result = await post(`${url}/edit`, {
      add: [
        { id: 'new-sink', type: 'sink', properties: {} },
      ],
      remove: [],
    });

    expect(result.applied).toBe(true);
    expect(result.changes.added).toContain('new-sink');
  });

  it('POST /edit rejects invalid batch', async () => {
    const { url } = await setupApp();

    const result = await post(`${url}/edit`, {
      add: [
        { id: '', type: 'sink', properties: {} }, // empty ID
      ],
      remove: [],
    });

    expect(result.applied).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it('POST /test/:id runs piece in isolation', async () => {
    const { url } = await setupApp();

    const result = await post(`${url}/test/msg-input`, {
      payload: { text: 'test' },
    });

    expect(result.pieceId).toBe('msg-input');
    expect(result.output).toBeDefined();
    expect(result.sideEffects).toBe('internal-only');
  });

  it('GET /trace/:id follows graph from piece', async () => {
    const { url } = await setupApp();

    const result = await get(`${url}/trace/msg-input`);

    expect(result.pieceId).toBe('msg-input');
    expect(result.nodes.length).toBeGreaterThan(0);
    expect(result.edges.length).toBeGreaterThan(0);
    // Should trace to save-msg and messages
    expect(result.nodes.some((n: any) => n.id === 'save-msg')).toBe(true);
  });

  it('GET /trace/:id returns error for non-existent piece', async () => {
    const { url } = await setupApp();

    const result = await get(`${url}/trace/nonexistent-piece`);

    expect(result.pieceId).toBe('nonexistent-piece');
    expect(result.nodes).toEqual([]);
    expect(result.edges).toEqual([]);
    expect(result.error).toContain('Piece not found');
  });

  it('GET /trace/:id includes incoming edges for traced piece', async () => {
    const { url } = await setupApp();

    // save-msg has an incoming edge from msg-input
    const result = await get(`${url}/trace/save-msg`);

    expect(result.pieceId).toBe('save-msg');
    const incoming = result.edges.filter((e: any) => e.to === 'save-msg');
    expect(incoming.length).toBe(1);
    expect(incoming[0].from).toBe('msg-input');
  });

  it('CORS headers are set', async () => {
    const { url } = await setupApp();
    const res = await fetch(`${url}/describe`);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
  });
});

describe('HTTP — /layout endpoint', () => {
  it('GET /layout returns empty screens for app without layout', async () => {
    const { url } = await setupApp();
    const res = await fetch(`${url}/layout`);
    expect(res.ok).toBe(true);
    const data = await res.json();
    expect(data).toHaveProperty('screens');
    expect(data.screens).toEqual([]); // No layout grammar loaded
  });
});
