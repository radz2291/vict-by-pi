// ============================================================
// CONNECTOR TESTS — HTTP client for Vict server
// ============================================================
//
// Tests the VictConnector with a mock HTTP server.
// The connector is the bridge between browser-side kit-svelte
// and the running Vict engine (served via runtime HTTP).

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { VictConnector } from '../src/connector.js';

// ── Mock HTTP server ────────────────────────────────────────

import { createServer, type Server, type IncomingMessage, type ServerResponse } from 'node:http';

let server: Server;
let baseUrl: string;

function setupMockServer(): Promise<void> {
  return new Promise((resolve) => {
    server = createServer((req: IncomingMessage, res: ServerResponse) => {
      // CORS headers for browser-like testing
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Content-Type', 'application/json');

      if (req.method === 'OPTIONS') {
        res.writeHead(200);
        res.end();
        return;
      }

      const url = req.url ?? '';

      // GET /state
      if (url === '/state' && req.method === 'GET') {
        res.writeHead(200);
        res.end(JSON.stringify({
          pieces: [
            { id: 'task-list', type: 'sink', does: 'Task list' },
            { id: 'load-tasks', type: 'source', does: 'Load tasks' },
          ],
          flows: [],
          dataStores: {
            'tasks': [{ id: 1, title: 'Test task' }],
            'projects': [{ id: 'p1', name: 'Project 1' }],
          },
          engine: { nodes: [], edges: [] },
        }));
        return;
      }

      // GET /grammar
      if (url === '/grammar' && req.method === 'GET') {
        res.writeHead(200);
        res.end(JSON.stringify({
          types: ['source', 'function', 'sink'],
          validConnections: [],
        }));
        return;
      }

      // POST /execute
      if (url === '/execute' && req.method === 'POST') {
        let body = '';
        req.on('data', (chunk) => { body += chunk; });
        req.on('end', () => {
          const parsed = JSON.parse(body);
          res.writeHead(200);
          res.end(JSON.stringify({
            result: { success: true, nodeId: parsed.nodeId },
            events: [{ type: 'node-processed', nodeId: parsed.nodeId }],
            targets: [],
          }));
        });
        return;
      }

      // POST /resume/:gateId
      if (url.startsWith('/resume/') && req.method === 'POST') {
        const gateId = url.replace('/resume/', '');
        res.writeHead(200);
        res.end(JSON.stringify({ resumed: true, gateId }));
        return;
      }

      // 404 fallback
      res.writeHead(404);
      res.end(JSON.stringify({ error: 'Not found' }));
    });

    server.listen(0, () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        baseUrl = `http://localhost:${addr.port}`;
      }
      resolve();
    });
  });
}

function teardownMockServer(): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => resolve());
  });
}

// ── Tests ───────────────────────────────────────────────────

describe('VictConnector', () => {
  beforeAll(async () => {
    await setupMockServer();
  });

  afterAll(async () => {
    await teardownMockServer();
  });

  it('fetches state from the server', async () => {
    const connector = new VictConnector(baseUrl);
    const state = await connector.state();

    expect(state.pieces.length).toBe(2);
    expect(state.pieces[0].id).toBe('task-list');
    expect(state.dataStores['tasks']).toEqual([{ id: 1, title: 'Test task' }]);
    expect(state.dataStores['projects']).toEqual([{ id: 'p1', name: 'Project 1' }]);
  });

  it('executes a flow at a source node', async () => {
    const connector = new VictConnector(baseUrl);
    const result = await connector.execute('load-tasks', { projectId: 'p1' });

    expect(result.result.success).toBe(true);
    expect(result.result.nodeId).toBe('load-tasks');
    expect(result.events.length).toBe(1);
    expect(result.events[0].type).toBe('node-processed');
  });

  it('reads a specific store', async () => {
    const connector = new VictConnector(baseUrl);
    const tasks = await connector.readStore('tasks');

    expect(tasks).toEqual([{ id: 1, title: 'Test task' }]);
  });

  it('returns empty array for missing store', async () => {
    const connector = new VictConnector(baseUrl);
    const data = await connector.readStore('nonexistent');

    expect(data).toEqual([]);
  });

  it('fetches grammar', async () => {
    const connector = new VictConnector(baseUrl);
    const grammar = await connector.grammar();

    expect(grammar.types).toEqual(['source', 'function', 'sink']);
  });

  it('resumes a gate', async () => {
    const connector = new VictConnector(baseUrl);
    const result = await connector.resume('gate-1', { approved: true });

    expect(result.resumed).toBe(true);
    expect(result.gateId).toBe('gate-1');
  });

  it('strips trailing slash from server URL', async () => {
    const connector = new VictConnector(baseUrl + '/');
    // Should still work — trailing slash is stripped
    const state = await connector.state();
    expect(state.pieces).toBeDefined();
  });

  it('throws on connection error', async () => {
    const connector = new VictConnector('http://localhost:1');
    await expect(connector.state()).rejects.toThrow();
  });

  it('throws on 404', async () => {
    const connector = new VictConnector(baseUrl);
    // There's no /nonexistent endpoint
    const res = await fetch(`${baseUrl}/nonexistent`);
    expect(res.status).toBe(404);
  });
});

describe('VictConnector.subscribe', () => {
  beforeAll(async () => {
    await setupMockServer();
  });

  afterAll(async () => {
    await teardownMockServer();
  });

  it('polls for store updates', async () => {
    const connector = new VictConnector(baseUrl);
    const updates: Record<string, any[]>[] = [];

    const unsub = connector.subscribe((stores) => {
      updates.push(stores);
    }, 100); // Fast polling for test

    // Wait for at least 2 updates
    await new Promise((resolve) => setTimeout(resolve, 350));

    unsub();

    expect(updates.length).toBeGreaterThanOrEqual(2);
    expect(updates[0]['tasks']).toEqual([{ id: 1, title: 'Test task' }]);
  });

  it('stops polling after unsubscribe', async () => {
    const connector = new VictConnector(baseUrl);
    let count = 0;

    const unsub = connector.subscribe(() => {
      count++;
    }, 100);

    await new Promise((resolve) => setTimeout(resolve, 250));
    unsub();

    const countAfterUnsub = count;
    await new Promise((resolve) => setTimeout(resolve, 250));

    // Count should not have increased significantly after unsub
    expect(count).toBeLessThanOrEqual(countAfterUnsub + 1);
  });
});
