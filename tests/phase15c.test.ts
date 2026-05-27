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

// ═══════════════════════════════════════════════════════════════
// Phase 15C — Gap-specific tests (from 15B evaluation)
// ═══════════════════════════════════════════════════════════════

describe('Phase 15C Gap — No duplicate pieces after edit', () => {
  it('adding a piece does not duplicate it in inspect()', async () => {
    const app = await bootTestApp();

    // Add a cross-language piece
    app.edit({
      add: [{ id: 'extra-agent', type: 'agent', properties: { does: 'Extra agent', model: 'gpt' } }],
      remove: [],
    });

    const state = app.inspect();
    const extraPieces = state.pieces.filter(p => p.id === 'extra-agent');
    // Must be exactly 1, not 2 (the 15B bug was duplication)
    expect(extraPieces).toHaveLength(1);
    expect(extraPieces[0].type).toBe('agent');
    expect((extraPieces[0] as any).language).toBe('pi-chat');
  });

  it('adding multiple pieces from different languages shows no duplicates', async () => {
    const app = await bootTestApp();

    // Add pieces from both languages
    app.edit({
      add: [{ id: 'extra-source', type: 'source', properties: { does: 'Extra source', kind: 'tap' } }],
      remove: [],
    });
    app.edit({
      add: [{ id: 'extra-agent', type: 'agent', properties: { does: 'Extra agent', model: 'gpt' } }],
      remove: [],
    });

    const state = app.inspect();
    const sourcePieces = state.pieces.filter(p => p.id === 'extra-source');
    const agentPieces = state.pieces.filter(p => p.id === 'extra-agent');
    expect(sourcePieces).toHaveLength(1);
    expect(agentPieces).toHaveLength(1);
  });
});

describe('Phase 15C Gap — Invalid grammar YAML gives human-readable errors', () => {
  it('types as string (not array) gives structured error', () => {
    const store = new LanguageStore();

    const yaml = `
grammar:
  name: bad-lang
  types: not-an-array
`;

    const result = store.validate(yaml);
    expect(result.valid).toBe(false);
    // Should NOT contain raw JS error like ".map is not a function"
    expect(result.errors.some(e => e.message.includes('.map is not a function'))).toBe(false);
    // Should have a human-readable message
    expect(result.errors.some(e => e.message.includes('must be an array'))).toBe(true);
  });

  it('contracts as string (not array) gives structured error', () => {
    const store = new LanguageStore();

    const yaml = `
grammar:
  name: bad-lang
  types:
    - name: widget
      description: test
      connectsTo: []
  contracts: not-an-array
`;

    const result = store.validate(yaml);
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.message.includes('must be an array'))).toBe(true);
  });

  it('empty string returns validation result (not CLI error)', () => {
    const store = new LanguageStore();
    const result = store.validate('');
    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
  });
});

describe('Phase 15C Gap — Empty YAML passes through HTTP validation', () => {
  it('POST /language/validate with empty yaml string returns validation result', async () => {
    const app = await bootTestApp();
    const languageStore = new LanguageStore();

    const { parseGrammar } = await import('@vict/grammar');
    languageStore.register(parseGrammar(APP_GRAMMAR));
    languageStore.register(parseGrammar(CHAT_GRAMMAR));

    const servable = toMultiServable(app, undefined, languageStore);
    const server = await serve(servable, { port: 0 });

    try {
      const op = new Operator(server.url);
      // Send an empty yaml string — should get a validation result, not an error
      const result = await op.languageValidate('');
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    } finally {
      server.close();
    }
  });
});

describe('Phase 15C Gap — Blueprint format error messages are helpful', () => {
  it('suggests both v4-B and legacy formats', async () => {
    const { parseBlueprint } = await import('@vict/grammar');

    // Blueprint with neither pieces nor fusion key
    expect(() => parseBlueprint('nodes:\n  - id: test\n    type: test\n'))
      .toThrow(/pieces.*v4-B|fusion.*legacy|pieces.*flat format/i);
  });
});

