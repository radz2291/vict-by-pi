// ============================================================
// History Demo — Multi-turn conversation with real Pi SDK
// ============================================================

import { PiServiceGrammar } from '../src/index.js';
import type { PiChatEvent, PiChatPiece } from '../src/index.js';
import { GraphEngine } from '@vict/engine';

function buildBlueprint() {
  const pieces: PiChatPiece[] = [
    { id: 'user-msg', type: 'chat-input', does: 'User message entry point', properties: { kind: 'text' } },
    { id: 'assistant', type: 'agent', does: 'AI assistant', properties: {} },
    { id: 'history', type: 'chat-store', does: 'Conversation history', properties: { persist: 'session' } },
  ];

  const nodes = pieces.map(p => ({ id: p.id, type: p.type, properties: p.properties }));
  const edges = [
    { id: 'e1', from: 'user-msg', to: 'assistant', properties: {}, scope: 'Chat' },
    { id: 'e2', from: 'assistant', to: 'history', properties: {}, scope: 'Chat' },
  ];

  return { pieces, engine: { grammar: 'pi-chat', nodes, edges } };
}

async function main() {
  console.log('═══════════════════════════════════════════════');
  console.log('  History Demo — Multi-turn Conversation');
  console.log('═══════════════════════════════════════════════\n');

  // Boot
  const grammar = new PiServiceGrammar({
    cwd: process.cwd(),
    agentDir: `${process.env.HOME}/.pi/agent`,
  });

  const blueprint = buildBlueprint();
  for (const p of blueprint.pieces) grammar.pieces.set(p.id, p);
  for (const piece of blueprint.pieces) {
    if (piece.type === 'chat-store') {
      grammar.dataLayer.init([{ ...piece, type: 'store' }]);
    }
  }

  const engine = new GraphEngine();
  engine.registerGrammar(grammar);
  engine.load(blueprint.engine);

  await grammar.boot(
    { pieces: blueprint.pieces, flows: [], effects: [] },
    (id: string) => engine.getOutgoing(id)
  );

  console.log(`Session: ${grammar.sessionId}`);
  console.log(`Model: ${grammar.model?.provider}/${grammar.model?.id}\n`);

  // Subscribe to streaming
  grammar.onEvent((event: PiChatEvent) => {
    if (event.type === 'text-delta') process.stdout.write(event.payload?.delta ?? '');
  });

  // ── Turn 1 ────────────────────────────────────────────────
  console.log('─── Turn 1 ───');
  console.log('\n👤 User: My name is Alice. I work on a framework called Vict.');
  console.log('\n🤖 Assistant: ');
  await engine.inject('user-msg', { text: 'My name is Alice. I work on a framework called Vict. Remember that.' });
  console.log('\n');

  // ── Turn 2 ────────────────────────────────────────────────
  console.log('─── Turn 2 ───');
  console.log('\n👤 User: What is my name?');
  console.log('\n🤖 Assistant: ');
  await engine.inject('user-msg', { text: 'What is my name? Do you remember anything about me?' });
  console.log('\n');

  // ── Turn 3 ────────────────────────────────────────────────
  console.log('─── Turn 3 ───');
  console.log('\n👤 User: What framework do I work on?');
  console.log('\n🤖 Assistant: ');
  await engine.inject('user-msg', { text: 'What framework do I work on? Give me a one-sentence answer.' });
  console.log('\n');

  // ── Show History ──────────────────────────────────────────
  console.log('═══════════════════════════════════════════════');
  console.log('  Conversation History (SDK)');
  console.log('═══════════════════════════════════════════════\n');

  const sdkMessages = grammar.messages;
  console.log(`Pi SDK messages: ${sdkMessages.length}\n`);

  for (const msg of sdkMessages) {
    const role = msg.role === 'user' ? '👤' : '🤖';
    let text = '';
    if (typeof msg.content === 'string') {
      text = msg.content;
    } else if (Array.isArray(msg.content)) {
      const textBlock = msg.content.find((b: any) => b.type === 'text');
      if (textBlock) text = textBlock.text;
    }
    const preview = text.length > 120 ? text.slice(0, 120) + '...' : text;
    console.log(`  ${role} [${msg.role}]: ${preview}`);
  }

  // ── Show Data Layer ───────────────────────────────────────
  console.log('\n═══════════════════════════════════════════════');
  console.log('  Chat Store (Data Layer)');
  console.log('═══════════════════════════════════════════════\n');

  const storeMessages = grammar.dataLayer.read('history');
  console.log(`Stored messages: ${storeMessages.length}\n`);

  for (const msg of storeMessages) {
    const preview = msg.text.length > 120 ? msg.text.slice(0, 120) + '...' : msg.text;
    console.log(`  [${msg.role}]: ${preview}`);
  }

  // ── Comparison ────────────────────────────────────────────
  console.log('\n═══════════════════════════════════════════════');
  console.log('  Comparison');
  console.log('═══════════════════════════════════════════════\n');
  console.log(`  SDK messages (full conversation): ${sdkMessages.length}`);
  console.log(`  Data layer (graph edge outputs):  ${storeMessages.length}`);
  console.log(`  Difference: SDK has ${sdkMessages.length - storeMessages.length} more messages (user turns, system messages, tool calls)`);

  grammar.dispose();
  console.log('\n✅ Done');
}

main().catch(err => {
  console.error('Failed:', err);
  process.exit(1);
});
