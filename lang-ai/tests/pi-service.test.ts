// ============================================================
// TESTS — Grammar validation, processors, full flow
// ============================================================
//
// Tests mock PiService to avoid needing real API keys.
// Verifies: validators, each processor, event bridging, E2E.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PiServiceGrammar } from '../src/grammar.js';
import type { PiServiceInterface, PiPromptResult } from '../src/types.js';
import { validateEdge, isConnectionValid } from '@vict/grammar';
import { GraphEngine } from '@vict/engine';
import type { EngineNode, EngineEdge, ValidationResult } from '@vict/engine';
import { processChatInput } from '../src/processors/chat-input.js';
import { processAgent } from '../src/processors/agent.js';
import { processChatStore } from '../src/processors/chat-store.js';
import { processSessionControl } from '../src/processors/session-control.js';
import type { PiChatProcessorContext, PiChatPiece } from '../src/types.js';
import { ChatStore } from '../src/chat-store.js';

// ── Mock PiService ──────────────────────────────────────────

function createMockPiService(overrides: Partial<PiServiceInterface> = {}): PiServiceInterface {
  return {
    prompt: vi.fn(async (text: string): Promise<PiPromptResult> => ({
      text: `Response to: ${text}`,
      messages: [{ role: 'assistant', content: `Response to: ${text}` }],
    })),
    steer: vi.fn(async () => {}),
    followUp: vi.fn(async () => {}),
    abort: vi.fn(async () => {}),
    setModel: vi.fn(async () => {}),
    setThinkingLevel: vi.fn(),
    cycleModel: vi.fn(async () => undefined),
    cycleThinkingLevel: vi.fn(() => undefined),
    getModel: vi.fn(() => ({ id: 'test-model' })),
    getThinkingLevel: vi.fn(() => 'off'),
    getAvailableModels: vi.fn(async () => []),
    findModel: vi.fn(() => undefined),
    compact: vi.fn(async () => ({})),
    abortCompaction: vi.fn(),
    getSessionId: vi.fn(() => 'test-session'),
    getSessionFile: vi.fn(() => undefined),
    isStreaming: vi.fn(() => false),
    getMessages: vi.fn(() => []),
    getAgent: vi.fn(() => ({})),
    replaceMessages: vi.fn(),
    replaceTools: vi.fn(),
    waitForIdle: vi.fn(async () => {}),
    navigateTree: vi.fn(async () => ({ cancelled: false })),
    getEntries: vi.fn(() => []),
    getTree: vi.fn(() => []),
    getPath: vi.fn(() => []),
    getLeafEntry: vi.fn(() => undefined),
    getEntry: vi.fn(() => undefined),
    getChildren: vi.fn(() => []),
    getLabel: vi.fn(() => undefined),
    setLabel: vi.fn(),
    branch: vi.fn(),
    branchWithSummary: vi.fn(),
    createBranchedSession: vi.fn(() => ''),
    newSession: vi.fn(async () => {}),
    switchSession: vi.fn(async () => {}),
    fork: vi.fn(async () => {}),
    importFromJsonl: vi.fn(async () => {}),
    listSessions: vi.fn(async () => []),
    listAllSessions: vi.fn(async () => []),
    flushSettings: vi.fn(async () => {}),
    drainSettingsErrors: vi.fn(() => []),
    dispose: vi.fn(),
    subscribe: vi.fn(() => () => {}),
    ...overrides,
  };
}

// ── Helper: Build test context ──────────────────────────────

function buildContext(overrides: Partial<PiChatProcessorContext> = {}): PiChatProcessorContext {
  const pieces = new Map<string, PiChatPiece>();
  const dataLayer = new ChatStore();
  const events: any[] = [];
  const outgoing: EngineEdge[] = [];

  return {
    pieces,
    flows: new Map(),
    effects: new Map(),
    dataLayer,
    piService: createMockPiService(),
    getOutgoing: vi.fn(() => outgoing),
    emitEvent: vi.fn((e) => events.push(e)),
    executionFlow: null,
    ...overrides,
  };
}

// ── VALIDATORS ──────────────────────────────────────────────

