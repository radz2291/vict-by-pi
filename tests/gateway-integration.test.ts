// ============================================================
// INTEGRATION TEST — pi-service booted through runtime, served via gateway
// ============================================================
//
// Verifies the full chain: parseBlueprint → createPiServiceEntry → boot → serve
// Uses mock PiService (no real API calls).

import { describe, it, expect, vi, afterEach } from 'vitest';
import { boot } from '@vict/runtime';
import { serve } from '@vict/gateway';
import { createPiServiceEntry } from '../src/boot-factory.js';
import type { PiServiceInterface, PiPromptResult } from '../src/types.js';
import type { GatewayInstance } from '@vict/gateway';
import fs from 'fs';
import path from 'path';

// ── Fixtures ────────────────────────────────────────────────

const BLUEPRINT_YAML = `
app:
  name: Test Chat
  description: Test pi-chat app

grammar: pi-chat

fusion:
  pool:
    - id: user-msg
      type: chat-input
      does: User message entry point
      kind: text

    - id: assistant
      type: agent
      does: AI assistant
      properties:
        model: anthropic/claude-sonnet-4
        thinkingLevel: medium
        tools: coding

    - id: history
      type: chat-store
      does: Conversation history
      properties:
        persist: session

    - id: auto-compact
      type: session-control
      does: Auto-compact
      properties:
        command: compact
        threshold: 80

  flows:
    - name: Chat
      does: Send and receive messages
      connections:
        - from: user-msg
          to: assistant
          carries: user-message
        - from: assistant
          to: history
          carries: assistant-response
        - from: history
          to: auto-compact
          carries: check-length
`;

// ── Mock PiService ──────────────────────────────────────────

function createMockPiService(): PiServiceInterface {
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
    getThinkingLevel: vi.fn(() => 'medium'),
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
    // boot is called by grammar.boot() — must resolve
    boot: vi.fn(async () => {}),
    setEventForwarder: vi.fn(),
  };
}

// ── Helpers ─────────────────────────────────────────────────

let gateway: GatewayInstance | null = null;

afterEach(() => {
  if (gateway) {
    gateway.close();
    gateway = null;
  }
});

async function setup(): Promise<{ url: string }> {
  const entry = createPiServiceEntry({
    blueprintYaml: BLUEPRINT_YAML,
    piServiceOverrides: createMockPiService(),
  });

  const app = await boot({
    grammar: entry.grammar,
    parsedBlueprint: entry.parsedBlueprint,
  });

  app.setFlow('Chat');
  gateway = await serve(app, { port: 0 });
  return { url: gateway.url };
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

// ── Tests ───────────────────────────────────────────────────

describe('Pi-Service + Gateway Integration', () => {

  it('GET /describe returns grammar schema', async () => {
    const { url } = await setup();
    const result = await get(`${url}/describe`);

    expect(result.id).toBe('pi-chat');
    expect(result.types).toContain('chat-input');
    expect(result.types).toContain('agent');
    expect(result.types).toContain('chat-store');
    expect(result.types).toContain('session-control');
    expect(result.validConnections.length).toBeGreaterThan(0);
  });

  it('GET /inspect returns full state', async () => {
    const { url } = await setup();
    const result = await get(`${url}/inspect`);

    expect(result.grammar).toBeDefined();
    expect(result.grammar.id).toBe('pi-chat');
    expect(result.pieces).toHaveLength(4);
    expect(result.flows).toHaveLength(1);
    expect(result.flows[0].name).toBe('Chat');
    expect(result.dataStores).toBeDefined();
    expect(result.errors).toEqual([]);
  });

  it('GET /inspect shows pieces with flat properties (no double-wrapping)', async () => {
    const { url } = await setup();
    const result = await get(`${url}/inspect`);

    const assistant = result.pieces.find((p: any) => p.id === 'assistant');
    expect(assistant).toBeDefined();
    // Properties should be flat — no nested properties.properties
    expect(assistant.model).toBe('anthropic/claude-sonnet-4');
    expect(assistant.thinkingLevel).toBe('medium');
    expect(assistant.tools).toBe('coding');
    // Should NOT have properties.properties
    expect((assistant as any).properties).toBeUndefined();
  });

  it('POST /execute injects into chat-input and returns result', async () => {
    const { url } = await setup();
    const result = await post(`${url}/execute`, {
      nodeId: 'user-msg',
      payload: { text: 'Hello!' },
    });

    expect(result.success).toBe(true);
    expect(result.events.length).toBeGreaterThan(0);
    expect(result.duration).toBeGreaterThanOrEqual(0);
  });

  it('GET /event-log returns recorded events', async () => {
    const { url } = await setup();

    // Execute first to generate events
    await post(`${url}/execute`, {
      nodeId: 'user-msg',
      payload: { text: 'Hello!' },
    });

    const log = await get(`${url}/event-log`);
    expect(Array.isArray(log)).toBe(true);
    expect(log.length).toBeGreaterThan(0);
  });

  it('DELETE /event-log clears the log', async () => {
    const { url } = await setup();

    // Generate events
    await post(`${url}/execute`, {
      nodeId: 'user-msg',
      payload: { text: 'Hello!' },
    });

    // Clear
    const clearResult = await fetch(`${url}/event-log`, { method: 'DELETE' });
    expect((await clearResult.json()).ok).toBe(true);

    // Verify empty
    const log = await get(`${url}/event-log`);
    expect(log).toEqual([]);
  });

  it('POST /check validates a proposed blueprint', async () => {
    const { url } = await setup();

    // Check requires a checkParser — boot without one means check should fail
    const result = await post(`${url}/check`, {
      yaml: BLUEPRINT_YAML,
    });

    // check() should either succeed or return a clear error
    // Since we didn't provide checkParser, it should error
    expect(result.error).toBeDefined();
  });

  it('unknown route returns error', async () => {
    const { url } = await setup();
    const result = await get(`${url}/unknown`);

    expect(result.error).toContain('Unknown route');
  });
});
