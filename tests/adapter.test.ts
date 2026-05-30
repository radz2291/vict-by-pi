// ============================================================
// ADAPTER TESTS — ResolvedTree → dockview grid JSON
// ============================================================
//
// Pure logic tests — no DOM, no Svelte. Tests the adapter's
// serialization of resolved layout trees into dockview grid JSON.

import { describe, it, expect } from 'vitest';
import { createAdapter, resolvePanelType, type Adapter, type SerializedNode, type SerializedLeaf, type SerializedBranch } from '../src/adapter.js';
import { LayoutEngine, Renderer } from '@vict/lang-space';
import type { Screen, ResolvedArea, ResolvedTree, ResolvedContainer, ResolvedOverlay } from '@vict/lang-space';

// ── Mock grid API ──────────────────────────────────────────

function createMockGridApi() {
  const calls: string[] = [];
  return {
    calls,
    fromJSON(data: any) { calls.push('fromJSON'); },
    clear() { calls.push('clear'); },
    layout(w: number, h: number) { calls.push(`layout:${w}x${h}`); },
    getPanel(id: string) {
      return {
        api: {
          setSize(opts: any) { calls.push(`setSize:${id}:${JSON.stringify(opts)}`); },
        },
      };
    },
    width: 1200,
    height: 800,
  };
}

// ── Test screens ───────────────────────────────────────────

const SIMPLE_SCREEN: Screen = {
  id: 'main',
  does: 'Main',
  root: {
    direction: 'row',
    children: [
      { name: 'sidebar', items: [{ kind: 'heading', text: 'Nav' }], width: 280, collapsible: true },
      { name: 'content', items: [{ kind: 'sink', id: 'output-1' }], flex: 1 },
    ],
  },
  overlays: [],
};

const TABBED_SCREEN: Screen = {
  id: 'workspace',
  does: 'Workspace',
  root: {
    direction: 'column',
    children: [
      {
        name: 'toolbar',
        items: [{ kind: 'heading', text: 'Tools' }],
        sticky: 'top',
        height: 48,
      },
      {
        name: 'tabs-area',
        items: [
          { kind: 'sink', id: 'tab-content' },
        ],
        tabs: [
          { label: 'Tab A', items: [{ kind: 'heading', text: 'Content A' }] },
          { label: 'Tab B', items: [{ kind: 'heading', text: 'Content B' }] },
        ],
        flex: 1,
      },
    ],
  },
  overlays: [],
};

const OVERLAY_SCREEN: Screen = {
  id: 'main',
  does: 'Main',
  root: {
    direction: 'row',
    children: [
      { name: 'content', items: [], flex: 1 },
    ],
  },
  overlays: [
    {
      id: 'settings-overlay',
      anchor: 'right',
      items: [{ kind: 'heading', text: 'Settings' }],
    },
  ],
};

// ── Tests ──────────────────────────────────────────────────

describe('resolvePanelType', () => {
  it('returns "item" for areas without tabs or sticky', () => {
    const area: ResolvedArea = { type: 'area', name: 'test', items: [{ kind: 'heading', text: 'Hi' }] };
    expect(resolvePanelType(area)).toBe('item');
  });

  it('returns "tabbed" for areas with tab-bar items', () => {
    const area: ResolvedArea = {
      type: 'area',
      name: 'workspace',
      items: [{ kind: 'tab-bar', tabs: [{ label: 'A' }], activeTab: 0, areaName: 'ws' }],
    };
    expect(resolvePanelType(area)).toBe('tabbed');
  });

  it('returns "bar" for areas with sticky top', () => {
    const area: ResolvedArea = {
      type: 'area',
      name: 'header',
      items: [],
      sticky: 'top',
    };
    expect(resolvePanelType(area)).toBe('bar');
  });

  it('returns "bar" for areas with sticky bottom', () => {
    const area: ResolvedArea = {
      type: 'area',
      name: 'footer',
      items: [],
      sticky: 'bottom',
    };
    expect(resolvePanelType(area)).toBe('bar');
  });

  it('returns "bar" for areas with fixed height and no width/flex', () => {
    const area: ResolvedArea = {
      type: 'area',
      name: 'strip',
      items: [],
      height: 48,
    };
    expect(resolvePanelType(area)).toBe('bar');
  });

  it('returns "item" for areas with fixed width (not bar)', () => {
    const area: ResolvedArea = {
      type: 'area',
      name: 'sidebar',
      items: [],
      width: 280,
    };
    expect(resolvePanelType(area)).toBe('item');
  });
});

