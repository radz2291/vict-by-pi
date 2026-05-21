// ============================================================
// BOOT FACTORY TESTS — createLayoutEntry produces valid entry
// ============================================================

import { describe, it, expect } from 'vitest';
import { createLayoutEntry, createRenderer, createLayoutEngine } from '../src/boot-factory.js';

describe('createLayoutEntry', () => {

  const simpleLayoutYaml = `
app:
  name: Test App
  description: A test layout

screens:
  - id: focus
    does: Focus layout
    root:
      direction: row
      children:
        - area: sidebar
          width: 280
          collapsible: true
          items:
            - type: heading
              text: Navigation
        - area: content
          flex: 1
          scroll: true
          items:
            - type: output
              id: main-content
    overlays:
      - id: activity
        anchor: left
        width: 288
        scroll: true
        label: Activity
        items:
          - type: output
            id: activity-feed
`;

  const companionPieces = [
    { id: 'main-content', type: 'output' },
    { id: 'activity-feed', type: 'output' },
  ];

  it('returns grammar + parsedBlueprint + screens', () => {
    const entry = createLayoutEntry({
      layoutYaml: simpleLayoutYaml,
      companionPieces,
    });

    expect(entry.grammar).toBeDefined();
    expect(entry.grammar.id).toBe('layout');
    expect(entry.parsedBlueprint).toBeDefined();
    expect(entry.screens).toBeDefined();
  });

  it('parsedBlueprint has zero engine nodes and zero edges', () => {
    const entry = createLayoutEntry({
      layoutYaml: simpleLayoutYaml,
      companionPieces,
    });

    expect(entry.parsedBlueprint.engine.nodes).toEqual([]);
    expect(entry.parsedBlueprint.engine.edges).toEqual([]);
    expect(entry.parsedBlueprint.pieces).toEqual([]);
    expect(entry.parsedBlueprint.flows).toEqual([]);
    expect(entry.parsedBlueprint.effects).toEqual([]);
  });

  it('screens are correctly parsed from YAML', () => {
    const entry = createLayoutEntry({
      layoutYaml: simpleLayoutYaml,
      companionPieces,
    });

    expect(entry.screens).toHaveLength(1);
    expect(entry.screens[0].id).toBe('focus');
    expect(entry.screens[0].root.direction).toBe('row');
    expect(entry.screens[0].root.children).toHaveLength(2);
    expect(entry.screens[0].overlays).toHaveLength(1);
    expect(entry.screens[0].overlays[0].id).toBe('activity');
  });

  it('checkParser returns empty engine blueprint', () => {
    const entry = createLayoutEntry({
      layoutYaml: simpleLayoutYaml,
      companionPieces,
    });

    const result = entry.checkParser(simpleLayoutYaml);
    expect(result.engine.nodes).toEqual([]);
    expect(result.engine.edges).toEqual([]);
    expect(result.pieces).toEqual([]);
    expect(result.flows).toEqual([]);
    expect(result.effects).toEqual([]);
  });

  it('validates piece references against piece pool', () => {
    const entry = createLayoutEntry({
      layoutYaml: simpleLayoutYaml,
      companionPieces,
    });

    expect(entry.screens).toHaveLength(1);
  });

  it('rejects invalid piece references', () => {
    expect(() => {
      createLayoutEntry({
        layoutYaml: simpleLayoutYaml,
        companionPieces: [],  // No pieces — references will fail
      });
    }).toThrow(/not exist in the piece pool/);
  });

  it('works without companionPieces (validation skipped)', () => {
    // Layout without output references to app-flow pieces
    const noOutputYaml = `
app:
  name: Simple
  description: No output references

screens:
  - id: simple
    does: Simple layout
    root:
      direction: column
      children:
        - area: header
          height: 56
          items:
            - type: heading
              text: App Title
`;

    const entry = createLayoutEntry({
      layoutYaml: noOutputYaml,
    });

    expect(entry.screens).toHaveLength(1);
    expect(entry.screens[0].id).toBe('simple');
  });
});

describe('createRenderer', () => {
  it('creates a renderer from screens and pieces', () => {
    const renderer = createRenderer(
      [{ id: 'test', does: 'Test', root: { direction: 'row', children: [] }, overlays: [] }],
      [{ id: 'piece-1', type: 'output' }],
    );

    expect(renderer).toBeDefined();
    expect(renderer.getPiece('piece-1')).toBeDefined();
    expect(renderer.getPiece('nonexistent')).toBeUndefined();
  });
});

describe('createLayoutEngine', () => {
  it('creates a fresh layout engine', () => {
    const engine = createLayoutEngine();
    expect(engine).toBeDefined();
    expect(engine.getActiveVariant('s1')).toBeUndefined();
    expect(engine.isOverlayOpen('sidebar')).toBe(false);
  });
});