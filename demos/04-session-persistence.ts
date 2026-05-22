// ============================================================
// Session Persistence Demo — Save, close, reopen old conversation
// ============================================================
//
// Step 1: Create a session, chat, close it
// Step 2: Reopen the same session, continue chatting
// Step 3: List all saved sessions

import { PiServiceGrammar } from '../src/index.js';
import type { PiChatEvent, PiChatPiece } from '../src/index.js';
import { GraphEngine } from '@vict/engine';
import { SessionManager } from '@earendil-works/pi-coding-agent';

const SESSION_DIR = '/tmp/vict-pi-sessions';

function buildBlueprint() {
  const pieces: PiChatPiece[] = [
    { id: 'user-msg', type: 'chat-input', does: 'User input', properties: { kind: 'text' } },
    { id: 'assistant', type: 'agent', does: 'AI assistant', properties: {} },
    { id: 'history', type: 'chat-store', does: 'History', properties: { persist: 'session' } },
  ];
  const nodes = pieces.map(p => ({ id: p.id, type: p.type, properties: p.properties }));
  const edges = [
    { id: 'e1', from: 'user-msg', to: 'assistant', properties: {}, scope: 'Chat' },
    { id: 'e2', from: 'assistant', to: 'history', properties: {}, scope: 'Chat' },
  ];
  return { pieces, engine: { grammar: 'pi-chat', nodes, edges } };
}

function bootGrammar(sessionManager: any) {
  const grammar = new PiServiceGrammar({
    cwd: process.cwd(),
    agentDir: `${process.env.HOME}/.pi/agent`,
    sessionManager,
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

  return { grammar, engine, blueprint };
}

async function chat(engine: any, text: string) {
  process.stdout.write(`\n👤 You: ${text}\n🤖 Assistant: `);
  await engine.inject('user-msg', { text });
  console.log('');
}

async function main() {
  console.log('═══════════════════════════════════════════════════');
  console.log('  Session Persistence — Save & Reopen Conversation');
  console.log('═══════════════════════════════════════════════════\n');

  // ── Step 1: Create new persistent session ─────────────────
  console.log('═══ Step 1: Create & Save Session ═══\n');

  const sessionManager = SessionManager.create(SESSION_DIR);
  const { grammar: g1, engine: e1, blueprint: bp } = bootGrammar(sessionManager);

  // Wire streaming
  g1.onEvent((event: PiChatEvent) => {
    if (event.type === 'text-delta') process.stdout.write(event.payload?.delta ?? '');
  });

  await g1.boot(
    { pieces: bp.pieces, flows: [], effects: [] },
    (id: string) => e1.getOutgoing(id)
  );

  const sessionId = g1.sessionId;
  const sessionFile = g1.sessionFile;
  console.log(`Session created: ${sessionId}`);
  console.log(`Session file: ${sessionFile}\n`);

  await chat(e1, 'My name is Bob and I am building a game called Starfall. Remember this.');
  await chat(e1, 'What is my name and what am I building?');

  console.log(`\nMessages in conversation: ${g1.messages.length}`);

  // Save session file path for reopening
  const savedFile = g1.sessionFile;
  console.log(`\n💾 Saving session to: ${savedFile}`);

  g1.dispose();
  console.log('Session closed.\n');

  // ── Step 2: Reopen the old session ────────────────────────
  console.log('═══ Step 2: Reopen Old Session ═══\n');

  const sm2 = SessionManager.open(savedFile!);
  const { grammar: g2, engine: e2, blueprint: bp2 } = bootGrammar(sm2);

  g2.onEvent((event: PiChatEvent) => {
    if (event.type === 'text-delta') process.stdout.write(event.payload?.delta ?? '');
  });

  await g2.boot(
    { pieces: bp2.pieces, flows: [], effects: [] },
    (id: string) => e2.getOutgoing(id)
  );

  console.log(`Session reopened: ${g2.sessionId}`);
  console.log(`History loaded: ${g2.messages.length} messages\n`);

  // Print the loaded history
  console.log('─── Loaded History ───');
  for (const msg of g2.messages) {
    const icon = msg.role === 'user' ? '👤' : '🤖';
    let text = '';
    if (typeof msg.content === 'string') text = msg.content;
    else if (Array.isArray(msg.content)) {
      const tb = msg.content.find((b: any) => b.type === 'text');
      if (tb) text = tb.text;
    }
    const preview = text.length > 100 ? text.slice(0, 100) + '...' : text;
    console.log(`  ${icon} [${msg.role}]: ${preview}`);
  }

  // Continue the conversation — it should remember Bob and Starfall
  console.log('\n─── Continuing Conversation ───');
  await chat(e2, 'Do you still remember my name and what game I am building? Answer briefly.');

  console.log(`\nTotal messages now: ${g2.messages.length}`);

  g2.dispose();

  // ── Step 3: List all sessions ─────────────────────────────
  console.log('\n═══ Step 3: List Sessions ═══\n');

  const sessions = await SessionManager.list(SESSION_DIR);
  console.log(`Saved sessions in ${SESSION_DIR}:`);
  for (const s of sessions) {
    console.log(`  📁 ${s.id} — ${s.entries ?? '?'} entries`);
  }

  console.log('\n═══════════════════════════════════════════════════');
  console.log('  ✅ Session Persistence Works');
  console.log('═══════════════════════════════════════════════════');
}

main().catch(err => {
  console.error('Failed:', err);
  process.exit(1);
});
