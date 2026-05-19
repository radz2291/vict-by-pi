#!/usr/bin/env node
// ============================================================
// PI-SERVICE — Domain face for chat consumers
// ============================================================
//
// HTTP routes for sending messages and receiving streaming AI
// responses. Callers don't know about nodes, edges, or graphs.
// They send text, they get AI text back.
//
// Routes:
//   POST /chat    { text, images? } → SSE stream
//   GET  /status                       → session state
//   POST /abort                        → cancel streaming
//
// Run: cd pi-service && npx tsx serve.ts [--port 4321]

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boot } from '@vict/runtime';
import { createPiServiceEntry } from './src/boot-factory.js';
import type { PiChatEvent } from './src/types.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

// ── Args ────────────────────────────────────────────────────

const args = process.argv.slice(2);
let port = parseInt(process.env.PORT ?? '4321', 10);

for (let i = 0; i < args.length; i++) {
  if (args[i] === '--port' && args[i + 1]) port = parseInt(args[++i], 10);
  else if (args[i] === '--help' || args[i] === '-h') {
    console.log(`Usage: npx tsx serve.ts [--port 4321]`);
    process.exit(0);
  }
}

// ── Boot ────────────────────────────────────────────────────

console.log('Booting pi-service...');

const blueprintYaml = readFileSync(resolve(__dirname, 'pi-chat.yaml'), 'utf-8');

// Resolve model from blueprint properties
const { ModelRegistry, AuthStorage } = await import('@earendil-works/pi-coding-agent');
const authStorage = AuthStorage.create();
const modelRegistry = ModelRegistry.create(authStorage);

// Parse blueprint first to get model spec from agent piece
const rawEntry = createPiServiceEntry({ blueprintYaml });
const modelSpec = (rawEntry.parsedBlueprint.pieces as any[]).find((p: any) => p.type === 'agent')?.properties?.model;
const model = modelSpec ? await modelRegistry.find(modelSpec.split('/')[0], modelSpec.split('/')[1]) : undefined;

// Re-create with model resolved
const entry = model
  ? createPiServiceEntry({ blueprintYaml, piServiceConfig: { cwd: process.cwd(), agentDir: `${process.env.HOME}/.pi/agent`, model, modelRegistry } })
  : rawEntry;

const app = await boot({
  grammar: entry.grammar,
  parsedBlueprint: entry.parsedBlueprint,
});
app.setFlow('Chat');

console.log('Ready.');

// ── Server ──────────────────────────────────────────────────

const server = createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

  const url = new URL(req.url ?? '/', `http://${req.headers.host}`);

  try {
    if (url.pathname === '/chat' && req.method === 'POST') return await handleChat(req, res);
    if (url.pathname === '/status' && req.method === 'GET') return handleStatus(res);
    if (url.pathname === '/abort' && req.method === 'POST') return await handleAbort(res);
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: `Not found: ${req.method} ${url.pathname}` }));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: message }));
    }
  }
});

// ── POST /chat → SSE stream ────────────────────────────────
//
// Subscribes to grammar events before injecting, so text deltas
// arrive in real-time as the Pi SDK streams them. The inject
// awaits the full graph execution (chat-input → agent → store →
// session-control), then sends "done" and closes.

async function handleChat(req: IncomingMessage, res: ServerResponse) {
  const body = await readBody(req);
  let parsed: any;
  try { parsed = JSON.parse(body); } catch { parsed = {}; }

  const text = parsed.text;
  if (!text) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Missing required field: text' }));
    return;
  }

  console.log(`\n← ${text}`);

  // SSE headers
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
  });

  // Forward grammar events → SSE as they arrive
  const unsub = app.onGrammarEvent((event: PiChatEvent) => {
    const sse = toSSE(event);
    if (sse) res.write(`data: ${JSON.stringify(sse)}\n\n`);
  });

  // Handle client disconnect
  const onClose = () => { unsub(); };
  req.on('close', onClose);

  try {
    await app.inject('user-msg', { text, images: parsed.images });
  } catch (err: any) {
    res.write(`data: ${JSON.stringify({ type: 'error', error: err.message })}\n\n`);
  }

  req.off('close', onClose);
  unsub();

  res.write(`data: ${JSON.stringify({ type: 'done' })}\n\n`);
  res.end();

  console.log('→ done');
}

function toSSE(event: PiChatEvent): object | null {
  switch (event.type) {
    case 'text-start':     return { type: 'text-start' };
    case 'text-delta':     return { type: 'text', content: event.payload?.delta };
    case 'text-end':       return { type: 'text-end' };
    case 'thinking-start': return { type: 'thinking-start' };
    case 'thinking-delta': return { type: 'thinking', content: event.payload?.delta };
    case 'thinking-end':   return { type: 'thinking-end' };
    case 'tool-start':     return { type: 'tool-use', name: event.payload?.toolName };
    case 'tool-end':       return { type: 'tool-result', name: event.payload?.toolName, error: !!event.payload?.isError };
    case 'agent-start':    return { type: 'start' };
    case 'agent-end':      return { type: 'finish' };
    case 'turn-start':     return { type: 'turn-start' };
    case 'turn-end':       return { type: 'turn-end' };
    case 'retry-start':    return { type: 'retry-start' };
    case 'retry-end':      return { type: 'retry-end' };
    default:               return null;
  }
}

// ── GET /status ─────────────────────────────────────────────

function handleStatus(res: ServerResponse) {
  const g = entry.grammar;
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({
    sessionId: g.sessionId || '(no session)',
    model: g.model ? `${g.model.provider}/${g.model.id}` : null,
    thinkingLevel: g.thinkingLevel,
    isStreaming: g.isStreaming,
    messageCount: g.messages.length,
  }));
}

// ── POST /abort ─────────────────────────────────────────────

async function handleAbort(res: ServerResponse) {
  await entry.grammar.abort();
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ ok: true }));
}

// ── Helpers ─────────────────────────────────────────────────

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', chunk => data += chunk);
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

// ── Start ───────────────────────────────────────────────────

server.listen(port, () => {
  console.log(`\nPi-service on http://localhost:${port}`);
  console.log(`POST /chat { "text": "..." }  → SSE stream`);
  console.log(`GET  /status                  → session state`);
  console.log(`POST /abort                   → cancel streaming`);
});

// Graceful shutdown
process.on('SIGINT', () => {
  console.log('\nShutting down...');
  entry.grammar.dispose();
  server.close();
  process.exit(0);
});