describe('Phase 15C Gap — Cross-flow error message is helpful', () => {
  it('error message includes hint about bare piece IDs', async () => {
    // Use an app.yaml with bad cross-flow references
    const badAppYaml = `
app:
  name: Bad Cross-Flow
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
cross-flows:
  - name: broken
    connections:
      - { from: ara-app.user-msg, to: ai-respond, carries: msg }
`;

    await expect(bootMulti({
      appYaml: badAppYaml,
      grammars: {
        'ara-app': makeAppEntry(),
        'pi-chat': makeChatEntry(),
      },
    })).rejects.toThrow(/bare piece IDs|Hint.*cross-flow/i);
  });
});

describe('Phase 15C Gap — Fallback language indicator', () => {
  it('LanguageStore exposes fallback status', async () => {
    const store = new LanguageStore();

    const { parseGrammar } = await import('@vict/grammar');
    store.register(parseGrammar(CHAT_GRAMMAR));

    // Not marked as fallback initially
    expect(store.isFallback('pi-chat')).toBe(false);

    // After marking
    store.markFallback('pi-chat');
    expect(store.isFallback('pi-chat')).toBe(true);
  });

  it('LanguageDetail includes fallback field when set', async () => {
    const store = new LanguageStore();

    const { parseGrammar } = await import('@vict/grammar');
    store.register(parseGrammar(CHAT_GRAMMAR));
    store.markFallback('pi-chat');

    const detail = store.get('pi-chat');
    expect(detail).toBeDefined();
    expect(detail!.fallback).toBe(true);
  });

  it('LanguageDetail does not include fallback when not set', async () => {
    const store = new LanguageStore();

    const { parseGrammar } = await import('@vict/grammar');
    store.register(parseGrammar(APP_GRAMMAR));

    const detail = store.get('ara-app');
    expect(detail).toBeDefined();
    expect(detail!.fallback).toBeUndefined();
  });

  it('GET /language/:id shows fallback status via HTTP', async () => {
    const app = await bootTestApp();
    const languageStore = new LanguageStore();

    const { parseGrammar } = await import('@vict/grammar');
    languageStore.register(parseGrammar(APP_GRAMMAR));
    languageStore.register(parseGrammar(CHAT_GRAMMAR));
    languageStore.markFallback('pi-chat');

    const servable = toMultiServable(app, undefined, languageStore);
    const server = await serve(servable, { port: 0 });

    try {
      const op = new Operator(server.url);
      const lang = await op.language('pi-chat');
      expect(lang.fallback).toBe(true);

      const appLang = await op.language('ara-app');
      expect(appLang.fallback).toBeUndefined();
    } finally {
      server.close();
    }
  });
});

// ═══════════════════════════════════════════════════════════════
// Phase 15C — Gap #1: Offline agent delivery
// ═══════════════════════════════════════════════════════════════

describe('Phase 15C Gap — Offline agent delivery forwards to downstream', () => {
  it('data flows through all nodes including unknown types', async () => {
    const app = await bootTestApp();

    // Execute should reach all 3 nodes: user-msg → ai-respond → show-response
    const result = await app.execute('user-msg', { text: 'Hello' });
    const processedEvents = result.events.filter(e => e.event.type === 'node-processed');
    const processedNodes = processedEvents.map(e => e.event.nodeId);

    expect(processedNodes).toContain('user-msg');
    expect(processedNodes).toContain('ai-respond');
    expect(processedNodes).toContain('show-response');
    expect(result.success).toBe(true);
  });

  it('flow-done fires at the final sink, not at the agent', async () => {
    const app = await bootTestApp();

    const result = await app.execute('user-msg', { text: 'Hello' });
    const flowDoneEvents = result.events.filter(e => e.event.type === 'flow-done');

    // flow-done should fire at show-response (the sink), not at ai-respond (the agent)
    expect(flowDoneEvents.length).toBeGreaterThan(0);
    const flowDoneNodes = flowDoneEvents.map(e => e.event.nodeId);
    expect(flowDoneNodes).toContain('show-response');
  });
});