describe('Validators', () => {
  const validConnections: [string, string][] = [
    ['chat-input', 'agent'],
    ['agent', 'chat-store'],
    ['chat-store', 'session-control'],
    ['chat-store', 'agent'],
    ['session-control', 'agent'],
    ['session-control', 'session-control'],
  ];

  describe('isConnectionValid', () => {
    it('allows valid connections', () => {
      expect(isConnectionValid('chat-input', 'agent', validConnections)).toBe(true);
      expect(isConnectionValid('agent', 'chat-store', validConnections)).toBe(true);
      expect(isConnectionValid('session-control', 'session-control', validConnections)).toBe(true);
    });

    it('rejects invalid connections', () => {
      expect(isConnectionValid('chat-input', 'chat-store', validConnections)).toBe(false);
      expect(isConnectionValid('agent', 'chat-input', validConnections)).toBe(false);
      expect(isConnectionValid('chat-store', 'chat-input', validConnections)).toBe(false);
    });
  });

  describe('validateEdge', () => {
    const nodes: EngineNode[] = [
      { id: 'msg', type: 'chat-input', properties: {}, children: [], parent: null },
      { id: 'bot', type: 'agent', properties: {}, children: [], parent: null },
      { id: 'store', type: 'chat-store', properties: {}, children: [], parent: null },
    ];

    const pieceLookup = (id: string) => {
      const n = nodes.find(n => n.id === id);
      if (!n) return undefined;
      return { id: n.id, type: n.type, does: `test ${n.id}`, properties: n.properties } as PiChatPiece;
    };

    it('accepts valid edge', () => {
      const edge: EngineEdge = { id: 'e1', from: 'msg', to: 'bot', properties: {}, scope: null };
      const result = validateEdge(edge, nodes, pieceLookup, validConnections);
      expect(result.valid).toBe(true);
    });

    it('rejects invalid edge', () => {
      const edge: EngineEdge = { id: 'e1', from: 'msg', to: 'store', properties: {}, scope: null };
      const result = validateEdge(edge, nodes, pieceLookup, validConnections);
      expect(result.valid).toBe(false);
      expect(result.errors[0].message).toContain('Invalid connection');
    });
  });

  describe('validateGraph', () => {
    it('rejects session-control without command', () => {
      const grammar = new PiServiceGrammar();
      const nodes: EngineNode[] = [
        { id: 'ctrl', type: 'session-control', properties: {}, children: [], parent: null },
      ];
      // Pre-load pieces for grammar's validateGraph
      grammar.pieces.set('ctrl', { id: 'ctrl', type: 'session-control', does: 'test', properties: {} });
      const result = grammar.validateGraph(nodes, []);
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.message.includes('missing required property "command"'))).toBe(true);
    });

    it('accepts session-control with command', () => {
      const grammar = new PiServiceGrammar();
      const nodes: EngineNode[] = [
        { id: 'ctrl', type: 'session-control', properties: { command: 'compact' }, children: [], parent: null },
      ];
      grammar.pieces.set('ctrl', { id: 'ctrl', type: 'session-control', does: 'test', properties: { command: 'compact' } });
      const result = grammar.validateGraph(nodes, []);
      // Will have an orphan warning but no real errors
      expect(result.valid).toBe(true);
    });
  });
});

// ── PROCESSORS ──────────────────────────────────────────────

describe('Chat Input Processor', () => {
  it('passes valid text through to outgoing edges', async () => {
    const ctx = buildContext();
    const piece: PiChatPiece = { id: 'msg', type: 'chat-input', does: 'test', properties: {} };
    ctx.pieces.set('msg', piece);

    const outgoing: EngineEdge[] = [
      { id: 'e1', from: 'msg', to: 'bot', properties: {}, scope: null },
    ];
    (ctx.getOutgoing as any).mockReturnValue(outgoing);

    const node: EngineNode = { id: 'msg', type: 'chat-input', properties: {}, children: [], parent: null };
    const result = await processChatInput(node, { text: 'Hello' }, ctx);

    expect(result.targets).toHaveLength(1);
    expect(result.targets[0].payload.text).toBe('Hello');
    expect(result.targets[0].payload.kind).toBe('text');
  });

  it('rejects payload without text', async () => {
    const ctx = buildContext();
    const piece: PiChatPiece = { id: 'msg', type: 'chat-input', does: 'test', properties: {} };
    ctx.pieces.set('msg', piece);

    const node: EngineNode = { id: 'msg', type: 'chat-input', properties: {}, children: [], parent: null };
    const result = await processChatInput(node, {}, ctx);

    expect(result.targets).toHaveLength(0);
  });

  it('enriches payload with piece properties', async () => {
    const ctx = buildContext();
    const piece: PiChatPiece = {
      id: 'msg',
      type: 'chat-input',
      does: 'test',
      properties: { kind: 'image', expandTemplates: true },
    };
    ctx.pieces.set('msg', piece);
    (ctx.getOutgoing as any).mockReturnValue([]);

    const node: EngineNode = { id: 'msg', type: 'chat-input', properties: {}, children: [], parent: null };
    const result = await processChatInput(node, { text: 'Describe this', images: ['img1'] }, ctx);

    expect(result.result.kind).toBe('image');
    expect(result.result.expandTemplates).toBe(true);
    expect(result.result.images).toEqual(['img1']);
  });
});

