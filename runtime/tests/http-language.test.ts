// ============================================================
// HTTP LANGUAGE TEST — /language surface endpoints
// ============================================================
//
// Tests GET /language, GET /language/:id, POST /language/validate

import { describe, it, expect, afterEach } from 'vitest';
import { serve } from '../src/http.js';
import { boot } from '../src/boot.js';
import { createTestEntry } from './helpers.js';
import { toServable } from '../src/app-instance.js';
import { LanguageStore } from '../src/language-store.js';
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
      description: Output endpoint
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
  contracts:
    - name: query
      fields:
        - name: text
          type: string
          required: true
  behaviors:
    - name: map
      description: Map input to output
  guide:
    rules:
      - Always connect source to function
    procedures:
      build:
        steps:
          - Add a source
          - Add a function
`;

const BLUEPRINT_YAML = `
pieces:
  - id: msg-input
    type: source
    does: Message input
    kind: text

  - id: save-msg
    type: function
    does: Save message
    handler: saveMessage

  - id: output
    type: sink
    does: Output

flows:
  - name: send-message
    does: Send a message
    connections:
      - { from: msg-input, to: save-msg, carries: text }
      - { from: save-msg, to: output, carries: data }
`;

const handlers = {
  saveMessage: async (input: any, ctx: any) => input,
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

  // Create language store and register the grammar
  const languageStore = new LanguageStore();
  const { parseGrammar } = await import('@vict/grammar');
  const parsedGrammar = parseGrammar(GRAMMAR_YAML);
  languageStore.register(parsedGrammar);

  const servable = toServable(app, undefined, languageStore);
  server = await serve(servable, { port: 0 });
  return { url: server.url, app };
}

async function get(url: string): Promise<{ status: number; body: any }> {
  const res = await fetch(url);
  return { status: res.status, body: await res.json() };
}

async function post(url: string, body: any): Promise<{ status: number; body: any }> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

// ── GET /language ───────────────────────────────────────────

describe('HTTP — GET /language', () => {
  it('returns list of loaded languages', async () => {
    const { url } = await setupApp();
    const { status, body } = await get(`${url}/language`);

    expect(status).toBe(200);
    expect(body.languages).toBeDefined();
    expect(body.languages).toHaveLength(1);
    expect(body.languages[0].id).toBe('test-app');
    expect(body.languages[0].typeCount).toBe(4);
    expect(body.languages[0].types).toContain('source');
    expect(body.languages[0].types).toContain('function');
    expect(body.languages[0].types).toContain('sink');
    expect(body.languages[0].types).toContain('store');
    expect(body.languages[0].contractCount).toBe(1);
    expect(body.languages[0].behaviorCount).toBe(1);
    expect(body.languages[0].effectCount).toBe(0);
  });

  it('returns error when language surface not supported', async () => {
    const entry = createTestEntry({ grammarYaml: GRAMMAR_YAML, blueprintYaml: BLUEPRINT_YAML, handlers });
    const app = await boot({ grammar: entry.grammar, parsedBlueprint: entry.parsedBlueprint, checkParser: entry.checkParser });
    // No language store → languages not supported
    const servable = toServable(app);
    server = await serve(servable, { port: 0 });

    const { status, body } = await get(`${server!.url}/language`);
    expect(body.error).toContain('languages not supported');
  });
});

// ── GET /language/:id ───────────────────────────────────────

describe('HTTP — GET /language/:id', () => {
  it('returns full detail for a known language', async () => {
    const { url } = await setupApp();
    const { status, body } = await get(`${url}/language/test-app`);

    expect(status).toBe(200);
    expect(body.id).toBe('test-app');
    expect(body.types).toHaveLength(4);
    expect(body.types[0].name).toBe('source');
    expect(body.types[0].description).toBe('Entry point');
    expect(body.types[0].connectsTo).toEqual(['function']);
    expect(body.validConnections.length).toBeGreaterThan(0);
    expect(body.contracts).toHaveLength(1);
    expect(body.contracts[0].name).toBe('query');
    expect(body.behaviors).toHaveLength(1);
    expect(body.behaviors[0].name).toBe('map');
    expect(body.guide).toBeDefined();
    expect(body.guide.rules).toContain('Always connect source to function');
  });

  it('returns 404 for unknown language', async () => {
    const { url } = await setupApp();
    const { status, body } = await get(`${url}/language/nonexistent`);

    expect(status).toBe(404);
    expect(body.error).toContain('Language not found: nonexistent');
  });
});

// ── POST /language/validate ─────────────────────────────────

describe('HTTP — POST /language/validate', () => {
  it('validates a correct grammar.yaml', async () => {
    const { url } = await setupApp();
    const { status, body } = await post(`${url}/language/validate`, {
      yaml: `
grammar:
  name: test-lang
  types:
    - name: input
      description: Input type
      connectsTo: [output]
    - name: output
      description: Output type
      connectsTo: []
`,
    });

    expect(status).toBe(200);
    expect(body.valid).toBe(true);
    expect(body.types).toEqual(['input', 'output']);
    expect(body.errors).toEqual([]);
  });

  it('rejects invalid YAML', async () => {
    const { url } = await setupApp();
    const { status, body } = await post(`${url}/language/validate`, {
      yaml: 'not: valid: yaml: {{{',
    });

    expect(status).toBe(200);
    expect(body.valid).toBe(false);
    expect(body.errors.length).toBeGreaterThan(0);
    expect(body.types).toEqual([]);
  });

  it('rejects YAML missing top-level grammar key', async () => {
    const { url } = await setupApp();
    const { status, body } = await post(`${url}/language/validate`, {
      yaml: 'something: else',
    });

    expect(status).toBe(200);
    expect(body.valid).toBe(false);
    expect(body.errors[0].message).toContain('missing top-level "grammar" key');
  });

  it('detects type name collisions with loaded languages', async () => {
    const { url } = await setupApp();
    const { status, body } = await post(`${url}/language/validate`, {
      yaml: `
grammar:
  name: other-lang
  types:
    - name: source
      description: My source
      connectsTo: []
    - name: my-type
      description: My type
      connectsTo: []
`,
    });

    expect(status).toBe(200);
    expect(body.valid).toBe(true);
    expect(body.warnings.length).toBeGreaterThan(0);
    const collision = body.warnings.find((w: any) => w.type === 'collision');
    expect(collision).toBeDefined();
    expect(collision.existingLanguage).toBe('test-app');
    expect(collision.message).toContain('source');
  });

  it('rejects grammar with no types', async () => {
    const { url } = await setupApp();
    const { status, body } = await post(`${url}/language/validate`, {
      yaml: `
grammar:
  name: empty-lang
  types: []
`,
    });

    expect(status).toBe(200);
    expect(body.valid).toBe(false);
    expect(body.errors.some((e: any) => e.message.includes('at least one type'))).toBe(true);
  });

  it('detects connectsTo referencing non-existent type', async () => {
    const { url } = await setupApp();
    const { status, body } = await post(`${url}/language/validate`, {
      yaml: `
grammar:
  name: bad-lang
  types:
    - name: input
      description: Input
      connectsTo: [nonexistent]
`,
    });

    expect(status).toBe(200);
    expect(body.valid).toBe(false);
    expect(body.errors.some((e: any) => e.message.includes("connectsTo 'nonexistent'"))).toBe(true);
  });

  it('returns error when missing yaml field', async () => {
    const { url } = await setupApp();
    const { status, body } = await post(`${url}/language/validate`, {});

    expect(body.error).toContain('Missing required field: yaml');
  });
});