// ═══════════════════════════════════════════════════════════════
// Phase 15C — Gap #2: Language boot status
// ═══════════════════════════════════════════════════════════════

describe('Phase 15C Gap — Language boot status visibility', () => {
  it('LanguageStore tracks boot errors', async () => {
    const store = new LanguageStore();
    const { parseGrammar } = await import('@vict/grammar');
    store.register(parseGrammar(CHAT_GRAMMAR));

    expect(store.getStatus('pi-chat')).toBe('ready');

    store.recordBootError('pi-chat', 'PiService boot failed: offline');
    expect(store.getStatus('pi-chat')).toBe('degraded');
  });

  it('LanguageSummary includes status and bootError when degraded', async () => {
    const store = new LanguageStore();
    const { parseGrammar } = await import('@vict/grammar');
    store.register(parseGrammar(CHAT_GRAMMAR));
    store.recordBootError('pi-chat', 'PiService boot failed: offline');

    const summary = store.list();
    const piChat = summary.find(l => l.id === 'pi-chat');
    expect(piChat).toBeDefined();
    expect(piChat!.status).toBe('degraded');
    expect(piChat!.bootError).toBe('PiService boot failed: offline');
  });

  it('LanguageDetail includes status and bootError when degraded', async () => {
    const store = new LanguageStore();
    const { parseGrammar } = await import('@vict/grammar');
    store.register(parseGrammar(CHAT_GRAMMAR));
    store.recordBootError('pi-chat', 'PiService boot failed: offline');

    const detail = store.get('pi-chat');
    expect(detail).toBeDefined();
    expect(detail!.status).toBe('degraded');
    expect(detail!.bootError).toBe('PiService boot failed: offline');
  });

  it('Ready languages have no status field', async () => {
    const store = new LanguageStore();
    const { parseGrammar } = await import('@vict/grammar');
    store.register(parseGrammar(APP_GRAMMAR));

    const summary = store.list();
    const araApp = summary.find(l => l.id === 'ara-app');
    expect(araApp).toBeDefined();
    expect(araApp!.status).toBeUndefined();
    expect(araApp!.bootError).toBeUndefined();
  });

  it('HTTP /language returns boot status', async () => {
    const app = await bootTestApp();
    const languageStore = new LanguageStore();
    const { parseGrammar } = await import('@vict/grammar');
    languageStore.register(parseGrammar(APP_GRAMMAR));
    languageStore.register(parseGrammar(CHAT_GRAMMAR));
    languageStore.recordBootError('pi-chat', 'PiService boot failed: offline');

    const servable = toMultiServable(app, undefined, languageStore);
    const server = await serve(servable, { port: 0 });

    try {
      const op = new Operator(server.url);
      const languages = await op.languages();

      const piChat = languages.find(l => l.id === 'pi-chat');
      expect(piChat).toBeDefined();
      expect(piChat!.status).toBe('degraded');
      expect(piChat!.bootError).toBe('PiService boot failed: offline');

      const araApp = languages.find(l => l.id === 'ara-app');
      expect(araApp).toBeDefined();
      expect(araApp!.status).toBeUndefined();
    } finally {
      server.close();
    }
  });

  it('HTTP /language/:id returns boot status', async () => {
    const app = await bootTestApp();
    const languageStore = new LanguageStore();
    const { parseGrammar } = await import('@vict/grammar');
    languageStore.register(parseGrammar(APP_GRAMMAR));
    languageStore.register(parseGrammar(CHAT_GRAMMAR));
    languageStore.recordBootError('pi-chat', 'PiService boot failed: offline');

    const servable = toMultiServable(app, undefined, languageStore);
    const server = await serve(servable, { port: 0 });

    try {
      const op = new Operator(server.url);
      const detail = await op.language('pi-chat');
      expect(detail.status).toBe('degraded');
      expect(detail.bootError).toBe('PiService boot failed: offline');
    } finally {
      server.close();
    }
  });
});