describe('Agent Processor', () => {
  it('returns result from piService.prompt', async () => {
    const mockService = createMockPiService();
    const ctx = buildContext({ piService: mockService });

    const piece: PiChatPiece = { id: 'bot', type: 'agent', does: 'test', properties: {} };
    ctx.pieces.set('bot', piece);

    const outgoing: EngineEdge[] = [
      { id: 'e1', from: 'bot', to: 'store', properties: {}, scope: null },
    ];
    (ctx.getOutgoing as any).mockReturnValue(outgoing);

    const node: EngineNode = { id: 'bot', type: 'agent', properties: {}, children: [], parent: null };
    const result = await processAgent(node, { text: 'Hello AI' }, ctx);

    expect(mockService.prompt).toHaveBeenCalledWith('Hello AI', expect.any(Object));
    expect(result.targets).toHaveLength(1);
    expect(result.targets[0].payload.text).toBe('Response to: Hello AI');
    expect(result.targets[0].payload.role).toBe('assistant');
  });

  it('delegates to piService.prompt for execution', async () => {
    const ctx = buildContext();
    const piece: PiChatPiece = { id: 'bot', type: 'agent', does: 'test', properties: {} };
    ctx.pieces.set('bot', piece);
    (ctx.getOutgoing as any).mockReturnValue([]);

    const node: EngineNode = { id: 'bot', type: 'agent', properties: {}, children: [], parent: null };
    await processAgent(node, { text: 'Hello' }, ctx);

    // Agent processor delegates to piService.prompt
    // Streaming events are handled by the grammar's SDK event bridge
    expect(ctx.piService.prompt).toHaveBeenCalledWith('Hello', expect.any(Object));
  });

  it('sets thinking level from piece properties', async () => {
    const mockService = createMockPiService();
    const ctx = buildContext({ piService: mockService });
    const piece: PiChatPiece = {
      id: 'bot', type: 'agent', does: 'test',
      properties: { thinkingLevel: 'high' },
    };
    ctx.pieces.set('bot', piece);
    (ctx.getOutgoing as any).mockReturnValue([]);

    const node: EngineNode = { id: 'bot', type: 'agent', properties: {}, children: [], parent: null };
    await processAgent(node, { text: 'Think hard' }, ctx);

    expect(mockService.setThinkingLevel).toHaveBeenCalledWith('high');
  });
});

describe('Chat Store Processor', () => {
  it('writes message to store and returns all messages', async () => {
    const dataLayer = new ChatStore();
    const ctx = buildContext({ dataLayer });

    const piece: PiChatPiece = { id: 'history', type: 'chat-store', does: 'test', properties: {} };
    ctx.pieces.set('history', piece);
    dataLayer.init(['history']);

    const outgoing: EngineEdge[] = [
      { id: 'e1', from: 'history', to: 'compact', properties: {}, scope: null },
    ];
    (ctx.getOutgoing as any).mockReturnValue(outgoing);

    const node: EngineNode = { id: 'history', type: 'chat-store', properties: {}, children: [], parent: null };
    const payload = {
      role: 'assistant',
      text: 'Hello world',
      timestamp: 1000,
    };

    const result = await processChatStore(node, payload, ctx);

    expect(result.targets).toHaveLength(1);
    expect(result.targets[0].payload.messages).toHaveLength(1);
    expect(result.targets[0].payload.messages[0].text).toBe('Hello world');
  });

  it('accumulates multiple messages', async () => {
    const dataLayer = new ChatStore();
    const ctx = buildContext({ dataLayer });

    const piece: PiChatPiece = { id: 'history', type: 'chat-store', does: 'test', properties: {} };
    ctx.pieces.set('history', piece);
    dataLayer.init(['history']);
    (ctx.getOutgoing as any).mockReturnValue([]);

    const node: EngineNode = { id: 'history', type: 'chat-store', properties: {}, children: [], parent: null };

    await processChatStore(node, { role: 'user', text: 'Hi', id: 'msg-1' }, ctx);
    await processChatStore(node, { role: 'assistant', text: 'Hello', id: 'msg-2' }, ctx);

    const allMessages = dataLayer.read('history');
    expect(allMessages).toHaveLength(2);
  });
});

