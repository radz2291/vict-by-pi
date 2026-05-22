// ============================================================
// E2E Demo — Pi Chat wired into the Vict engine
// ============================================================
//
// Run: npx tsx demo.ts
//
// Demonstrates:
// 1. Building the grammar with a mock Pi SDK
// 2. Loading the pi-chat.yaml blueprint
// 3. Injecting a user message through the graph
// 4. Observing events and stored results

import { PiServiceGrammar } from '../src/index.js';
import type { PiChatEvent, PiServiceInterface, PiPromptResult, PiChatPiece } from '../src/index.js';
import { GraphEngine } from '@vict/engine';

// ── Mock Pi Service (simulates Pi SDK without API keys) ─────

function createMockPiService(): PiServiceInterface {
  return {
    prompt: async (text: string): Promise<PiPromptResult> => {
      // Simulate a response
      return {
        text: `🤖 I received your message: "${text}". This is a mock response from the Pi SDK service.`,
        messages: [
          { role: 'user', content: text },
          { role: 'assistant', content: `🤖 Mock response to: "${text}"` },
        ],
      };
    },
    steer: async () => {},
    followUp: async () => {},
    abort: async () => {},
    setModel: async () => {},
    setThinkingLevel: () => {},
    cycleModel: async () => undefined,
    cycleThinkingLevel: () => undefined,
    getModel: () => ({ id: 'mock-model' }),
    getThinkingLevel: () => 'medium',
    getAvailableModels: async () => [],
    findModel: () => undefined,
    compact: async () => ({ success: true }),
    abortCompaction: () => {},
    getSessionId: () => 'demo-session',
    getSessionFile: () => undefined,
    isStreaming: () => false,
    getMessages: () => [],
    getAgent: () => ({}),
    replaceMessages: () => {},
    replaceTools: () => {},
    waitForIdle: async () => {},
    navigateTree: async () => ({ cancelled: false }),
    getEntries: () => [],
    getTree: () => [],
    getPath: () => [],
    getLeafEntry: () => undefined,
    getEntry: () => undefined,
    getChildren: () => [],
    getLabel: () => undefined,
    setLabel: () => {},
    branch: () => {},
    branchWithSummary: () => {},
    createBranchedSession: () => '',
    newSession: async () => {},
    switchSession: async () => {},
    fork: async () => {},
    importFromJsonl: async () => {},
    listSessions: async () => [],
    listAllSessions: async () => [],
    flushSettings: async () => {},
    drainSettingsErrors: () => [],
    dispose: () => {},
    subscribe: () => () => {},
  };
}

// ── Parse Blueprint (inline for demo) ──────────────────────

function parsePiChatBlueprint() {
  const pieces: PiChatPiece[] = [
    { id: 'user-msg', type: 'chat-input', does: 'User message entry point', properties: { kind: 'text' } },
    { id: 'assistant', type: 'agent', does: 'AI assistant powered by Pi SDK', properties: {} },
    { id: 'history', type: 'chat-store', does: 'Conversation history', properties: { persist: 'session' } },
    { id: 'auto-compact', type: 'session-control', does: 'Auto-compact long conversations', properties: { command: 'compact', threshold: 80 } },
  ];

  const nodes = pieces.map(p => ({ id: p.id, type: p.type, properties: p.properties }));

  const edges = [
    { id: 'e1', from: 'user-msg', to: 'assistant', properties: { carries: 'user-message' }, scope: 'Chat' },
    { id: 'e2', from: 'assistant', to: 'history', properties: { carries: 'assistant-response' }, scope: 'Chat' },
    { id: 'e3', from: 'history', to: 'auto-compact', properties: { carries: 'check-length' }, scope: 'Chat' },
  ];

  return { pieces, engine: { grammar: 'pi-chat', nodes, edges } };
}

// ── Main Demo ───────────────────────────────────────────────

async function main() {
  console.log('═══════════════════════════════════════════');
  console.log('  Pi Service E2E Demo');
  console.log('═══════════════════════════════════════════\n');

  // 1. Create grammar with mock service
  console.log('1. Creating PiServiceGrammar...');
  const grammar = new PiServiceGrammar();
  const mockService = createMockPiService();
  (grammar as any).piService = mockService;

  // 2. Parse blueprint (inline)
  console.log('2. Building pi-chat blueprint...');
  const parsed = parsePiChatBlueprint();
  console.log(`   Found ${parsed.pieces.length} pieces, ${parsed.engine.edges.length} edges`);

  // 3. Pre-load pieces for validation
  console.log('3. Pre-loading pieces...');
  for (const p of parsed.pieces) {
    grammar.pieces.set(p.id, p);
  }

  // Initialize data layer
  for (const piece of parsed.pieces) {
    if (piece.type === 'chat-store') {
      grammar.dataLayer.init([{ ...piece, type: 'store' }]);
    }
  }

  // 4. Create engine and load
  console.log('4. Loading into engine...');
  const engine = new GraphEngine();
  engine.registerGrammar(grammar);

  const loadResult = engine.load(parsed.engine);
  if (!loadResult.success) {
    console.error('Load failed:', loadResult.errors);
    process.exit(1);
  }
  console.log(`   Loaded ${loadResult.nodeCount} nodes, ${loadResult.edgeCount} edges`);

  // Wire getOutgoing
  (grammar as any).getOutgoingFn = (id: string) => engine.getOutgoing(id);

  // 5. Subscribe to grammar events
  console.log('\n5. Subscribing to events...\n');
  const events: PiChatEvent[] = [];
  grammar.onEvent((event) => {
    events.push(event);
    switch (event.type) {
      case 'agent-start':
        console.log('   🚀 Agent started processing...');
        break;
      case 'text-delta':
        process.stdout.write(event.payload?.delta ?? '');
        break;
      case 'agent-end':
        console.log('\n   ✅ Agent finished');
        break;
      default:
        console.log(`   📡 Event: ${event.type}`);
    }
  });

  // 6. Subscribe to engine events
  engine.onEvent((event) => {
    switch (event.type) {
      case 'node-processed':
        console.log(`   ⚙️  Processed node: ${event.nodeId}`);
        break;
      case 'flow-done':
        console.log(`   🏁 Flow complete\n`);
        break;
    }
  });

  // 7. Send a message!
  console.log('6. Sending user message: "What is the Vict framework?"\n');
  console.log('─── Graph Execution ───');

  await engine.inject('user-msg', { text: 'What is the Vict framework?' });

  // 8. Check results
  console.log('─── Results ───');

  const history = grammar.dataLayer.read('history');
  console.log(`\nStored messages: ${history.length}`);
  for (const msg of history) {
    console.log(`  [${msg.role}] ${msg.text}`);
  }

  console.log(`\nGrammar events emitted: ${events.length}`);
  const eventTypes = events.map(e => e.type);
  console.log(`  Event types: ${eventTypes.join(', ')}`);

  // 9. Show graph structure
  console.log('\n─── Graph Structure ───');
  console.log('  user-msg (chat-input) → assistant (agent) → history (chat-store) → auto-compact (session-control)');
  console.log(`  Nodes: ${parsed.pieces.map(p => `${p.id} [${p.type}]`).join(', ')}`);
  console.log(`  Edges: ${parsed.engine.edges.map((e: any) => `${e.from} → ${e.to}`).join(', ')}`);

  console.log('\n═══════════════════════════════════════════');
  console.log('  ✅ E2E Demo Complete');
  console.log('═══════════════════════════════════════════');
}

main().catch(console.error);
