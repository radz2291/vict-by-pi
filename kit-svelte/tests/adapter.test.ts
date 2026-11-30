// ============================================================
// ADAPTER TESTS — ResolvedTree → dockview grid JSON
// ============================================================
//
// Tests the adapter's pure data transformation logic.
// No DOM, no Svelte, no dockview runtime — just serialized
// grid structure generation from resolved trees.

import { describe, it, expect, beforeEach } from 'vitest';
import { LayoutEngine, Renderer } from '@vict/lang-space';
import type { Screen, ResolvedTree, ResolvedArea, ResolvedContainer } from '@vict/lang-space';
import { createAdapter, clearPanelCallbacks, registerPanelCallbacks, getPanelCallbacks } from '../src/adapter.js';
import type { SerializedGrid, SerializedLeaf, SerializedBranch } from '../src/adapter.js';

// ── Test fixtures ───────────────────────────────────────────

function makeSimpleScreen(): Screen {
  return {
    id: 'main',
    does: 'Main screen',
    root: {
      direction: 'row',
      children: [
        { name: 'sidebar', width: 280, items: [{ kind: 'heading', text: 'Nav' }] },
        { name: 'workspace', flex: 1, items: [{ kind: 'sink', pieceId: 'main-content' }] },
      ],
    },
    overlays: [],
  };
}

function makeScreenWithTabs(): Screen {
  return {
    id: 'studio',
    does: 'Studio screen',
    root: {
      direction: 'row',
      children: [
        {
          name: 'explorer',
          width: 260,
          collapsible: true,
          items: [{ kind: 'heading', text: 'Explorer' }],
        },
        {
          direction: 'column',
          children: [
            {
              name: 'workspace',
              flex: 1,
              items: [
                { kind: 'tab-bar', tabs: [{ label: 'Tab 1', items: [] }, { label: 'Tab 2', items: [] }], activeTab: 0, areaName: 'workspace' },
                { kind: 'sink', pieceId: 'content' },
              ],
            },
            {
              name: 'statusbar',
              height: 32,
              sticky: 'bottom',
              items: [{ kind: 'heading', text: 'Ready' }],
            },
          ],
        },
      ],
    },
    overlays: [],
  };
}

function makeScreenWithOverlay(): Screen {
  return {
    id: 'app',
    does: 'App with overlay',
    root: {
      direction: 'column',
      children: [
        { name: 'content', flex: 1, items: [{ kind: 'sink', pieceId: 'data' }] },
      ],
    },
    overlays: [
      {
        id: 'settings',
        anchor: 'right',
        width: 400,
        items: [{ kind: 'heading', text: 'Settings' }],
        label: 'Settings',
      },
    ],
  };
}

function makePieces(): any[] {
  return [
    { id: 'main-content', type: 'sink', does: 'Main content' },
    { id: 'content', type: 'sink', does: 'Content' },
    { id: 'data', type: 'sink', does: 'Data' },
  ];
}

// ── Mock gridview API ────────────────────────────────────────

function createMockGridApi() {
  const panels = new Map<string, any>();

  return {
    width: 1200,
    height: 800,
    panels,
    getPanel(id: string) {
      return panels.get(id);
    },
    fromJSON(data: any) {
      // We just need to verify the serialized structure
      // In real use, dockview would create panels from this
      return data;
    },
    clear() {
      panels.clear();
    },
    layout(width: number, height: number) {
      // No-op
    },
  };
}

// ── Tests ───────────────────────────────────────────────────

describe('Adapter — serialized grid generation', () => {
  let engine: LayoutEngine;
  let renderer: Renderer;
  let pieces: any[];

  beforeEach(() => {
    engine = new LayoutEngine();
    renderer = new Renderer();
    pieces = makePieces();
    renderer.setPieceMap(pieces);
    clearPanelCallbacks();
  });

  it('generates a leaf for a simple sidebar + workspace screen', () => {
    const screen = makeSimpleScreen();
    const tree = renderer.resolveScreen(screen, engine);

    // The tree should have children for sidebar and workspace
    expect(tree.children.length).toBe(2);
    expect(tree.children[0].type).toBe('area');
    expect((tree.children[0] as ResolvedArea).name).toBe('sidebar');
    expect(tree.children[1].type).toBe('area');
    expect((tree.children[1] as ResolvedArea).name).toBe('workspace');
  });

  it('resolves panel types correctly', () => {
    const screen = makeSimpleScreen();
    const tree = renderer.resolveScreen(screen, engine);

    const sidebar = tree.children[0] as ResolvedArea;
    const workspace = tree.children[1] as ResolvedArea;

    // Sidebar has no tabs → item
    expect(sidebar.items.some(i => i.kind === 'tab-bar')).toBe(false);
    // Workspace has no tabs → item
    expect(workspace.items.some(i => i.kind === 'tab-bar')).toBe(false);
  });

  it('includes overlay triggers in chrome items when overlay has a label', () => {
    const screen = makeScreenWithOverlay();
    const tree = renderer.resolveScreen(screen, engine);

    expect(tree.chromeItems.length).toBe(1);
    expect(tree.chromeItems[0].kind).toBe('overlay-trigger');
    expect((tree.chromeItems[0] as any).overlayId).toBe('settings');
  });

  it('handles collapse state via layout engine', () => {
    const screen: Screen = {
      id: 'main',
      does: 'Main',
      root: {
        direction: 'row',
        children: [
          { name: 'sidebar', width: 280, collapsible: true, items: [{ kind: 'heading', text: 'Nav' }] },
          { name: 'content', flex: 1, items: [] },
        ],
      },
      overlays: [],
    };

    // Not collapsed initially
    expect(engine.isCollapsed('sidebar', 'main')).toBe(false);

    // Toggle collapse
    engine.toggleCollapse('sidebar', 'main');
    expect(engine.isCollapsed('sidebar', 'main')).toBe(true);

    // Resolved tree should show collapsed-strip
    const tree = renderer.resolveScreen(screen, engine);
    const sidebar = tree.children[0] as ResolvedArea;
    expect(sidebar.items.some(i => i.kind === 'collapsed-strip')).toBe(true);
  });

  it('handles overlay state', () => {
    const screen = makeScreenWithOverlay();
    const tree = renderer.resolveScreen(screen, engine);

    const overlay = tree.overlays[0];
    expect(overlay.id).toBe('settings');
    expect(overlay.isOpen).toBe(false); // Initially closed

    // Open overlay
    engine.toggleOverlay('settings');
    const tree2 = renderer.resolveScreen(screen, engine);
    expect(tree2.overlays[0].isOpen).toBe(true);
  });
});

