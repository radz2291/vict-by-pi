// ============================================================
// Phase 15C — Multi-Language Completion Tests
// ============================================================
//
// Tests for all gaps identified in the 15B evaluation:
// 1. Pass-through processor forwards edges
// 2. Pieces show language affiliation
// 3. Combined editor validates edge additions
// 4. Language validation catches duplicate types and missing names
// 5. Brief shows all types from all languages
// 6. Cross-language execution flows end-to-end

import { describe, it, expect } from 'vitest';
import { bootMulti } from '../src/multi-boot.js';
import { toMultiServable, toServable } from '../src/app-instance.js';
import { createTestEntry } from './helpers.js';
import { LanguageStore } from '../src/language-store.js';
import { boot } from '../src/boot.js';
import { serve } from '../src/http.js';
import { Operator } from '../../agent/src/operator.js';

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
      connectsTo: [chat-store]
      processor: agent
    - name: chat-store
      description: Chat history
      connectsTo: []
      processor: chat-store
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
  - from: ara-app.source
    to: pi-chat.chat-input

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

async function bootTestApp() {
  return bootMulti({
    appYaml: APP_YAML,
    grammars: {
      'ara-app': makeAppEntry(),
      'pi-chat': makeChatEntry(),
    },
  });
}

// ═══════════════════════════════════════════════════════════════
// Test Suite
// ═══════════════════════════════════════════════════════════════

describe('Phase 15C — Pieces show language affiliation', () => {
  it('inspect() includes language field on grammar-loaded pieces', async () => {
    const app = await bootTestApp();
    const state = app.inspect();

    const userMsg = state.pieces.find(p => p.id === 'user-msg');
    expect(userMsg).toBeDefined();
    expect((userMsg as any).language).toBe('ara-app');

    const aiRespond = state.pieces.find(p => p.id === 'ai-respond');
    expect(aiRespond).toBeDefined();
    expect((aiRespond as any).language).toBe('pi-chat');

    const showResponse = state.pieces.find(p => p.id === 'show-response');
    expect(showResponse).toBeDefined();
    expect((showResponse as any).language).toBe('ara-app');
  });

  it('inspect() includes language field on edit-added pieces', async () => {
    const app = await bootTestApp();

    // Add a piece from the pi-chat language
    app.edit({
      add: [{ id: 'new-chat-input', type: 'chat-input', properties: { does: 'New input' } }],
      remove: [],
    });

    const state = app.inspect();
    const newPiece = state.pieces.find(p => p.id === 'new-chat-input');
    expect(newPiece).toBeDefined();
    expect((newPiece as any).language).toBe('pi-chat');
  });
});

describe('Phase 15C — Language affiliation on single-language apps', () => {
  it('single-language inspect() includes language field', async () => {
    const entry = makeAppEntry();
    const app = await boot({
      grammar: entry.grammar,
      parsedBlueprint: entry.parsedBlueprint,
    });

    const state = app.inspect();
    const userMsg = state.pieces.find(p => p.id === 'user-msg');
    expect(userMsg).toBeDefined();
    expect((userMsg as any).language).toBe('ara-app');
  });
});

describe('Phase 15C — CombinedEditor validates edge additions', () => {
  it('accepts valid same-language edge', async () => {
    const app = await bootTestApp();

    // Add a function piece first
    app.edit({
      add: [{ id: 'new-func', type: 'function', properties: { does: 'New function', handler: 'echo' } }],
      remove: [],
    });

    // source → function is valid in ara-app
    const result = app.edit({
      add: [{ from: 'user-msg', to: 'new-func', properties: { carries: 'data' }, scope: 'test' }],
      remove: [],
    });
    expect(result.applied).toBe(true);
  });

  it('accepts valid cross-language edge', async () => {
    const app = await bootTestApp();

    // source → agent is declared in cross-connections
    const result = app.edit({
      add: [{ from: 'user-msg', to: 'ai-respond', properties: { carries: 'message' }, scope: 'cross' }],
      remove: [],
    });
    // Note: this may fail if the edge already exists, so we check that it's not a validation error
    expect(result.applied === true || result.errors.length === 0).toBe(true);
  });

  it('rejects invalid connection type pairing', async () => {
    const app = await bootTestApp();

    // sink → sink is NOT in validConnections for ara-app
    const result = app.edit({
      add: [{ from: 'show-response', to: 'user-msg', properties: { carries: 'bad' }, scope: 'bad-flow' }],
      remove: [],
    });
    expect(result.applied).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
  });
});