describe('createAdapter', () => {
  it('creates an adapter with all required methods', () => {
    const adapter = createAdapter({
      gridApi: createMockGridApi(),
      engine: new LayoutEngine(),
      renderer: new Renderer(),
      screens: [SIMPLE_SCREEN],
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

  it('starts and calls fromJSON on the grid API', () => {
    const gridApi = createMockGridApi();
    const adapter = createAdapter({
      gridApi,
      engine: new LayoutEngine(),
      renderer: new Renderer(),
      screens: [SIMPLE_SCREEN],
      initialScreen: 'main',
      getStoreData: () => ({}),
      inject: () => {},
    });

    adapter.start();

    expect(gridApi.calls).toContain('fromJSON');
  });

  it('returns the current screen ID', () => {
    const adapter = createAdapter({
      gridApi: createMockGridApi(),
      engine: new LayoutEngine(),
      renderer: new Renderer(),
      screens: [SIMPLE_SCREEN],
      initialScreen: 'main',
      getStoreData: () => ({}),
      inject: () => {},
    });

    expect(adapter.getCurrentScreen()).toBe('main');
  });

  it('switches screens and rebuilds', () => {
    const gridApi = createMockGridApi();
    const adapter = createAdapter({
      gridApi,
      engine: new LayoutEngine(),
      renderer: new Renderer(),
      screens: [SIMPLE_SCREEN, TABBED_SCREEN],
      initialScreen: 'main',
      getStoreData: () => ({}),
      inject: () => {},
    });

    adapter.start();
    const callCount = gridApi.calls.filter(c => c === 'fromJSON').length;

    adapter.switchScreen('workspace');

    expect(adapter.getCurrentScreen()).toBe('workspace');
    expect(gridApi.calls.filter(c => c === 'fromJSON').length).toBeGreaterThan(callCount);
  });

  it('manages overlay state', () => {
    const adapter = createAdapter({
      gridApi: createMockGridApi(),
      engine: new LayoutEngine(),
      renderer: new Renderer(),
      screens: [OVERLAY_SCREEN],
      initialScreen: 'main',
      getStoreData: () => ({}),
      inject: () => {},
    });

    expect(adapter.isOverlayOpen('settings-overlay')).toBe(false);

    adapter.toggleOverlay('settings-overlay');
    expect(adapter.isOverlayOpen('settings-overlay')).toBe(true);

    adapter.toggleOverlay('settings-overlay');
    expect(adapter.isOverlayOpen('settings-overlay')).toBe(false);
  });

  it('returns overlays for the current screen', () => {
    const adapter = createAdapter({
      gridApi: createMockGridApi(),
      engine: new LayoutEngine(),
      renderer: new Renderer(),
      screens: [OVERLAY_SCREEN],
      initialScreen: 'main',
      getStoreData: () => ({}),
      inject: () => {},
    });

    const overlays = adapter.getOverlays();
    expect(overlays.length).toBe(1);
    expect(overlays[0].id).toBe('settings-overlay');
  });

  it('passes layout dimensions to gridApi', () => {
    const gridApi = createMockGridApi();
    const adapter = createAdapter({
      gridApi,
      engine: new LayoutEngine(),
      renderer: new Renderer(),
      screens: [SIMPLE_SCREEN],
      initialScreen: 'main',
      getStoreData: () => ({}),
      inject: () => {},
    });

    adapter.layout(1920, 1080);
    expect(gridApi.calls).toContain('layout:1920x1080');
  });

  it('dispose stops listening to engine changes', () => {
    const gridApi = createMockGridApi();
    const engine = new LayoutEngine();
    const adapter = createAdapter({
      gridApi,
      engine,
      renderer: new Renderer(),
      screens: [SIMPLE_SCREEN],
      initialScreen: 'main',
      getStoreData: () => ({}),
      inject: () => {},
    });

    adapter.start();
    const callCountBefore = gridApi.calls.filter(c => c === 'fromJSON').length;

    adapter.dispose();

    // Engine change should NOT trigger a rebuild after dispose
    engine.toggleOverlay('test');
    const callCountAfter = gridApi.calls.filter(c => c === 'fromJSON').length;
    expect(callCountAfter).toBe(callCountBefore);
  });
});
