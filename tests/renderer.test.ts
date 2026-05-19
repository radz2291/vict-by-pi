// ============================================================
// RENDERER TESTS — Build renderable screens + resolve with state
// ============================================================

import { describe, it, expect } from 'vitest';
import { Renderer } from '../src/renderer.js';
import { LayoutEngine } from '../src/layout-engine.js';
import type { Screen, LayoutContainer, LayoutArea, LayoutOverlay } from '../src/types.js';

describe('Renderer', () => {

  function makeScreen(overrides: Partial<Screen> = {}): Screen {
    return {
      id: 'test',
      does: 'Test screen',
      root: {
        direction: 'row',
        children: [
          { name: 'sidebar', width: 280, items: [{ kind: 'output', id: 'nav' }] },
          { name: 'content', flex: 1, items: [{ kind: 'output', id: 'main-content' }] },
        ],
      },
      overlays: [],
      ...overrides,
    };
  }

  // ── buildScreensFrom ──────────────────────────────────────

  it('builds renderable screens from parsed screens', () => {
    const renderer = new Renderer(new Map([
      ['nav', { id: 'nav', type: 'output', properties: { format: 'list' } }],
      ['main-content', { id: 'main-content', type: 'output', properties: {} }],
    ]));

    const screens = [makeScreen()];
    const renderable = renderer.buildScreensFrom(screens);

    expect(renderable).toHaveLength(1);
    expect(renderable[0].screenId).toBe('test');
    expect(renderable[0].root.direction).toBe('row');
    expect(renderable[0].root.children).toHaveLength(2);

    const sidebar = renderable[0].root.children[0] as any;
    expect(sidebar.name).toBe('sidebar');
    expect(sidebar.width).toBe(280);
    expect(sidebar.items[0].kind).toBe('output');
    expect(sidebar.items[0].pieceId).toBe('nav');
  });

  it('renders output items with piece properties', () => {
    const renderer = new Renderer(new Map([
      ['list-view', { id: 'list-view', type: 'output', properties: { format: 'list', source: 'messages', display: 'text date' } }],
    ]));

    const screens: Screen[] = [{
      id: 's1',
      does: 'Test',
      root: {
        direction: 'column',
        children: [
          { name: 'main', items: [{ kind: 'output', id: 'list-view' }] },
        ],
      },
      overlays: [],
    }];

    const renderable = renderer.buildScreensFrom(screens);
    const item = (renderable[0].root.children[0] as any).items[0];

    expect(item.kind).toBe('output');
    expect(item.pieceId).toBe('list-view');
    expect(item.format).toBe('list');
    expect(item.source).toBe('messages');
    expect(item.display).toBe('text date');
  });

  it('renders missing items for non-existent pieces', () => {
    const renderer = new Renderer(new Map());
    const screens = [makeScreen()];
    const renderable = renderer.buildScreensFrom(screens);

    const sidebar = renderable[0].root.children[0] as any;
    expect(sidebar.items[0].kind).toBe('missing');
    expect(sidebar.items[0].message).toContain('nav');
  });

  it('renders overlay items', () => {
    const renderer = new Renderer(new Map([
      ['activity-feed', { id: 'activity-feed', type: 'output', properties: {} }],
    ]));

    const screens: Screen[] = [{
      id: 'overlay-test',
      does: 'With overlay',
      root: {
        direction: 'column',
        children: [{ name: 'content', flex: 1 }],
      },
      overlays: [
        {
          id: 'sidebar',
          anchor: 'left' as const,
          width: 320,
          scroll: true,
          label: 'Activity',
          items: [{ kind: 'output', id: 'activity-feed' }],
        },
      ],
    }];

    const renderable = renderer.buildScreensFrom(screens);
    expect(renderable[0].overlays).toHaveLength(1);
    expect(renderable[0].overlays[0].id).toBe('sidebar');
    expect(renderable[0].overlays[0].anchor).toBe('left');
    expect(renderable[0].overlays[0].width).toBe(320);
    expect(renderable[0].overlays[0].items[0].kind).toBe('output');
  });

  // ── resolveScreen ──────────────────────────────────────────

  it('resolves variant switching — only active variant children appear', () => {
    const engine = new LayoutEngine();
    const renderer = new Renderer(new Map());

    const screens: Screen[] = [{
      id: 'variant-test',
      does: 'Variant test',
      root: {
        direction: 'row',
        active: 'compact',
        variants: {
          expanded: [{ name: 'full', flex: 1 }],
          compact: [{ name: 'mini', width: 60 }],
        },
      },
      overlays: [],
    }];

    engine.switchVariant('variant-test', 'compact');
    const resolved = renderer.resolveScreen(screens[0], engine);

    expect(resolved.children).toHaveLength(1);
    const area = resolved.children[0] as any;
    expect(area.name).toBe('mini');
    expect(area.width).toBe(60);
  });

  it('resolves collapse — collapsed area renders as collapsed-strip', () => {
    const engine = new LayoutEngine();
    const renderer = new Renderer(new Map());

    const screens: Screen[] = [{
      id: 'collapse-test',
      does: 'Collapse test',
      root: {
        direction: 'row',
        children: [
          { name: 'sidebar', width: 280, collapsible: true, items: [{ kind: 'heading', text: 'Nav' }] },
          { name: 'content', flex: 1 },
        ],
      },
      overlays: [],
    }];

    // Collapse the sidebar
    engine.toggleCollapse('sidebar', 'collapse-test');

    const resolved = renderer.resolveScreen(screens[0], engine);
    const sidebarResult = resolved.children[0] as any;

    expect(sidebarResult.type).toBe('area');
    expect(sidebarResult.name).toBe('sidebar');
    expect(sidebarResult.items[0].kind).toBe('collapsed-strip');
    expect(sidebarResult.items[0].areaName).toBe('sidebar');
  });

  it('resolves tab selection — shows tab-bar and active tab items', () => {
    const engine = new LayoutEngine();
    const renderer = new Renderer(new Map([
      ['chat-view', { id: 'chat-view', properties: {} }],
      ['research-view', { id: 'research-view', properties: {} }],
    ]));

    const screens: Screen[] = [{
      id: 'tab-test',
      does: 'Tab test',
      root: {
        direction: 'column',
        children: [
          {
            name: 'workspace',
            tabs: [
              { label: 'Chat', items: [{ kind: 'output', id: 'chat-view' }] },
              { label: 'Research', items: [{ kind: 'output', id: 'research-view' }] },
            ],
          },
        ],
      },
      overlays: [],
    }];

    // Set active tab to Research (index 1)
    engine.setTabIndex('tab-test:workspace', 1);

    const resolved = renderer.resolveScreen(screens[0], engine);
    const workspace = resolved.children[0] as any;

    // Should have tab-bar + active tab items
    const tabBar = workspace.items.find((i: any) => i.kind === 'tab-bar');
    expect(tabBar).toBeDefined();
    expect(tabBar.activeTab).toBe(1);
    expect(tabBar.tabs).toHaveLength(2);
  });

  it('resolves overlays with open state', () => {
    const engine = new LayoutEngine();
    const renderer = new Renderer(new Map());

    const screens: Screen[] = [{
      id: 'overlay-test',
      does: 'Overlay test',
      root: { direction: 'column', children: [{ name: 'content', flex: 1 }] },
      overlays: [
        { id: 'sidebar', anchor: 'left' as const, label: 'Activity' },
      ],
    }];

    // Open the sidebar overlay
    engine.openOverlay('sidebar');

    const resolved = renderer.resolveScreen(screens[0], engine);
    expect(resolved.overlays[0].isOpen).toBe(true);
    expect(resolved.chromeItems).toHaveLength(1);
    expect(resolved.chromeItems[0].kind).toBe('overlay-trigger');
    expect((resolved.chromeItems[0] as any).overlayId).toBe('sidebar');
  });

  // ── getScreenInputs ────────────────────────────────────────

  it('gets input piece IDs from layout screens', () => {
    const renderer = new Renderer(new Map());

    const screens: Screen[] = [{
      id: 'input-test',
      does: 'Input test',
      root: {
        direction: 'column',
        children: [
          {
            name: 'content',
            items: [
              { kind: 'output', id: 'chat-messages', containsInputs: ['msg-input', 'send-btn'] },
              { kind: 'output', id: 'list-view', itemTap: 'item-click' },
            ],
          },
        ],
      },
      overlays: [
        {
          id: 'settings',
          anchor: 'right' as const,
          items: [
            { kind: 'output', id: 'settings-panel', containsInputs: ['toggle-1'] },
          ],
        },
      ],
    }];

    const inputs = renderer.getScreenInputs(screens);
    expect(inputs).toContain('msg-input');
    expect(inputs).toContain('send-btn');
    expect(inputs).toContain('item-click');
    expect(inputs).toContain('toggle-1');
    expect(inputs).toHaveLength(4); // deduplicated
  });
});