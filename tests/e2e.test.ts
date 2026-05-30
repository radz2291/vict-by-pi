// ============================================================
// END-TO-END TEST — scaffold → boot → adapter → render
// ============================================================
//
// Exercises the full kit-svelte pipeline:
// 1. Scaffold a project with --adapter kit-svelte
// 2. Verify all adapter files are created
// 3. Create layout grammar entry and render screens
// 4. Create adapter and verify serialized grid output
// 5. Verify callback registry for collapsible areas
//
// This test creates real projects on disk, uses real Vict
// layout parsing/rendering, and verifies the pipeline.
// No browser needed — we test logic, not DOM.

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { scaffold, discoverAdapters } from '../../agent/src/scaffold.js';
import { createAdapter, clearPanelCallbacks, getPanelCallbacks } from '../src/adapter.js';
import { createLayoutGrammarEntry, LayoutEngine, Renderer } from '@vict/lang-space';

const VICT_ROOT = resolve(import.meta.dirname, '..', '..');
const TEST_OUTPUT = join(import.meta.dirname, '__e2e_test_output__');

// ── Test layout YAML ───────────────────────────────────────

const TEST_LAYOUT_YAML = `
app:
  name: e2e-test-layout
screens:
  - id: main
    does: Main screen
    root:
      direction: row
      children:
        - area: sidebar
          width: 260
          collapsible: true
          items:
            - type: heading
              text: Navigation
            - type: separator
            - type: sink
              id: nav-menu
              pieceId: nav-menu
              format: list
              source: nav-store
        - area: workspace
          flex: 1
          items:
            - type: heading
              text: Workspace
            - type: sink
              id: main-content
              pieceId: main-content
              format: detail
              source: content-store
    overlays:
      - id: settings
        anchor: right
        width: 380
        items:
          - type: heading
            text: Settings
          - type: sink
            id: settings-form
            pieceId: settings-form
            format: form
        label: Settings
`;

// ── Setup / Teardown ────────────────────────────────────────

beforeEach(() => {
  if (existsSync(TEST_OUTPUT)) {
    rmSync(TEST_OUTPUT, { recursive: true, force: true });
  }
});

afterEach(() => {
  if (existsSync(TEST_OUTPUT)) {
    rmSync(TEST_OUTPUT, { recursive: true, force: true });
  }
  clearPanelCallbacks();
});

// ── Scaffold Tests ──────────────────────────────────────────

describe('E2E: Scaffold with kit-svelte adapter', () => {
  it('creates all standard files + adapter template files', () => {
    const result = scaffold('e2e-app', ['app', 'space'], VICT_ROOT, TEST_OUTPUT, { adapters: ['kit-svelte'] });

    expect(result.success).toBe(true);

    // Standard scaffold files
    expect(result.files).toContain('app.yaml');
    expect(result.files).toContain('blueprint.yaml');
    expect(result.files).toContain('layout.yaml');
    expect(result.files).toContain('package.json');

    // Adapter template files
    expect(result.files).toContain('svelte.config.js');
    expect(result.files).toContain('vite.config.ts');
    expect(result.files).toContain('src/app.html');
    expect(result.files).toContain('src/app.css');
    expect(result.files).toContain('src/routes/+page.server.ts');
    expect(result.files).toContain('src/routes/+page.svelte');

    // Handler directory
    expect(result.files).toContain('handlers/.gitkeep');

    // Verify layout.yaml content
    const layoutContent = readFileSync(join(result.directory, 'layout.yaml'), 'utf-8');
    expect(layoutContent.length).toBeGreaterThan(0);
  });

  it('condition fails without space language', () => {
    const result = scaffold('e2e-no-space', ['app'], VICT_ROOT, TEST_OUTPUT, { adapters: ['kit-svelte'] });

    expect(result.success).toBe(false);
    expect(result.errors.some(e => e.includes('condition not met'))).toBe(true);
  });

  it('package.json includes adapter dependencies', () => {
    const result = scaffold('e2e-deps', ['app', 'space'], VICT_ROOT, TEST_OUTPUT, { adapters: ['kit-svelte'] });
    expect(result.success).toBe(true);

    const pkg = JSON.parse(readFileSync(join(result.directory, 'package.json'), 'utf-8'));

    // Framework dependencies
    expect(pkg.dependencies['@vict/runtime']).toBeDefined();
    expect(pkg.dependencies['@vict/lang-app']).toBeDefined();
    expect(pkg.dependencies['@vict/lang-space']).toBeDefined();

    // Adapter dependencies
    expect(pkg.dependencies['dockview-core']).toBeDefined();
    expect(pkg.dependencies['@vict/kit-svelte']).toBeDefined();
  });

  it('next steps mention dev server', () => {
    const result = scaffold('e2e-steps', ['app', 'space'], VICT_ROOT, TEST_OUTPUT, { adapters: ['kit-svelte'] });
    expect(result.success).toBe(true);
    expect(result.nextSteps.some(s => s.includes('npm run dev'))).toBe(true);
  });
});

