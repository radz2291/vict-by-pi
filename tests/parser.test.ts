// ============================================================
// PARSER TESTS — YAML parsing for layout blueprints
// ============================================================

import { describe, it, expect } from 'vitest';
import { parseLayoutBlueprint } from '../src/parser.js';

describe('parseLayoutBlueprint', () => {

  // ── Basic parsing ──────────────────────────────────────────

  it('parses a screen with root container + area children', () => {
    const yaml = `
app:
  name: Test App
  description: Test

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
        - area: content
          flex: 1
          scroll: true
`;

    const result = parseLayoutBlueprint(yaml);

    expect(result.app.name).toBe('Test App');
    expect(result.screens).toHaveLength(1);
    expect(result.screens[0].id).toBe('main');
    expect(result.screens[0].root.direction).toBe('row');
    expect(result.screens[0].root.children).toHaveLength(2);
  });

  it('parses a screen with nested containers', () => {
    const yaml = `
app:
  name: Nested
  description: Nested containers

screens:
  - id: nested
    does: Nested layout
    root:
      direction: column
      children:
        - container:
            direction: row
            children:
              - area: left
                width: 320
              - area: right
                flex: 1
        - area: bottom
          height: 200
`;

    const result = parseLayoutBlueprint(yaml);
    const screen = result.screens[0];

    expect(screen.root.direction).toBe('column');
    expect(screen.root.children).toHaveLength(2);

    const topContainer = screen.root.children[0];
    expect('direction' in topContainer).toBe(true);
    if ('direction' in topContainer) {
      expect(topContainer.direction).toBe('row');
      expect(topContainer.children).toHaveLength(2);
    }

    const bottomArea = screen.root.children[1];
    expect('name' in bottomArea).toBe(true);
    if ('name' in bottomArea) {
      expect(bottomArea.name).toBe('bottom');
      expect(bottomArea.height).toBe(200);
    }
  });

  it('parses a screen with variants', () => {
    const yaml = `
app:
  name: Variants
  description: Layout with variants

screens:
  - id: dynamic
    does: Dynamic layout
    root:
      direction: row
      active: expanded
      variants:
        expanded:
          - area: full-content
            flex: 1
        compact:
          - area: mini-sidebar
            width: 60
          - area: main
            flex: 1
`;

    const result = parseLayoutBlueprint(yaml);
    const container = result.screens[0].root;

    expect(container.variants).toBeDefined();
    expect(Object.keys(container.variants!)).toHaveLength(2);
    expect(container.active).toBe('expanded');
    expect(container.variants!['expanded']).toHaveLength(1);
    expect(container.variants!['compact']).toHaveLength(2);
  });

  it('parses overlays', () => {
    const yaml = `
app:
  name: Overlay Test
  description: Screen with overlay

screens:
  - id: main
    does: Main
    root:
      direction: column
      children:
        - area: content
          flex: 1
    overlays:
      - id: sidebar
        anchor: left
        width: 320
        scroll: true
        label: Activity
        items:
          - type: heading
            text: Activity Feed
          - type: output
            id: activity-feed
`;

    const result = parseLayoutBlueprint(yaml);
    const screen = result.screens[0];

    expect(screen.overlays).toHaveLength(1);
    expect(screen.overlays[0].id).toBe('sidebar');
    expect(screen.overlays[0].anchor).toBe('left');
    expect(screen.overlays[0].width).toBe(320);
    expect(screen.overlays[0].scroll).toBe(true);
    expect(screen.overlays[0].label).toBe('Activity');
    expect(screen.overlays[0].items).toHaveLength(2);
  });

  // ── Screen items ───────────────────────────────────────────

  it('parses all screen item types', () => {
    const yaml = `
app:
  name: Items
  description: All item types

screens:
  - id: all-items
    does: All items
    root:
      direction: column
      children:
        - area: main
          flex: 1
          items:
            - type: output
              id: chat-messages
            - type: heading
              text: Hello
            - type: separator
            - type: variant-switcher
            - type: overlay-trigger
              overlay: sidebar
    overlays:
      - id: sidebar
        anchor: left
        items:
          - type: output
            id: nav-list
            contains-inputs:
              - nav-selector
            item-actions:
              - delete-item
            item-tap: item-click
`;

    const result = parseLayoutBlueprint(yaml);
    const items = result.screens[0].root.children[0] as any;

    expect(items.items).toHaveLength(5);

    expect(items.items[0]).toEqual({
      kind: 'output',
      id: 'chat-messages',
    });

    expect(items.items[1]).toEqual({
      kind: 'heading',
      text: 'Hello',
    });

    expect(items.items[2]).toEqual({
      kind: 'separator',
    });

    expect(items.items[3]).toEqual({
      kind: 'variant-switcher',
    });

    expect(items.items[4]).toEqual({
      kind: 'overlay-trigger',
      overlay: 'sidebar',
    });

    // Overlay output with extra properties
    const overlayItem = result.screens[0].overlays[0].items![0];
    expect(overlayItem).toMatchObject({
      kind: 'output',
      id: 'nav-list',
      containsInputs: ['nav-selector'],
      itemActions: ['delete-item'],
      itemTap: 'item-click',
    });
  });

  it('parses tabs in areas', () => {
    const yaml = `
app:
  name: Tabs
  description: Area with tabs

screens:
  - id: tabs
    does: Tabbed layout
    root:
      direction: column
      children:
        - area: workspace
          flex: 1
          tabs:
            - label: Chat
              items:
                - type: output
                  id: chat-view
            - label: Research
              items:
                - type: output
                  id: research-view
`;

    const result = parseLayoutBlueprint(yaml);
    const area = result.screens[0].root.children[0] as any;

    expect(area.name).toBe('workspace');
    expect(area.tabs).toHaveLength(2);
    expect(area.tabs[0].label).toBe('Chat');
    expect(area.tabs[1].label).toBe('Research');
    expect(area.tabs[0].items).toHaveLength(1);
  });

  it('parses area sizing and behavior properties', () => {
    const yaml = `
app:
  name: Props
  description: All area properties

screens:
  - id: props
    does: Full properties
    root:
      direction: row
      children:
        - area: sidebar
          width: 320
          min: 36
          max: 600
          collapsible: true
          resizable: true
          scroll: true
          sticky: top
          flex: 1
`;

    const result = parseLayoutBlueprint(yaml);
    const area = result.screens[0].root.children[0] as any;

    expect(area.width).toBe(320);
    expect(area.min).toBe(36);
    expect(area.max).toBe(600);
    expect(area.collapsible).toBe(true);
    expect(area.resizable).toBe(true);
    expect(area.scroll).toBe(true);
    expect(area.sticky).toBe('top');
    expect(area.flex).toBe(1);
  });

  // ── Error cases ────────────────────────────────────────────

  it('accepts an empty screens array', () => {
    const yaml = `
app:
  name: Empty
  description: No screens

screens: []
`;

    const result = parseLayoutBlueprint(yaml);
    expect(result.screens).toHaveLength(0);
  });

  it('rejects unknown screen item type', () => {
    const yaml = `
app:
  name: Bad
  description: Bad item type

screens:
  - id: bad
    does: Bad
    root:
      direction: column
      children:
        - area: main
          items:
            - type: unknown-type
`;

    expect(() => parseLayoutBlueprint(yaml)).toThrow(/Unknown screen item type/);
  });

  it('rejects invalid container direction', () => {
    const yaml = `
app:
  name: Bad
  description: Bad direction

screens:
  - id: bad
    does: Bad
    root:
      direction: diagonal
      children:
        - area: main
`;

    expect(() => parseLayoutBlueprint(yaml)).toThrow(/direction must be/);
  });

  it('rejects area without area key', () => {
    const yaml = `
app:
  name: Bad
  description: No area key

screens:
  - id: bad
    does: Bad
    root:
      direction: column
      children:
        - name: oops
`;

    expect(() => parseLayoutBlueprint(yaml)).toThrow(/area.*container/);
  });
});