// ═══════════════════════════════════════════════════════════════
// Phase 15C — Gap #3: Brief language attribution
// ═══════════════════════════════════════════════════════════════

describe('Phase 15C Gap — Brief shows language attribution', () => {
  it('combined grammar typeDefinitions include language field', async () => {
    const app = await bootTestApp();
    const schema = app.describe();

    expect(schema.typeDefinitions).toBeDefined();
    for (const td of schema.typeDefinitions!) {
      expect((td as any).language).toBeDefined();
      // Source, function, sink → ara-app; chat-input, agent, chat-store → pi-chat
      if (['source', 'function', 'sink'].includes(td.name)) {
        expect((td as any).language).toBe('ara-app');
      }
      if (['chat-input', 'agent', 'chat-store'].includes(td.name)) {
        expect((td as any).language).toBe('pi-chat');
      }
    }
  });

  it('brief via HTTP includes language field on types', async () => {
    const app = await bootTestApp();
    const languageStore = new LanguageStore();
    const { parseGrammar } = await import('@vict/grammar');
    languageStore.register(parseGrammar(APP_GRAMMAR));
    languageStore.register(parseGrammar(CHAT_GRAMMAR));

    const servable = toMultiServable(app, undefined, languageStore);
    const server = await serve(servable, { port: 0 });

    try {
      const op = new Operator(server.url);
      const brief = await op.brief();

      // Each type should have a language field
      for (const [name, td] of Object.entries(brief.types)) {
        expect((td as any).language).toBeDefined();
      }
    } finally {
      server.close();
    }
  });
});

// ═══════════════════════════════════════════════════════════════
// Phase 15C — Gap #4: Cross-connection annotations in brief
// ═══════════════════════════════════════════════════════════════

describe('Phase 15C Gap — Cross-connection annotations in brief', () => {
  it('typeDefinitions include cross-language connectsTo annotations', async () => {
    const app = await bootTestApp();
    const schema = app.describe();

    const sourceType = schema.typeDefinitions!.find(t => t.name === 'source');
    expect(sourceType).toBeDefined();
    // source should connect to agent (pi-chat) based on cross-connections
    expect(sourceType!.connectsTo).toContain('agent (pi-chat)');

    const agentType = schema.typeDefinitions!.find(t => t.name === 'agent');
    expect(agentType).toBeDefined();
    // agent should have incoming connection from source (ara-app)
    expect(agentType!.connectsTo.some(c => c.includes('source') && c.includes('incoming'))).toBe(true);
  });
});

// ═══════════════════════════════════════════════════════════════
// Phase 15C — Gap #5: bootMulti catches boot errors
// ═══════════════════════════════════════════════════════════════