// ── Boot + Layout Tests ────────────────────────────────────

describe('E2E: Boot and layout pipeline', () => {
  it('creates layout grammar entry with screens', () => {
    const entry = createLayoutGrammarEntry(TEST_LAYOUT_YAML);

    expect(entry.grammar).toBeDefined();
    expect(entry.grammar.id).toBe('layout');
    expect(entry.screens.length).toBe(1);
    expect(entry.screens[0].id).toBe('main');
    expect(entry.screens[0].root.direction).toBe('row');
  });

  it('renders a screen with sidebar + workspace + overlay', () => {
    const entry = createLayoutGrammarEntry(TEST_LAYOUT_YAML);
    const engine = new LayoutEngine();
    const renderer = new Renderer();

    const tree = renderer.resolveScreen(entry.screens[0], engine);

    expect(tree.screenId).toBe('main');
    expect(tree.children.length).toBe(2); // sidebar + workspace

    const sidebar = tree.children[0] as any;
    expect(sidebar.name).toBe('sidebar');
    expect(sidebar.collapsible).toBe(true);

    const workspace = tree.children[1] as any;
    expect(workspace.name).toBe('workspace');

    // Overlay
    expect(tree.overlays.length).toBe(1);
    expect(tree.overlays[0].id).toBe('settings');
    expect(tree.overlays[0].isOpen).toBe(false);
  });

  it('layout engine tracks collapse and overlay state', () => {
    const entry = createLayoutGrammarEntry(TEST_LAYOUT_YAML);
    const engine = new LayoutEngine();
    const renderer = new Renderer();

    // Initially not collapsed
    expect(engine.isCollapsed('sidebar', 'main')).toBe(false);
    expect(engine.isOverlayOpen('settings')).toBe(false);

    // Toggle collapse
    engine.toggleCollapse('sidebar', 'main');
    expect(engine.isCollapsed('sidebar', 'main')).toBe(true);

    // Collapsed items include collapsed-strip
    const tree1 = renderer.resolveScreen(entry.screens[0], engine);
    const sidebarItems = tree1.children[0] as any;
    expect(sidebarItems.items.some(i => i.kind === 'collapsed-strip')).toBe(true);

    // Toggle overlay
    engine.toggleOverlay('settings');
    expect(engine.isOverlayOpen('settings')).toBe(true);

    // Re-resolve shows overlay open
    const tree2 = renderer.resolveScreen(entry.screens[0], engine);
    expect(tree2.overlays[0].isOpen).toBe(true);

    // Toggle back
    engine.toggleCollapse('sidebar', 'main');
    expect(engine.isCollapsed('sidebar', 'main')).toBe(false);
    engine.toggleOverlay('settings');
    expect(engine.isOverlayOpen('settings')).toBe(false);
  });
});

// ── Adapter Tests ───────────────────────────────────────────