describe('Session Control Processor', () => {
  it('dispatches compact command', async () => {
    const mockService = createMockPiService({
      getMessages: vi.fn(() => Array.from({ length: 100 }, (_, i) => ({ id: i }))),
    });
    const ctx = buildContext({ piService: mockService });

    const piece: PiChatPiece = {
      id: 'compact',
      type: 'session-control',
      does: 'auto compact',
      properties: { command: 'compact', threshold: 50 },
    };
    ctx.pieces.set('compact', piece);
    (ctx.getOutgoing as any).mockReturnValue([]);

    const node: EngineNode = { id: 'compact', type: 'session-control', properties: {}, children: [], parent: null };
    await processSessionControl(node, {}, ctx);

    expect(mockService.compact).toHaveBeenCalled();
  });

  it('skips compact when below threshold', async () => {
    const mockService = createMockPiService({
      getMessages: vi.fn(() => Array.from({ length: 10 }, (_, i) => ({ id: i }))),
    });
    const ctx = buildContext({ piService: mockService });

    const piece: PiChatPiece = {
      id: 'compact',
      type: 'session-control',
      does: 'auto compact',
      properties: { command: 'compact', threshold: 80 },
    };
    ctx.pieces.set('compact', piece);
    (ctx.getOutgoing as any).mockReturnValue([]);

    const node: EngineNode = { id: 'compact', type: 'session-control', properties: {}, children: [], parent: null };
    await processSessionControl(node, {}, ctx);

    expect(mockService.compact).not.toHaveBeenCalled();
  });

  it('dispatches setModel command', async () => {
    const mockModel = { id: 'haiku' };
    const mockService = createMockPiService({
      findModel: vi.fn(() => mockModel),
    });
    const ctx = buildContext({ piService: mockService });

    const piece: PiChatPiece = {
      id: 'switch',
      type: 'session-control',
      does: 'switch model',
      properties: { command: 'setModel', model: 'anthropic/claude-haiku-4' },
    };
    ctx.pieces.set('switch', piece);
    (ctx.getOutgoing as any).mockReturnValue([]);

    const node: EngineNode = { id: 'switch', type: 'session-control', properties: {}, children: [], parent: null };
    await processSessionControl(node, {}, ctx);

    expect(mockService.findModel).toHaveBeenCalledWith('anthropic', 'claude-haiku-4');
    expect(mockService.setModel).toHaveBeenCalledWith(mockModel);
  });

  it('dispatches abort command', async () => {
    const mockService = createMockPiService();
    const ctx = buildContext({ piService: mockService });

    const piece: PiChatPiece = {
      id: 'stop',
      type: 'session-control',
      does: 'stop agent',
      properties: { command: 'abort' },
    };
    ctx.pieces.set('stop', piece);
    (ctx.getOutgoing as any).mockReturnValue([]);

    const node: EngineNode = { id: 'stop', type: 'session-control', properties: {}, children: [], parent: null };
    await processSessionControl(node, {}, ctx);

    expect(mockService.abort).toHaveBeenCalled();
  });

  it('always passes payload through', async () => {
    const ctx = buildContext();
    const piece: PiChatPiece = {
      id: 'ctrl',
      type: 'session-control',
      does: 'test',
      properties: { command: 'abort' },
    };
    ctx.pieces.set('ctrl', piece);

    const outgoing: EngineEdge[] = [
      { id: 'e1', from: 'ctrl', to: 'bot', properties: {}, scope: null },
    ];
    (ctx.getOutgoing as any).mockReturnValue(outgoing);

    const node: EngineNode = { id: 'ctrl', type: 'session-control', properties: {}, children: [], parent: null };
    const result = await processSessionControl(node, { text: 'preserve me' }, ctx);

    expect(result.targets).toHaveLength(1);
    expect(result.targets[0].payload).toEqual({ text: 'preserve me' });
  });

  it('handles unknown command gracefully', async () => {
    const ctx = buildContext();
    const piece: PiChatPiece = {
      id: 'ctrl',
      type: 'session-control',
      does: 'test',
      properties: { command: 'unknown-command' },
    };
    ctx.pieces.set('ctrl', piece);
    (ctx.getOutgoing as any).mockReturnValue([]);

    const node: EngineNode = { id: 'ctrl', type: 'session-control', properties: {}, children: [], parent: null };
    const result = await processSessionControl(node, { data: 'test' }, ctx);

    expect(result.targets).toHaveLength(0);
    // Should not throw
  });
});

