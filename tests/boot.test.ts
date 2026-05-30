// ============================================================
// BOOT TESTS — bootVict entry creation and layout
// ============================================================
//
// Tests the boot convenience function's dependencies:
// - Layout grammar entry creation
// - App grammar entry creation (if lang-app is available)
// - LayoutEngine interactive state
// - Renderer resolution
// The actual bootVict() requires a running runtime server
// and is tested via integration, not unit tests.

import { describe, it, expect } from 'vitest';
import { createLayoutGrammarEntry, LayoutEngine, Renderer } from '@vict/lang-space';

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