describe('E2E: Adapter with resolved layout', () => {
  it('creates a full serialized grid from layout', () => {
    const entry = createLayoutGrammarEntry(TEST_LAYOUT_YAML);
    const engine = new LayoutEngine();
    const renderer = new Renderer();

    const screen = entry.screens[0];
    const tree = renderer.resolveScreen(screen, engine);

    // Mock dockview API
    let lastGrid: any = null;
    const mockApi = {
      fromJSON: (config: any) => { lastGrid = config.grid; },
      clear: () => { lastGrid = null; },
      width: 1200,
      height: 800,
      getPanel: () => null,
    };

    const adapter = createAdapter({
      gridApi: mockApi,
      engine,
      renderer,
      screens: entry.screens,
      initialScreen: 'main',
      getStoreData: () => ({}),
      inject: () => {},
    });

    adapter.start();

    // The grid should have been built
    expect(lastGrid).not.toBeNull();
    expect(lastGrid.orientation).toBe('HORIZONTAL'); // root direction is row

    // Should have two leaf panels (sidebar + workspace)
    expect(lastGrid.root.type).toBe('branch');
    expect(lastGrid.root.data.length).toBe(2);

    // Sidebar should be 260px wide
    const sidebarLeaf = lastGrid.root.data[0];
    expect(sidebarLeaf.type).toBe('leaf');
    expect(sidebarLeaf.data.id).toBe('sidebar');
    expect(sidebarLeaf.size).toBe(260);

    adapter.dispose();
  });

  it('collapses sidebar via toggleCollapse changes engine state', () => {
    const entry = createLayoutGrammarEntry(TEST_LAYOUT_YAML);
    const engine = new LayoutEngine();
    const renderer = new Renderer();

    let lastGrid: any = null;
    const mockApi = {
      fromJSON: (config: any) => { lastGrid = config.grid; },
      clear: () => {},
      width: 1200,
      height: 800,
      getPanel: () => null,
    };

    const adapter = createAdapter({
      gridApi: mockApi,
      engine,
      renderer,
      screens: entry.screens,
      initialScreen: 'main',
      getStoreData: () => ({}),
      inject: () => {},
    });

    adapter.start();
    expect(lastGrid).not.toBeNull();

    // Verify engine starts uncollapsed
    expect(engine.isCollapsed('sidebar', 'main')).toBe(false);

    // Toggle to collapsed
    adapter.toggleCollapse('sidebar');
    expect(engine.isCollapsed('sidebar', 'main')).toBe(true);

    // Verify the renderer produces collapsed-strip items
    const tree = renderer.resolveScreen(entry.screens[0], engine);
    const sidebar = tree.children[0] as any;
    expect(sidebar.items.some((i: any) => i.kind === 'collapsed-strip')).toBe(true);

    adapter.dispose();
  });

  it('switches screens and rebuilds layout', () => {
    const multiScreenYaml = `
app:
  name: multi-screen-test
screens:
  - id: home
    does: Home screen
    root:
      direction: column
      children:
        - area: header
          height: 60
          sticky: top
          items:
            - type: heading
              text: Header
        - area: content
          flex: 1
          items: []
  - id: dashboard
    does: Dashboard screen
    root:
      direction: row
      children:
        - area: nav
          width: 200
          items:
            - type: heading
              text: Dashboard Nav
        - area: main
          flex: 1
          items: []
`;

    const entry = createLayoutGrammarEntry(multiScreenYaml);
    const engine = new LayoutEngine();
    const renderer = new Renderer();

    let lastGrid: any = null;
    const mockApi = {
      fromJSON: (config: any) => { lastGrid = config.grid; },
      clear: () => {},
      width: 1200,
      height: 800,
      getPanel: () => null,
    };

    const adapter = createAdapter({
      gridApi: mockApi,
      engine,
      renderer,
      screens: entry.screens,
      initialScreen: 'home',
      getStoreData: () => ({}),
      inject: () => {},
    });

    adapter.start();

    // Home screen: column layout, header is a bar (sticky top)
    expect(lastGrid.orientation).toBe('VERTICAL');
    expect(lastGrid.root.data.length).toBe(2);
    expect(lastGrid.root.data[0].data.id).toBe('header');
    expect(lastGrid.root.data[0].data.params.panelType).toBe('bar');

    // Switch to dashboard
    adapter.switchScreen('dashboard');
    expect(lastGrid.orientation).toBe('HORIZONTAL');
    expect(lastGrid.root.data.length).toBe(2);
    expect(lastGrid.root.data[0].data.id).toBe('nav');

    adapter.dispose();
  });

  it('registers callbacks for collapsible areas', () => {
    const entry = createLayoutGrammarEntry(TEST_LAYOUT_YAML);
    const engine = new LayoutEngine();
    const renderer = new Renderer();

    const mockApi = {
      fromJSON: () => {},
      clear: () => {},
      width: 1200,
      height: 800,
      getPanel: () => null,
    };

    clearPanelCallbacks();

    const adapter = createAdapter({
      gridApi: mockApi,
      engine,
      renderer,
      screens: entry.screens,
      initialScreen: 'main',
      getStoreData: () => ({}),
      inject: () => {},
    });

    adapter.start();

    // Sidebar is collapsible → should have onToggle callback
    const sidebarCallbacks = getPanelCallbacks('sidebar');
    expect(sidebarCallbacks).toBeDefined();
    expect(sidebarCallbacks!.onToggle).toBeDefined();
    expect(sidebarCallbacks!.getStoreData).toBeDefined();

    // Workspace is not collapsible → should not have onToggle
    const workspaceCallbacks = getPanelCallbacks('workspace');
    expect(workspaceCallbacks).toBeDefined();
    expect(workspaceCallbacks!.onToggle).toBeUndefined();
    expect(workspaceCallbacks!.getStoreData).toBeDefined();

    // getStoreData works (returns filtered store data)
    // Note: without piece data in the renderer, sink items become 'missing'
    // and won't have source IDs, so getStoreData returns empty
    const data = sidebarCallbacks!.getStoreData();
    expect(typeof data).toBe('object');

    adapter.dispose();
  });
});

// ── Adapter Discovery Integration ──────────────────────────

describe('E2E: Adapter discovery from monorepo', () => {
  it('discovers kit-svelte and reads its metadata', () => {
    const adapters = discoverAdapters(VICT_ROOT);

    const kitSvelte = adapters.find(a => a.name === 'kit-svelte');
    expect(kitSvelte).toBeDefined();
    expect(kitSvelte!.condition).toBe('space');
    expect(kitSvelte!.dependencies.length).toBeGreaterThanOrEqual(3);
    expect(kitSvelte!.files.length).toBe(5);

    // Verify file paths from adapter.yaml (dynamic files like +page.server.ts
    // are generated by scaffold, not listed in adapter.yaml)
    const filePaths = kitSvelte!.files.map(f => f.path);
    expect(filePaths).toContain('src/routes/+page.svelte');
    expect(filePaths).toContain('svelte.config.js');
  });
});