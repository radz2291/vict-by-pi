// ============================================================
// BOOT TESTS — connectVict and layout interaction
// ============================================================
//
// Tests the connectVict flow:
// - Layout parsing (screens from +page.server.ts)
// - LayoutEngine + Renderer interaction (runs in browser)
// - VictConnector with mock server
//
// The old bootVict() tests are replaced — connectVict doesn't
// boot an engine, it connects to a running one.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createLayoutGrammarEntry, LayoutEngine, Renderer } from '@vict/lang-space';
import type { Screen } from '@vict/lang-space';
import { connectVict } from '../src/boot.js';
import type { ConnectedApp } from '../src/boot.js';
import { createServer, type Server, type IncomingMessage, type ServerResponse } from 'node:http';

// ── Minimal YAML fixtures ──────────────────────────────────

const MINI_LAYOUT_YAML = `
app:
  name: test-layout
screens:
  - id: main
    does: Main screen
    root:
      direction: row
      children:
        - area: sidebar
          width: 280
          items:
            - type: heading
              text: Navigation
        - area: workspace
          flex: 1
          items: []
`;

// ── Mock server for connectVict tests ──────────────────────

let server: Server;
let baseUrl: string;
let mockScreens: Screen[] | null = null;

function setupMockServer(): Promise<void> {
  return new Promise((resolve) => {
    server = createServer((req: IncomingMessage, res: ServerResponse) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Content-Type', 'application/json');

      const url = req.url ?? '';

      if (url === '/state' && req.method === 'GET') {
        res.writeHead(200);
        res.end(JSON.stringify({
          pieces: [
            { id: 'task-list', type: 'sink', does: 'Task list' },
          ],
          flows: [],
          dataStores: { 'tasks': [{ id: 1, title: 'Test' }] },
          engine: { nodes: [], edges: [] },
        }));
        return;
      }

      if (url === '/layout' && req.method === 'GET') {
        res.writeHead(200);
        res.end(JSON.stringify({
          screens: mockScreens ?? [],
        }));
        return;
      }

      if (url === '/execute' && req.method === 'POST') {
        let body = '';
        req.on('data', (chunk) => { body += chunk; });
        req.on('end', () => {
          const parsed = JSON.parse(body);
          res.writeHead(200);
          res.end(JSON.stringify({
            result: { success: true },
            events: [],
            targets: [],
          }));
        });
        return;
      }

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

// ── Tests ─────────────────────────────────────────────────

describe('Layout grammar entry creation', () => {
  it('creates layout grammar entry from YAML', () => {
    const entry = createLayoutGrammarEntry(MINI_LAYOUT_YAML);

    expect(entry.grammar).toBeDefined();
    expect(entry.grammar.id).toBe('layout');
    expect(entry.parsedBlueprint).toBeDefined();
    expect(entry.parsedBlueprint.engine.nodes).toEqual([]);
    expect(entry.parsedBlueprint.engine.edges).toEqual([]);
    expect(entry.screens.length).toBe(1);
    expect(entry.screens[0].id).toBe('main');
  });

  it('layout grammar produces zero engine nodes', () => {
    const entry = createLayoutGrammarEntry(MINI_LAYOUT_YAML);

    // Layout is structural — no data flow nodes
    expect(entry.parsedBlueprint.pieces).toEqual([]);
    expect(entry.parsedBlueprint.flows).toEqual([]);
    expect(entry.parsedBlueprint.effects).toEqual([]);
  });

  it('screens have correct structure', () => {
    const entry = createLayoutGrammarEntry(MINI_LAYOUT_YAML);
    const screen = entry.screens[0];

    expect(screen.root.direction).toBe('row');
    expect(screen.root.children).toBeDefined();
    expect(screen.root.children.length).toBe(2);
  });
});

describe('connectVict', () => {
  beforeAll(async () => {
    await setupMockServer();
  });

  afterAll(async () => {
    await teardownMockServer();
  });

  it('connects to a running Vict server', async () => {
    const entry = createLayoutGrammarEntry(MINI_LAYOUT_YAML);
    mockScreens = entry.screens;

    const app = await connectVict({
      serverUrl: baseUrl,
    });

    expect(app.renderer).toBeInstanceOf(Renderer);
    expect(app.engine).toBeInstanceOf(LayoutEngine);
    expect(typeof app.execute).toBe('function');
    expect(typeof app.read).toBe('function');
    expect(typeof app.subscribe).toBe('function');
    expect(typeof app.state).toBe('function');
    expect(app.connector).toBeDefined();
    expect(app.screens.length).toBe(1);
    expect(app.screens[0].id).toBe('main');
  });

  it('populates renderer with pieces from server state', async () => {
    const entry = createLayoutGrammarEntry(MINI_LAYOUT_YAML);
    mockScreens = entry.screens;

    const app = await connectVict({
      serverUrl: baseUrl,
    });

    // Renderer should have the pieces from the mock server
    const state = await app.state();
    expect(state.pieces.length).toBe(1);
    expect(state.pieces[0].id).toBe('task-list');
  });

  it('executes flows via HTTP', async () => {
    const entry = createLayoutGrammarEntry(MINI_LAYOUT_YAML);
    mockScreens = entry.screens;

    const app = await connectVict({
      serverUrl: baseUrl,
    });

    const result = await app.execute('my-source', { data: 42 });
    expect(result.result.success).toBe(true);
  });

  it('reads stores via HTTP', async () => {
    const entry = createLayoutGrammarEntry(MINI_LAYOUT_YAML);
    mockScreens = entry.screens;

    const app = await connectVict({
      serverUrl: baseUrl,
    });

    const tasks = await app.read('tasks');
    expect(tasks).toEqual([{ id: 1, title: 'Test' }]);
  });

  it('throws on unreachable server', async () => {
    await expect(connectVict({
      serverUrl: 'http://localhost:1',
    })).rejects.toThrow();
  });
});

describe('LayoutEngine + Renderer interaction', () => {
  it('resolves a simple screen', () => {
    const entry = createLayoutGrammarEntry(MINI_LAYOUT_YAML);
    const engine = new LayoutEngine();
    const renderer = new Renderer();
    renderer.setPieceMap([]);

    const screen = entry.screens[0];
    const tree = renderer.resolveScreen(screen, engine);

    expect(tree.screenId).toBe('main');
    expect(tree.children.length).toBe(2);
  });

  it('handles overlay state', () => {
    const layoutYaml = `
app:
  name: test-overlay
screens:
  - id: app
    does: App with overlay
    root:
      direction: column
      children:
        - area: content
          flex: 1
          items: []
    overlays:
      - id: settings
        anchor: right
        width: 400
        items:
          - type: heading
            text: Settings
        label: Settings
`;

    const entry = createLayoutGrammarEntry(layoutYaml);
    const engine = new LayoutEngine();
    const renderer = new Renderer();

    const screen = entry.screens[0];
    const tree = renderer.resolveScreen(screen, engine);

    expect(tree.overlays.length).toBe(1);
    expect(tree.overlays[0].id).toBe('settings');
    expect(tree.overlays[0].isOpen).toBe(false);

    // Open overlay
    engine.toggleOverlay('settings');
    const tree2 = renderer.resolveScreen(screen, engine);
    expect(tree2.overlays[0].isOpen).toBe(true);
  });

  it('handles collapse state', () => {
    const layoutYaml = `
app:
  name: test-collapse
screens:
  - id: main
    does: Main
    root:
      direction: row
      children:
        - area: sidebar
          width: 280
          collapsible: true
          items:
            - type: heading
              text: Nav
        - area: workspace
          flex: 1
          items: []
`;

    const entry = createLayoutGrammarEntry(layoutYaml);
    const engine = new LayoutEngine();
    const renderer = new Renderer();

    const screen = entry.screens[0];

    expect(engine.isCollapsed('sidebar', 'main')).toBe(false);

    engine.toggleCollapse('sidebar', 'main');
    expect(engine.isCollapsed('sidebar', 'main')).toBe(true);

    const tree = renderer.resolveScreen(screen, engine);
    const sidebar = tree.children[0] as any;
    expect(sidebar.items.some(i => i.kind === 'collapsed-strip')).toBe(true);

    engine.toggleCollapse('sidebar', 'main');
    expect(engine.isCollapsed('sidebar', 'main')).toBe(false);
  });

  it('subscribes to engine changes', () => {
    const entry = createLayoutGrammarEntry(MINI_LAYOUT_YAML);
    const engine = new LayoutEngine();
    const renderer = new Renderer();

    let callCount = 0;
    const unsub = engine.onChange(() => { callCount++; });

    engine.toggleOverlay('test-overlay');
    expect(callCount).toBe(1);

    engine.toggleCollapse('sidebar', 'main');
    expect(callCount).toBe(2);

    unsub();
    engine.toggleOverlay('test-overlay');
    expect(callCount).toBe(2); // No more calls after unsub
  });
});