describe('Phase 15C — Language validation gaps fixed', () => {
  it('rejects duplicate type names within the same grammar', () => {
    const store = new LanguageStore();

    const yaml = `
grammar:
  name: test-lang
  types:
    - name: widget
      description: First widget
      connectsTo: [widget]
    - name: widget
      description: Second widget (duplicate!)
      connectsTo: [widget]
`;

    const result = store.validate(yaml);
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.message.includes('Duplicate type name "widget"'))).toBe(true);
  });

  it('rejects type without name field', () => {
    const store = new LanguageStore();

    const yaml = `
grammar:
  name: test-lang
  types:
    - description: I have no name
      connectsTo: []
`;

    const result = store.validate(yaml);
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.message.includes('missing required "name" field'))).toBe(true);
  });

  it('accepts valid grammar without issues', () => {
    const store = new LanguageStore();

    const yaml = `
grammar:
  name: test-lang
  types:
    - name: widget
      description: A widget
      connectsTo: [gadget]
    - name: gadget
      description: A gadget
      connectsTo: [widget]
`;

    const result = store.validate(yaml);
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
    expect(result.types).toContain('widget');
    expect(result.types).toContain('gadget');
  });

  it('warns about type collisions with existing languages', async () => {
    const store = new LanguageStore();

    // Register an existing language
    const existing = `
grammar:
  name: existing-lang
  types:
    - name: widget
      description: Existing widget
      connectsTo: []
`;
    const { parseGrammar } = await import('@vict/grammar');
    store.register(parseGrammar(existing));

    const newLang = `
grammar:
  name: new-lang
  types:
    - name: widget
      description: New widget
      connectsTo: []
`;

    const result = store.validate(newLang);
    expect(result.valid).toBe(true);
    expect(result.warnings.some(w => w.message.includes('collides'))).toBe(true);
  });
});

describe('Phase 15C — Brief shows all types from all languages', () => {
  it('combined grammar describe() includes types from all sub-grammars', async () => {
    const app = await bootTestApp();
    const schema = app.describe();

    // Should include all types from both grammars
    expect(schema.types).toContain('source');
    expect(schema.types).toContain('function');
    expect(schema.types).toContain('sink');
    expect(schema.types).toContain('chat-input');
    expect(schema.types).toContain('agent');
    expect(schema.types).toContain('chat-store');
  });

  it('combined grammar describe() includes typeDefinitions from all sub-grammars', async () => {
    const app = await bootTestApp();
    const schema = app.describe();

    // AppGrammar provides typeDefinitions
    expect(schema.typeDefinitions).toBeDefined();
    expect(schema.typeDefinitions!.length).toBeGreaterThanOrEqual(6);

    const typeNames = schema.typeDefinitions!.map(t => t.name);
    expect(typeNames).toContain('source');
    expect(typeNames).toContain('function');
    expect(typeNames).toContain('sink');
    expect(typeNames).toContain('chat-input');
    expect(typeNames).toContain('agent');
    expect(typeNames).toContain('chat-store');
  });

  it('operator brief() returns all types via HTTP', async () => {
    const app = await bootTestApp();
    const languageStore = new LanguageStore();

    // Register both languages
    const { parseGrammar } = await import('@vict/grammar');
    const appParsed = parseGrammar(APP_GRAMMAR);
    const chatParsed = parseGrammar(CHAT_GRAMMAR);
    languageStore.register(appParsed);
    languageStore.register(chatParsed);

    const servable = toMultiServable(app, undefined, languageStore);
    const server = await serve(servable, { port: 0 });

    try {
      const op = new Operator(server.url);
      const brief = await op.brief();

      // All 6 types should be present
      const typeNames = Object.keys(brief.types);
      expect(typeNames).toContain('source');
      expect(typeNames).toContain('function');
      expect(typeNames).toContain('sink');
      expect(typeNames).toContain('chat-input');
      expect(typeNames).toContain('agent');
      expect(typeNames).toContain('chat-store');

      // Types should have descriptions
      expect(brief.types['source'].description).toBeDefined();
      expect(brief.types['agent'].description).toBeDefined();
    } finally {
      server.close();
    }
  });
});

