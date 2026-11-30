// ============================================================
// BOOT ENTRY TESTS — createLayoutGrammarEntry()
// ============================================================

import { describe, it, expect } from 'vitest';
import { createLayoutGrammarEntry } from '../src/boot-entry.js';

const SIMPLE_LAYOUT_YAML = `
app:
  name: test-app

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
              text: Nav
        - area: content
          items:
            - type: sink
              id: main-output
`;

const MULTI_SCREEN_LAYOUT_YAML = `
app:
  name: multi-app

screens:
  - id: dashboard
    does: Dashboard view
    default: true
    root:
      direction: column
      children:
        - area: header
          sticky: top
          items:
            - type: heading
              text: Dashboard
        - area: body
          items:
            - type: sink
              id: dashboard-data

  - id: settings
    does: Settings screen
    root:
      direction: column
      children:
        - area: settings-content
          items:
            - type: sink
              id: settings-data

    overlays:
      - id: help-overlay
        anchor: right
        blocking: true
        items:
          - type: heading
            text: Help
`;

const LAYOUT_WITH_OVERLAYS = `
app:
  name: overlay-app

screens:
  - id: main
    does: Main screen
    root:
      direction: row
      children:
        - area: content
          items: []
    overlays:
      - id: sidebar-overlay
        anchor: left
        width: 300
        items:
          - type: heading
            text: Sidebar
      - id: modal-overlay
        anchor: center
        blocking: true
        width: 500
        height: 400
        items:
          - type: sink
            id: modal-content
`;

describe('createLayoutGrammarEntry', () => {
  it('returns a valid GrammarEntry with empty engine data', () => {
    const entry = createLayoutGrammarEntry(SIMPLE_LAYOUT_YAML);

    // GrammarEntry shape
    expect(entry.grammar).toBeDefined();
    expect(entry.parsedBlueprint).toBeDefined();
    expect(entry.screens).toBeDefined();

    // Grammar is a GrammarDefinition
    expect(entry.grammar.id).toBe('layout');
    expect(entry.grammar.types).toEqual(['container', 'area', 'overlay']);
    expect(entry.grammar.validConnections).toEqual([]);

    // Engine data is empty — layout is structural, not data flow
    expect(entry.parsedBlueprint.engine.nodes).toEqual([]);
    expect(entry.parsedBlueprint.engine.edges).toEqual([]);
    expect(entry.parsedBlueprint.pieces).toEqual([]);
    expect(entry.parsedBlueprint.flows).toEqual([]);
    expect(entry.parsedBlueprint.effects).toEqual([]);
  });

  it('parses screens from layout YAML', () => {
    const entry = createLayoutGrammarEntry(SIMPLE_LAYOUT_YAML);

    expect(entry.screens).toHaveLength(1);
    expect(entry.screens[0].id).toBe('main');
    expect(entry.screens[0].does).toBe('Main screen');
  });

  it('parses multiple screens', () => {
    const entry = createLayoutGrammarEntry(MULTI_SCREEN_LAYOUT_YAML);

    expect(entry.screens).toHaveLength(2);
    expect(entry.screens[0].id).toBe('dashboard');
    expect(entry.screens[0].default).toBe(true);
    expect(entry.screens[1].id).toBe('settings');
  });

  it('parses overlays from layout YAML', () => {
    const entry = createLayoutGrammarEntry(LAYOUT_WITH_OVERLAYS);

    expect(entry.screens).toHaveLength(1);
    expect(entry.screens[0].overlays).toHaveLength(2);
    expect(entry.screens[0].overlays[0].id).toBe('sidebar-overlay');
    expect(entry.screens[0].overlays[0].anchor).toBe('left');
    expect(entry.screens[0].overlays[0].width).toBe(300);
    expect(entry.screens[0].overlays[1].id).toBe('modal-overlay');
    expect(entry.screens[0].overlays[1].blocking).toBe(true);
  });

  it('stores screens on the grammar instance', () => {
    const entry = createLayoutGrammarEntry(SIMPLE_LAYOUT_YAML);
    const grammar = entry.grammar as any;

    expect(grammar.screens).toHaveLength(1);
    expect(grammar.screens[0].id).toBe('main');
  });

  it('grammar implements processNode as passthrough', async () => {
    const entry = createLayoutGrammarEntry(SIMPLE_LAYOUT_YAML);
    const payload = { test: true };

    const result = await entry.grammar.processNode(
      { id: 'test', type: 'area', properties: {} } as any,
      payload
    );

    expect(result.result).toEqual(payload);
    expect(result.targets).toEqual([]);
  });

  it('grammar implements validateEdge as valid', () => {
    const entry = createLayoutGrammarEntry(SIMPLE_LAYOUT_YAML);

    const result = entry.grammar.validateEdge(
      { id: 'e1', from: 'a', to: 'b', properties: {}, scope: 'default' } as any,
      []
    );

    expect(result.valid).toBe(true);
  });

  it('grammar implements validateGraph as valid for empty graph', () => {
    const entry = createLayoutGrammarEntry(SIMPLE_LAYOUT_YAML);

    const result = entry.grammar.validateGraph([], []);

    expect(result.valid).toBe(true);
  });

  it('throws on invalid YAML', () => {
    expect(() => createLayoutGrammarEntry('')).toThrow();
    // Missing root container triggers error
    expect(() => createLayoutGrammarEntry(`
screens:
  - id: test
    does: Test
    root:
      direction: row
      children:
        - area:
            name: oops
`)).toThrow();
  });
});