// ── GRAMMAR CLASS ───────────────────────────────────────────

describe('PiServiceGrammar', () => {
  it('has correct type names', () => {
    const grammar = new PiServiceGrammar();
    expect(grammar.id).toBe('pi-chat');
    expect(grammar.types).toEqual(['chat-input', 'agent', 'chat-store', 'session-control']);
  });

  it('has correct connection rules', () => {
    const grammar = new PiServiceGrammar();
    expect(grammar.validConnections).toEqual([
      ['chat-input', 'agent'],
      ['agent', 'chat-store'],
      ['chat-store', 'session-control'],
      ['chat-store', 'agent'],
      ['session-control', 'agent'],
      ['session-control', 'session-control'],
    ]);
  });

  it('validates edges correctly', () => {
    const grammar = new PiServiceGrammar();

    const nodes: EngineNode[] = [
      { id: 'msg', type: 'chat-input', properties: {}, children: [], parent: null },
      { id: 'bot', type: 'agent', properties: {}, children: [], parent: null },
    ];

    // Pre-load pieces
    grammar.pieces.set('msg', { id: 'msg', type: 'chat-input', does: 'test', properties: {} });
    grammar.pieces.set('bot', { id: 'bot', type: 'agent', does: 'test', properties: {} });

    const validEdge: EngineEdge = { id: 'e1', from: 'msg', to: 'bot', properties: {}, scope: null };
    expect(grammar.validateEdge(validEdge, nodes).valid).toBe(true);

    const invalidEdge: EngineEdge = { id: 'e2', from: 'bot', to: 'msg', properties: {}, scope: null };
    expect(grammar.validateEdge(invalidEdge, nodes).valid).toBe(false);
  });

  it('routes processNode to correct processor', async () => {
    const grammar = new PiServiceGrammar();

    // Replace service with mock
    const mockService = createMockPiService();
    (grammar as any).piService = mockService;

    grammar.pieces.set('msg', { id: 'msg', type: 'chat-input', does: 'test', properties: {} });

    const node: EngineNode = { id: 'msg', type: 'chat-input', properties: {}, children: [], parent: null };

    // Set up edge
    (grammar as any).getOutgoingFn = () => [
      { id: 'e1', from: 'msg', to: 'bot', properties: {}, scope: null },
    ];

    const result = await grammar.processNode(node, { text: 'Hello' });
    expect(result.targets).toHaveLength(1);
    expect(result.targets[0].payload.text).toBe('Hello');
  });

  it('grammar methods delegate to piService', () => {
    const grammar = new PiServiceGrammar();
    const mockService = createMockPiService();
    (grammar as any).piService = mockService;

    grammar.setThinkingLevel('high');
    expect(mockService.setThinkingLevel).toHaveBeenCalledWith('high');

    grammar.abortCompaction();
    expect(mockService.abortCompaction).toHaveBeenCalled();

    grammar.dispose();
    expect(mockService.dispose).toHaveBeenCalled();
  });

  it('emits and subscribes to grammar events', () => {
    const grammar = new PiServiceGrammar();
    const received: any[] = [];

    const unsub = grammar.onEvent((e) => received.push(e));

    grammar.emitEvent({ type: 'text-delta', pieceId: 'bot', payload: { delta: 'Hi' } });
    expect(received).toHaveLength(1);
    expect(received[0].type).toBe('text-delta');

    unsub();
    grammar.emitEvent({ type: 'text-delta', pieceId: 'bot', payload: { delta: 'Bye' } });
    expect(received).toHaveLength(1); // unsubscribed
  });
});

// ── TARGET DELIVERY ────────────────────────────────────────────
//
// These tests verify the critical bug fix: every pi-chat processor
// must build targets from outgoing edges. Without this, data never
// reaches downstream nodes and the delivery loop stops silently.