describe('Phase 15C Gap — bootMulti captures boot errors', () => {
  it('returns bootErrors map when grammar boot fails', async () => {
    // Create a grammar that throws during boot
    const failingGrammar = {
      id: 'failing',
      types: ['bad-type'],
      validConnections: [] as [string, string][],
      validateEdge: () => ({ valid: true, errors: [] }),
      validateGraph: () => ({ valid: true, errors: [] }),
      processNode: async () => ({ result: {}, targets: [] }),
      processError: async () => ({ action: 'stop' }),
      async boot() {
        throw new Error('Simulated boot failure');
      },
    };

    const failAppYaml = `
app:
  name: Boot Fail Test
grammars:
  - id: app-flow
    file: grammar.yaml
  - id: failing
    file: fail.yaml
blueprints:
  - grammar: app-flow
    file: app.yaml
  - grammar: failing
    file: fail.yaml
cross-connections: []
`;

    const failBlueprint = `
pieces:
  - id: fail-piece
    type: bad-type
    does: Fail piece
flows: []
`;

    const appEntry = makeAppEntry();
    const failEntry = {
      grammar: failingGrammar,
      parsedBlueprint: {
        engine: { grammar: 'failing', nodes: [{ id: 'fail-piece', type: 'bad-type', properties: {} }], edges: [] },
        pieces: [{ id: 'fail-piece', type: 'bad-type', does: 'Fail piece' }],
        flows: [],
        effects: [],
      },
    };

    const app = await bootMulti({
      appYaml: failAppYaml,
      grammars: { 'app-flow': appEntry, 'failing': failEntry },
    });

    expect(app.bootErrors).toBeDefined();
    expect(app.bootErrors!.has('failing')).toBe(true);
    expect(app.bootErrors!.get('failing')).toContain('Simulated boot failure');
  });
});

// ═══════════════════════════════════════════════════════════════
// Phase 15C — Reset graph
// ═══════════════════════════════════════════════════════════════

describe('Phase 15C — resetGraph', () => {
  it('removes all nodes and edges from multi-language app', async () => {
    const app = await bootTestApp();

    // Verify there are nodes first
    expect(app.engine.nodeCount).toBeGreaterThan(0);
    expect(app.engine.edgeCount).toBeGreaterThan(0);

    const result = app.resetGraph();

    expect(result.removedNodes).toBeGreaterThan(0);
    expect(result.removedEdges).toBeGreaterThan(0);
    expect(app.engine.nodeCount).toBe(0);
    expect(app.engine.edgeCount).toBe(0);
  });

  it('clears grammar piece maps', async () => {
    const app = await bootTestApp();
    const stateBefore = app.inspect();
    expect(stateBefore.pieces.length).toBeGreaterThan(0);

    app.resetGraph();

    const stateAfter = app.inspect();
    expect(stateAfter.pieces.length).toBe(0);
  });

  it('allows rebuilding after reset', async () => {
    const app = await bootTestApp();

    app.resetGraph();
    expect(app.engine.nodeCount).toBe(0);

    // Re-add pieces and wires
    const editResult = app.edit({
      add: [
        { id: 'new-src', type: 'source', properties: { does: 'New source', kind: 'tap' } },
        { id: 'new-sink', type: 'sink', properties: { does: 'New sink', format: 'text' } },
        { from: 'new-src', to: 'new-sink', properties: { carries: 'data' }, scope: 'fresh' },
      ],
      remove: [],
    });
    expect(editResult.applied).toBe(true);
    expect(app.engine.nodeCount).toBe(2);
    expect(app.engine.edgeCount).toBe(1);
  });

  it('works via HTTP POST /reset', async () => {
    const app = await bootTestApp();
    const languageStore = new LanguageStore();
    const { parseGrammar } = await import('@vict/grammar');
    languageStore.register(parseGrammar(APP_GRAMMAR));
    languageStore.register(parseGrammar(CHAT_GRAMMAR));

    const servable = toMultiServable(app, undefined, languageStore);
    const server = await serve(servable, { port: 0 });

    try {
      const op = new Operator(server.url);
      const result = await op.resetGraph();
      expect(result.removedNodes).toBeGreaterThan(0);
      expect(result.removedEdges).toBeGreaterThan(0);
    } finally {
      server.close();
    }
  });
});

// ═══════════════════════════════════════════════════════════════
// Phase 15C — Connection details with language context
// ═══════════════════════════════════════════════════════════════

