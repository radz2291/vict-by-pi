// ============================================================
// BOOT TESTS — bootVict() with mock YAMLs
// ============================================================
//
// Tests the full bootVict flow: multi-language boot + layout
// parsing + store subscription. Uses YAML strings that match
// the framework's grammar/blueprint format.

import { describe, it, expect } from 'vitest';
import { bootVict } from '../src/boot.js';

// ── Test YAMLs ─────────────────────────────────────────────

const APP_YAML = `
app:
  name: test-app

grammars:
  - id: app
    file: grammar.yaml

blueprints:
  - grammar: app
    file: blueprint.yaml

cross-connections: []
cross-flows: []
`;

const GRAMMAR_YAML = `
grammar:
  name: test-app

  types:
    - name: source
      description: Entry point
      connectsTo: [function]
      properties:
        - name: kind
          description: Kind
      processor: source
    - name: function
      description: Transform
      connectsTo: [sink, store]
      properties:
        - name: handler
          description: Handler name
      processor: function
    - name: sink
      description: Output
      connectsTo: []
      properties:
        - name: format
          description: Format
      processor: sink
    - name: store
      description: Store
      connectsTo: [function]
      properties:
        - name: persist
          description: Persist mode
      processor: store

  validConnections:
    - [source, function]
    - [function, sink]
    - [function, store]
    - [store, function]

  effects: []
`;

const BLUEPRINT_YAML = `
pieces:
  - id: search-input
    type: source
    does: Search input
    kind: tap
    field: query
  - id: process-search
    type: function
    does: Process search
    behavior:
      type: map
      query: query
  - id: search-results
    type: store
    does: Search results
  - id: display-results
    type: sink
    does: Display results
    format: list
    source: search-results

flows:
  - name: search-flow
    does: Search
    connections:
      - from: search-input
        to: process-search
        carries: data
      - from: process-search
        to: search-results
        carries: data
`;

const LAYOUT_YAML = `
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
            - type: separator
        - area: content
          flex: 1
          items:
            - type: sink
              id: display-results

  - id: settings
    does: Settings
    root:
      direction: column
      children:
        - area: settings-body
          items:
            - type: heading
              text: Settings
`;

const MINIMAL_APP_YAML = `
app:
  name: minimal

grammars:
  - id: app
    file: grammar.yaml

blueprints:
  - grammar: app
    file: blueprint.yaml

cross-connections: []
cross-flows: []
`;

const MINIMAL_BLUEPRINT_YAML = `
pieces:
  - id: tap
    type: source
    does: Tap
    kind: tap
    field: text

flows: []
`;

const MINIMAL_LAYOUT_YAML = `
app:
  name: minimal-layout

screens:
  - id: home
    does: Home
    root:
      direction: column
      children:
        - area: main-area
          items: []
`;

// ── Tests ──────────────────────────────────────────────────

describe('bootVict', () => {
  it('boots a multi-language app with layout', async () => {
    const result = await bootVict({
      appYaml: APP_YAML,
      grammars: {
        app: {
          grammarYaml: GRAMMAR_YAML,
          blueprintYaml: BLUEPRINT_YAML,
        },
      },
      layoutYaml: LAYOUT_YAML,
    });

    expect(result.app).toBeDefined();
    expect(result.screens).toBeDefined();
    expect(result.renderer).toBeDefined();
    expect(result.engine).toBeDefined();
    expect(result.subscribe).toBeDefined();
  });

  it('parses screens from layout YAML', async () => {
    const result = await bootVict({
      appYaml: APP_YAML,
      grammars: {
        app: {
          grammarYaml: GRAMMAR_YAML,
          blueprintYaml: BLUEPRINT_YAML,
        },
      },
      layoutYaml: LAYOUT_YAML,
    });

    expect(result.screens).toHaveLength(2);
    expect(result.screens[0].id).toBe('main');
    expect(result.screens[1].id).toBe('settings');
  });

  it('creates pieces in the running app', async () => {
    const result = await bootVict({
      appYaml: APP_YAML,
      grammars: {
        app: {
          grammarYaml: GRAMMAR_YAML,
          blueprintYaml: BLUEPRINT_YAML,
        },
      },
      layoutYaml: LAYOUT_YAML,
    });

    const state = result.app.inspect();
    expect(state.pieces.length).toBeGreaterThan(0);

    const pieceIds = state.pieces.map(p => p.id);
    expect(pieceIds).toContain('search-input');
    expect(pieceIds).toContain('search-results');
    expect(pieceIds).toContain('display-results');
  });

  it('subscribe receives initial store data', async () => {
    const result = await bootVict({
      appYaml: APP_YAML,
      grammars: {
        app: {
          grammarYaml: GRAMMAR_YAML,
          blueprintYaml: BLUEPRINT_YAML,
        },
      },
      layoutYaml: LAYOUT_YAML,
    });

    let received: Record<string, any[]> | undefined;
    result.subscribe((stores) => {
      received = stores;
    });

    // Initial state should have the store (empty)
    expect(received).toBeDefined();
    expect('search-results' in (received ?? {})).toBe(true);
  });

  it('provides a renderer with piece map set', async () => {
    const result = await bootVict({
      appYaml: APP_YAML,
      grammars: {
        app: {
          grammarYaml: GRAMMAR_YAML,
          blueprintYaml: BLUEPRINT_YAML,
        },
      },
      layoutYaml: LAYOUT_YAML,
    });

    const piece = result.renderer.getPiece('search-input');
    expect(piece).toBeDefined();
    expect(piece.id).toBe('search-input');
  });

  it('provides a layout engine for interactive state', async () => {
    const result = await bootVict({
      appYaml: APP_YAML,
      grammars: {
        app: {
          grammarYaml: GRAMMAR_YAML,
          blueprintYaml: BLUEPRINT_YAML,
        },
      },
      layoutYaml: LAYOUT_YAML,
    });

    expect(result.engine.isOverlayOpen('test')).toBe(false);
    result.engine.toggleOverlay('test');
    expect(result.engine.isOverlayOpen('test')).toBe(true);
  });

  it('boots with minimal YAMLs', async () => {
    const result = await bootVict({
      appYaml: MINIMAL_APP_YAML,
      grammars: {
        app: {
          grammarYaml: GRAMMAR_YAML,
          blueprintYaml: MINIMAL_BLUEPRINT_YAML,
        },
      },
      layoutYaml: MINIMAL_LAYOUT_YAML,
    });

    expect(result.app).toBeDefined();
    expect(result.screens).toHaveLength(1);
    expect(result.screens[0].id).toBe('home');
  });

  it('app executes source → store flow', async () => {
    const result = await bootVict({
      appYaml: APP_YAML,
      grammars: {
        app: {
          grammarYaml: GRAMMAR_YAML,
          blueprintYaml: BLUEPRINT_YAML,
        },
      },
      layoutYaml: MINIMAL_LAYOUT_YAML,
    });

    const execResult = await result.app.execute('search-input', { query: 'test' });
    // Flow completes (may have warnings but not errors that stop it)
    expect(execResult.duration).toBeGreaterThanOrEqual(0);
  });
});