describe('Target delivery: all processors build targets', () => {
  it('chat-input builds targets from outgoing edges', async () => {
    const ctx = buildContext();
    const piece: PiChatPiece = { id: 'msg', type: 'chat-input', does: 'test', properties: {} };
    ctx.pieces.set('msg', piece);

    const outgoing: EngineEdge[] = [
      { id: 'e1', from: 'msg', to: 'bot', properties: {}, scope: null },
      { id: 'e2', from: 'msg', to: 'bot2', properties: {}, scope: null },
    ];
    (ctx.getOutgoing as any).mockReturnValue(outgoing);

    const node: EngineNode = { id: 'msg', type: 'chat-input', properties: {}, children: [], parent: null };
    const result = await processChatInput(node, { text: 'Hello' }, ctx);

    expect(result.targets).toHaveLength(2);
    expect(result.targets[0].edgeId).toBe('e1');
    expect(result.targets[1].edgeId).toBe('e2');
    expect(result.targets[0].payload.text).toBe('Hello');
    expect(result.targets[1].payload.text).toBe('Hello');
  });

  it('chat-input forwards to outgoing edges even when payload has no text', async () => {
    const ctx = buildContext();
    const piece: PiChatPiece = { id: 'msg', type: 'chat-input', does: 'test', properties: {} };
    ctx.pieces.set('msg', piece);

    const outgoing: EngineEdge[] = [
      { id: 'e1', from: 'msg', to: 'bot', properties: {}, scope: null },
    ];
    (ctx.getOutgoing as any).mockReturnValue(outgoing);

    const node: EngineNode = { id: 'msg', type: 'chat-input', properties: {}, children: [], parent: null };
    const result = await processChatInput(node, {}, ctx);

    // Must still forward to outgoing edges — not return targets: []
    expect(result.targets).toHaveLength(1);
    expect(result.targets[0].edgeId).toBe('e1');
  });

  it('chat-input forwards to outgoing edges when piece not found', async () => {
    const ctx = buildContext();
    // No piece registered for 'unknown'

    const outgoing: EngineEdge[] = [
      { id: 'e1', from: 'unknown', to: 'bot', properties: {}, scope: null },
    ];
    (ctx.getOutgoing as any).mockReturnValue(outgoing);

    const node: EngineNode = { id: 'unknown', type: 'chat-input', properties: {}, children: [], parent: null };
    const result = await processChatInput(node, { text: 'Hello' }, ctx);

    expect(result.targets).toHaveLength(1);
    expect(result.targets[0].edgeId).toBe('e1');
  });

  it('agent builds targets from outgoing edges', async () => {
    const mockService = createMockPiService();
    const ctx = buildContext({ piService: mockService });
    const piece: PiChatPiece = { id: 'bot', type: 'agent', does: 'test', properties: {} };
    ctx.pieces.set('bot', piece);

    const outgoing: EngineEdge[] = [
      { id: 'e1', from: 'bot', to: 'store', properties: {}, scope: null },
    ];
    (ctx.getOutgoing as any).mockReturnValue(outgoing);

    const node: EngineNode = { id: 'bot', type: 'agent', properties: {}, children: [], parent: null };
    const result = await processAgent(node, { text: 'Hello AI' }, ctx);

    expect(result.targets).toHaveLength(1);
    expect(result.targets[0].edgeId).toBe('e1');
    expect(result.targets[0].payload.role).toBe('assistant');
  });

  it('agent forwards to outgoing edges with no text', async () => {
    const ctx = buildContext();
    const piece: PiChatPiece = { id: 'bot', type: 'agent', does: 'test', properties: {} };
    ctx.pieces.set('bot', piece);

    const outgoing: EngineEdge[] = [
      { id: 'e1', from: 'bot', to: 'store', properties: {}, scope: null },
    ];
    (ctx.getOutgoing as any).mockReturnValue(outgoing);

    const node: EngineNode = { id: 'bot', type: 'agent', properties: {}, children: [], parent: null };
    const result = await processAgent(node, {}, ctx);

    // Must forward — not return targets: []
    expect(result.targets).toHaveLength(1);
    expect(result.targets[0].edgeId).toBe('e1');
  });

  it('agent forwards to outgoing edges when piece not found', async () => {
    const ctx = buildContext();

    const outgoing: EngineEdge[] = [
      { id: 'e1', from: 'unknown', to: 'store', properties: {}, scope: null },
    ];
    (ctx.getOutgoing as any).mockReturnValue(outgoing);

    const node: EngineNode = { id: 'unknown', type: 'agent', properties: {}, children: [], parent: null };
    const result = await processAgent(node, { text: 'Hello' }, ctx);

    expect(result.targets).toHaveLength(1);
    expect(result.targets[0].edgeId).toBe('e1');
  });

  it('chat-store builds targets from outgoing edges', async () => {
    const dataLayer = new ChatStore();
    const ctx = buildContext({ dataLayer });
    const piece: PiChatPiece = { id: 'history', type: 'chat-store', does: 'test', properties: {} };
    ctx.pieces.set('history', piece);
    dataLayer.init(['history']);

    const outgoing: EngineEdge[] = [
      { id: 'e1', from: 'history', to: 'ctrl', properties: {}, scope: null },
      { id: 'e2', from: 'history', to: 'bot', properties: {}, scope: null },
    ];
    (ctx.getOutgoing as any).mockReturnValue(outgoing);

    const node: EngineNode = { id: 'history', type: 'chat-store', properties: {}, children: [], parent: null };
    const result = await processChatStore(node, { role: 'assistant', text: 'Hello' }, ctx);

    expect(result.targets).toHaveLength(2);
    expect(result.targets[0].edgeId).toBe('e1');
    expect(result.targets[1].edgeId).toBe('e2');
    expect(result.targets[0].payload.messages).toHaveLength(1);
  });

  it('chat-store forwards when piece not found', async () => {
    const ctx = buildContext();

    const outgoing: EngineEdge[] = [
      { id: 'e1', from: 'unknown', to: 'bot', properties: {}, scope: null },
    ];
    (ctx.getOutgoing as any).mockReturnValue(outgoing);

    const node: EngineNode = { id: 'unknown', type: 'chat-store', properties: {}, children: [], parent: null };
    const result = await processChatStore(node, { text: 'data' }, ctx);

    expect(result.targets).toHaveLength(1);
    expect(result.targets[0].edgeId).toBe('e1');
  });

  it('session-control builds targets from outgoing edges', async () => {
    const ctx = buildContext();
    const piece: PiChatPiece = {
      id: 'ctrl',
      type: 'session-control',
      does: 'compact',
      properties: { command: 'abort' },
    };
    ctx.pieces.set('ctrl', piece);

    const outgoing: EngineEdge[] = [
      { id: 'e1', from: 'ctrl', to: 'bot', properties: {}, scope: null },
    ];
    (ctx.getOutgoing as any).mockReturnValue(outgoing);

    const node: EngineNode = { id: 'ctrl', type: 'session-control', properties: {}, children: [], parent: null };
    const result = await processSessionControl(node, { text: 'preserve me' }, ctx);

    // Always passes payload through — session control is a passthrough
    expect(result.targets).toHaveLength(1);
    expect(result.targets[0].edgeId).toBe('e1');
    expect(result.targets[0].payload).toEqual({ text: 'preserve me' });
  });

  it('session-control forwards when piece not found', async () => {
    const ctx = buildContext();

    const outgoing: EngineEdge[] = [
      { id: 'e1', from: 'unknown', to: 'bot', properties: {}, scope: null },
    ];
    (ctx.getOutgoing as any).mockReturnValue(outgoing);

    const node: EngineNode = { id: 'unknown', type: 'session-control', properties: {}, children: [], parent: null };
    const result = await processSessionControl(node, { text: 'data' }, ctx);

    expect(result.targets).toHaveLength(1);
    expect(result.targets[0].edgeId).toBe('e1');
  });

  it('grammar.processNode forwards unknown type to outgoing edges', async () => {
    const grammar = new PiServiceGrammar();
    const mockService = createMockPiService();
    (grammar as any).piService = mockService;

    // Register a piece with a type not in the grammar's type list
    grammar.pieces.set('mystery', { id: 'mystery', type: 'unknown-type', does: 'test', properties: {} } as any);

    // Set up outgoing edges
    (grammar as any).getOutgoingFn = (id: string) => [
      { id: 'e1', from: 'mystery', to: 'bot', properties: {}, scope: null },
    ];

    const node: EngineNode = { id: 'mystery', type: 'unknown-type', properties: {}, children: [], parent: null };
    const result = await grammar.processNode(node, { text: 'forward this' });

    // Unknown type must forward — not return targets: []
    expect(result.targets).toHaveLength(1);
    expect(result.targets[0].edgeId).toBe('e1');
    expect(result.targets[0].payload.text).toBe('forward this');
  });

  it('grammar.processNode forwards unknown piece to outgoing edges', async () => {
    const grammar = new PiServiceGrammar();
    const mockService = createMockPiService();
    (grammar as any).piService = mockService;

    // No piece registered for 'unknown'
    (grammar as any).getOutgoingFn = (id: string) => [
      { id: 'e1', from: 'unknown', to: 'bot', properties: {}, scope: null },
    ];

    const node: EngineNode = { id: 'unknown', type: 'chat-input', properties: {}, children: [], parent: null };
    const result = await grammar.processNode(node, { text: 'forward this' });

    // Unknown piece must forward — not return targets: []
    expect(result.targets).toHaveLength(1);
    expect(result.targets[0].edgeId).toBe('e1');
  });
});

