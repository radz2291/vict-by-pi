// ============================================================
// E2E Demo — Pi Chat with REAL Pi SDK
// ============================================================
//
// Run: cd pi-service && npx tsx demo-real.ts
//
// Uses the actual Pi SDK with your configured API keys.
// Sends a real prompt through the Vict graph and streams back.

import { PiServiceGrammar } from '../src/index.js';
import type { PiChatEvent, PiChatPiece } from '../src/index.js';
import { GraphEngine } from '@vict/engine';

// ── Parse Blueprint ─────────────────────────────────────────

function buildBlueprint() {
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

// ── Main ────────────────────────────────────────────────────

async function main() {
  console.log('═══════════════════════════════════════════');
  console.log('  Pi Service E2E Demo — REAL Pi SDK');
  console.log('═══════════════════════════════════════════\n');

  // 1. Create grammar with REAL Pi SDK
  console.log('1. Creating PiServiceGrammar with real Pi SDK...');
  const grammar = new PiServiceGrammar({
    cwd: process.cwd(),
    agentDir: `${process.env.HOME}/.pi/agent`,
  });

  // 2. Build blueprint
  console.log('2. Building pi-chat blueprint...');
  const blueprint = buildBlueprint();
  console.log(`   ${blueprint.pieces.length} pieces, ${blueprint.engine.edges.length} edges`);

  // 3. Pre-load pieces
  for (const p of blueprint.pieces) grammar.pieces.set(p.id, p);

  // Init data layer
  for (const piece of blueprint.pieces) {
    if (piece.type === 'chat-store') {
      grammar.dataLayer.init([{ ...piece, type: 'store' }]);
    }
  }

  // 4. Create engine and load
  const engine = new GraphEngine();
  engine.registerGrammar(grammar);

  const loadResult = engine.load(blueprint.engine);
  if (!loadResult.success) {
    console.error('Load failed:', loadResult.errors);
    process.exit(1);
  }
  console.log(`   Loaded ${loadResult.nodeCount} nodes, ${loadResult.edgeCount} edges`);

  // 5. Boot the real Pi SDK session
  console.log('3. Booting Pi SDK session...');
  await grammar.boot(
    { pieces: blueprint.pieces, flows: [], effects: [] },
    (id: string) => engine.getOutgoing(id)
  );
  console.log(`   Session: ${grammar.sessionId}`);
  console.log(`   Model: ${grammar.model?.provider ?? '?'}/${grammar.model?.id ?? '?'}`);

  // 6. Subscribe to streaming events
  console.log('\n4. Subscribing to streaming events...\n');
  grammar.onEvent((event: PiChatEvent) => {
    switch (event.type) {
      case 'agent-start':
        console.log('   🚀 Agent started...\n');
        break;
      case 'text-delta':
        process.stdout.write(event.payload?.delta ?? '');
        break;
      case 'thinking-delta':
        // Show thinking in dim
        process.stdout.write('\x1b[2m' + (event.payload?.delta ?? '') + '\x1b[0m');
        break;
      case 'tool-start':
        console.log(`\n   🔧 Tool: ${event.payload?.toolName}`);
        break;
      case 'tool-end':
        console.log(`   🔧 Tool done (${event.payload?.isError ? 'error' : 'ok'})`);
        break;
      case 'agent-end':
        console.log('\n   ✅ Agent finished');
        break;
      case 'turn-start':
        break;
      case 'turn-end':
        break;
      default:
        console.log(`   📡 ${event.type}`);
    }
  });

  // 7. Send a real message through the graph
  console.log('5. Sending message through Vict graph...\n');
  console.log('─── Response ───\n');

  await engine.inject('user-msg', { text: 'Explain what a graph execution engine is in 3 sentences. Be detailed.' });

  // 8. Show stored results
  console.log('\n─── Results ───');
  const history = grammar.dataLayer.read('history');
  console.log(`\nStored messages: ${history.length}`);
  for (const msg of history) {
    const text = msg.text.length > 100 ? msg.text.slice(0, 100) + '...' : msg.text;
    console.log(`  [${msg.role}] ${text}`);
  }

  // 9. Show grammar state
  console.log(`\nStreaming: ${grammar.isStreaming}`);
  console.log(`Session messages: ${grammar.messages.length}`);

  // Cleanup
  grammar.dispose();

  console.log('\n═══════════════════════════════════════════');
  console.log('  ✅ E2E Demo Complete — Real Pi SDK');
  console.log('═══════════════════════════════════════════');
}

main().catch(err => {
  console.error('Demo failed:', err);
  process.exit(1);
});