describe('Phase 15C — connectionDetails with language context', () => {
  it('describe() returns connectionDetails for multi-language apps', async () => {
    const app = await bootTestApp();
    const schema = app.describe();

    expect(schema.connectionDetails).toBeDefined();
    expect(schema.connectionDetails!.length).toBeGreaterThan(0);

    // Check cross-language connection
    const sourceToAgent = schema.connectionDetails!.find(
      cd => cd.from === 'source' && cd.to === 'agent'
    );
    expect(sourceToAgent).toBeDefined();
    expect(sourceToAgent!.fromLanguage).toBe('ara-app');
    expect(sourceToAgent!.toLanguage).toBe('pi-chat');
    expect(sourceToAgent!.crossLanguage).toBe(true);
  });

  it('same-language connections have crossLanguage=false', async () => {
    const app = await bootTestApp();
    const schema = app.describe();

    const sourceToFunc = schema.connectionDetails!.find(
      cd => cd.from === 'source' && cd.to === 'function'
    );
    if (sourceToFunc) {
      expect(sourceToFunc.crossLanguage).toBe(false);
      expect(sourceToFunc.fromLanguage).toBe('ara-app');
      expect(sourceToFunc.toLanguage).toBe('ara-app');
    }
  });

  it('connectionDetails visible via HTTP brief', async () => {
    const app = await bootTestApp();
    const languageStore = new LanguageStore();
    const { parseGrammar } = await import('@vict/grammar');
    languageStore.register(parseGrammar(APP_GRAMMAR));
    languageStore.register(parseGrammar(CHAT_GRAMMAR));

    const servable = toMultiServable(app, undefined, languageStore);
    const server = await serve(servable, { port: 0 });

    try {
      const response = await fetch(`${server.url}/grammar`);
      const schema = await response.json();
      expect(schema.connectionDetails).toBeDefined();
      expect(schema.connectionDetails.length).toBeGreaterThan(0);
    } finally {
      server.close();
    }
  });
});

// ═══════════════════════════════════════════════════════════════
// Phase 15C — Live-edited pieces propagate across languages
// ═══════════════════════════════════════════════════════════════

describe('Phase 15C — Live-edited cross-language flow', () => {
  it('pieces added via edit propagate through cross-language edges', async () => {
    const app = await bootTestApp();

    // Reset and build entirely from live edits
    app.resetGraph();

    // Build a cross-language flow entirely via edits
    const addResult = app.edit({
      add: [
        { id: 'live-source', type: 'source', properties: { does: 'Live source', kind: 'tap' } },
        { id: 'live-agent', type: 'agent', properties: { does: 'Live agent', model: 'test' } },
        { id: 'live-sink', type: 'sink', properties: { does: 'Live sink', format: 'text' } },
        { from: 'live-source', to: 'live-agent', properties: { carries: 'msg' }, scope: 'live' },
        { from: 'live-agent', to: 'live-sink', properties: { carries: 'reply' }, scope: 'live' },
      ],
      remove: [],
    });
    expect(addResult.applied).toBe(true);

    // Execute the live-edited flow
    const result = await app.execute('live-source', { text: 'test' });
    const processedEvents = result.events.filter(e => e.event.type === 'node-processed');
    const processedNodes = processedEvents.map(e => e.event.nodeId);

    // All 3 nodes should be processed
    expect(processedNodes).toContain('live-source');
    expect(processedNodes).toContain('live-agent');
    expect(processedNodes).toContain('live-sink');
    expect(result.success).toBe(true);
  });

  it('test() on live-edited piece returns targets with edges', async () => {
    const app = await bootTestApp();

    app.resetGraph();

    app.edit({
      add: [
        { id: 'test-agent', type: 'agent', properties: { does: 'Test agent', model: 'test' } },
        { id: 'test-sink', type: 'sink', properties: { does: 'Test sink', format: 'text' } },
        { from: 'test-agent', to: 'test-sink', properties: { carries: 'reply' }, scope: 'test' },
      ],
      remove: [],
    });

    // Test the agent piece
    const testResult = await app.test('test-agent', { text: 'hello' });
    expect(testResult.targets.length).toBeGreaterThan(0);
    expect(testResult.targets[0].edgeId).toBeDefined();
  });
});