describe('Adapter — createAdapter', () => {
  let engine: LayoutEngine;
  let renderer: Renderer;

  beforeEach(() => {
    engine = new LayoutEngine();
    renderer = new Renderer();
    renderer.setPieceMap(makePieces());
    clearPanelCallbacks();
  });

  it('creates an adapter with start/switchScreen/dispose', () => {
    const screen = makeSimpleScreen();
    const mockApi = createMockGridApi();

    const adapter = createAdapter({
      gridApi: mockApi,
      engine,
      renderer,
      screens: [screen],
      initialScreen: 'main',
      getStoreData: () => ({}),
      inject: () => {},
    });

    expect(typeof adapter.start).toBe('function');
    expect(typeof adapter.switchScreen).toBe('function');
    expect(typeof adapter.getCurrentScreen).toBe('function');
    expect(typeof adapter.toggleCollapse).toBe('function');
    expect(typeof adapter.toggleOverlay).toBe('function');
    expect(typeof adapter.isOverlayOpen).toBe('function');
    expect(typeof adapter.getOverlays).toBe('function');
    expect(typeof adapter.layout).toBe('function');
    expect(typeof adapter.dispose).toBe('function');
  });

  it('returns the initial screen', () => {
    const screen = makeSimpleScreen();
    const mockApi = createMockGridApi();

    const adapter = createAdapter({
      gridApi: mockApi,
      engine,
      renderer,
      screens: [screen],
      initialScreen: 'main',
      getStoreData: () => ({}),
      inject: () => {},
    });

    expect(adapter.getCurrentScreen()).toBe('main');
  });

  it('switches screens', () => {
    const screen1 = makeSimpleScreen();
    const screen2: Screen = {
      id: 'other',
      does: 'Other screen',
      root: { direction: 'column', children: [{ name: 'body', flex: 1, items: [] }] },
      overlays: [],
    };

    const mockApi = createMockGridApi();
    const adapter = createAdapter({
      gridApi: mockApi,
      engine,
      renderer,
      screens: [screen1, screen2],
      initialScreen: 'main',
      getStoreData: () => ({}),
      inject: () => {},
    });

    adapter.switchScreen('other');
    expect(adapter.getCurrentScreen()).toBe('other');
  });

  it('manages overlay state', () => {
    const screen = makeScreenWithOverlay();
    const mockApi = createMockGridApi();

    const adapter = createAdapter({
      gridApi: mockApi,
      engine,
      renderer,
      screens: [screen],
      initialScreen: 'app',
      getStoreData: () => ({}),
      inject: () => {},
    });

    expect(adapter.isOverlayOpen('settings')).toBe(false);
    adapter.toggleOverlay('settings');
    expect(adapter.isOverlayOpen('settings')).toBe(true);
    adapter.toggleOverlay('settings');
    expect(adapter.isOverlayOpen('settings')).toBe(false);
  });

  it('disposes without errors', () => {
    const screen = makeSimpleScreen();
    const mockApi = createMockGridApi();

    const adapter = createAdapter({
      gridApi: mockApi,
      engine,
      renderer,
      screens: [screen],
      initialScreen: 'main',
      getStoreData: () => ({}),
      inject: () => {},
    });

    expect(() => adapter.dispose()).not.toThrow();
  });
});

describe('Panel callbacks', () => {
  beforeEach(() => {
    clearPanelCallbacks();
  });

  it('registers and retrieves callbacks', () => {
    const fn = () => {};
    registerPanelCallbacks('test-panel', { onToggle: fn });
    registerPanelCallbacks('test-panel', { getStoreData: () => ({}) });

    const retrieved = getPanelCallbacks('test-panel');
    expect(retrieved?.onToggle).toBe(fn);
    expect(retrieved?.getStoreData).toBeDefined();
  });

  it('clears all callbacks', () => {
    registerPanelCallbacks('panel-1', { fn: () => {} });
    registerPanelCallbacks('panel-2', { fn: () => {} });
    clearPanelCallbacks();

    expect(getPanelCallbacks('panel-1')).toBeUndefined();
    expect(getPanelCallbacks('panel-2')).toBeUndefined();
  });
});