// ── FULL FLOW TEST (Engine Integration) ─────────────────────

describe('Full Flow: inject → agent → store → events', () => {
  it('processes a message through the full graph', async () => {
    // Build grammar with mock service
    const grammar = new PiServiceGrammar();
    const mockService = createMockPiService();
    (grammar as any).piService = mockService;

    // Define pieces
    const pieces: PiChatPiece[] = [
      { id: 'msg', type: 'chat-input', does: 'User input', properties: { kind: 'text' } },
      { id: 'bot', type: 'agent', does: 'AI assistant', properties: {} },
      { id: 'history', type: 'chat-store', does: 'Chat history', properties: { persist: 'session' } },
    ];

    // Pre-load pieces for validation
    for (const p of pieces) grammar.pieces.set(p.id, p);

    // Initialize chat store
    grammar.dataLayer.init(pieces.filter(p => p.type === 'chat-store').map(p => p.id));

    // Create engine
    const engine = new GraphEngine();
    engine.registerGrammar(grammar);

    // Load blueprint
    const loadResult = engine.load({
      grammar: 'pi-chat',
      nodes: [
        { id: 'msg', type: 'chat-input', properties: {} },
        { id: 'bot', type: 'agent', properties: {} },
        { id: 'history', type: 'chat-store', properties: {} },
      ],
      edges: [
        { id: 'e1', from: 'msg', to: 'bot' },
        { id: 'e2', from: 'bot', to: 'history' },
      ],
    });

    expect(loadResult.success).toBe(true);

    // Wire getOutgoing
    (grammar as any).getOutgoingFn = (id: string) => engine.getOutgoing(id);

    // Subscribe to events
    const events: any[] = [];
    grammar.onEvent((e) => events.push(e));

    // Inject user message
    await engine.inject('msg', { text: 'What is Vict?' });

    // Verify prompt was called
    expect(mockService.prompt).toHaveBeenCalledWith('What is Vict?', expect.any(Object));

    // Verify data was written to store
    const stored = grammar.dataLayer.read('history');
    expect(stored).toHaveLength(1);
    expect(stored[0].text).toBe('Response to: What is Vict?');
  });

  it('processes session-control in the pipeline', async () => {
    const grammar = new PiServiceGrammar();
    const mockService = createMockPiService({
      getMessages: vi.fn(() => Array.from({ length: 100 }, (_, i) => ({ id: i }))),
    });
    (grammar as any).piService = mockService;

    const pieces: PiChatPiece[] = [
      { id: 'msg', type: 'chat-input', does: 'User input', properties: {} },
      { id: 'bot', type: 'agent', does: 'AI assistant', properties: {} },
      { id: 'history', type: 'chat-store', does: 'Chat history', properties: {} },
      { id: 'auto-compact', type: 'session-control', does: 'Auto compact', properties: { command: 'compact', threshold: 50 } },
    ];

    for (const p of pieces) grammar.pieces.set(p.id, p);
    grammar.dataLayer.init(pieces.filter(p => p.type === 'chat-store').map(p => p.id));

    const engine = new GraphEngine();
    engine.registerGrammar(grammar);

    const loadResult = engine.load({
      grammar: 'pi-chat',
      nodes: [
        { id: 'msg', type: 'chat-input', properties: {} },
        { id: 'bot', type: 'agent', properties: {} },
        { id: 'history', type: 'chat-store', properties: {} },
        { id: 'auto-compact', type: 'session-control', properties: {} },
      ],
      edges: [
        { id: 'e1', from: 'msg', to: 'bot' },
        { id: 'e2', from: 'bot', to: 'history' },
        { id: 'e3', from: 'history', to: 'auto-compact' },
      ],
    });

    expect(loadResult.success).toBe(true);
    (grammar as any).getOutgoingFn = (id: string) => engine.getOutgoing(id);

    await engine.inject('msg', { text: 'Hello' });

    // Compact should have been called (100 messages > 50 threshold)
    expect(mockService.compact).toHaveBeenCalled();

    // Verify data was stored
    const stored = grammar.dataLayer.read('history');
    expect(stored).toHaveLength(1);
  });
});