describe('Phase 15C — Cross-language execution flows end-to-end', () => {
  it('data flows through all nodes in a cross-language flow', async () => {
    const app = await bootTestApp();

    const result = await app.execute('user-msg', { text: 'Hello' });
    const processedEvents = result.events.filter(e => e.event.type === 'node-processed');
    const processedNodes = processedEvents.map(e => e.event.nodeId);

    // Should process all 3 nodes in the cross-language flow
    expect(processedNodes).toContain('user-msg');
    expect(processedNodes).toContain('ai-respond');
    expect(processedNodes).toContain('show-response');
    expect(result.success).toBe(true);
  });

  it('cross-language trace shows full path', async () => {
    const app = await bootTestApp();

    const traceResult = app.trace('user-msg');
    const nodeIds = traceResult.nodes.map(n => n.id);

    expect(nodeIds).toContain('user-msg');
    expect(nodeIds).toContain('ai-respond');
    expect(nodeIds).toContain('show-response');
  });

  it('graph export includes cross-language edges', async () => {
    const app = await bootTestApp();

    const yaml = app.getGraph();
    expect(yaml).toContain('id: user-msg');
    expect(yaml).toContain('id: ai-respond');
    expect(yaml).toContain('id: show-response');

    // Cross-flow edges should be in the flows section
    expect(yaml).toContain('chat');
    expect(yaml).toContain('from: user-msg');
    expect(yaml).toContain('to: ai-respond');
  });
});

describe('Phase 15C — HTTP surface works for multi-language', () => {
  it('GET /state shows language affiliation on pieces', async () => {
    const app = await bootTestApp();
    const languageStore = new LanguageStore();

    const { parseGrammar } = await import('@vict/grammar');
    languageStore.register(parseGrammar(APP_GRAMMAR));
    languageStore.register(parseGrammar(CHAT_GRAMMAR));

    const servable = toMultiServable(app, undefined, languageStore);
    const server = await serve(servable, { port: 0 });

    try {
      const op = new Operator(server.url);
      const state = await op.readState();

      const userMsg = state.pieces.find(p => p.id === 'user-msg');
      expect(userMsg).toBeDefined();
      expect((userMsg as any).language).toBe('ara-app');

      const aiRespond = state.pieces.find(p => p.id === 'ai-respond');
      expect(aiRespond).toBeDefined();
      expect((aiRespond as any).language).toBe('pi-chat');
    } finally {
      server.close();
    }
  });

  it('GET /language returns both languages', async () => {
    const app = await bootTestApp();
    const languageStore = new LanguageStore();

    const { parseGrammar } = await import('@vict/grammar');
    languageStore.register(parseGrammar(APP_GRAMMAR));
    languageStore.register(parseGrammar(CHAT_GRAMMAR));

    const servable = toMultiServable(app, undefined, languageStore);
    const server = await serve(servable, { port: 0 });

    try {
      const op = new Operator(server.url);
      const languages = await op.languages();

      expect(languages.length).toBe(2);
      const ids = languages.map(l => l.id);
      expect(ids).toContain('ara-app');
      expect(ids).toContain('pi-chat');
    } finally {
      server.close();
    }
  });

  it('POST /edit validates cross-language connections', async () => {
    const app = await bootTestApp();
    const languageStore = new LanguageStore();

    const { parseGrammar } = await import('@vict/grammar');
    languageStore.register(parseGrammar(APP_GRAMMAR));
    languageStore.register(parseGrammar(CHAT_GRAMMAR));

    const servable = toMultiServable(app, undefined, languageStore);
    const server = await serve(servable, { port: 0 });

    try {
      const op = new Operator(server.url);

      // Try an invalid connection: sink → chat-input (not in cross-connections)
      const result = await op.addWire({
        from: 'show-response',
        to: 'ai-respond',
        carries: 'invalid',
      });

      expect(result.applied).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    } finally {
      server.close();
    }
  });
});
