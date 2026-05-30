// ============================================================
// INTEGRATION TEST — Full todo app via bootVict + adapter
// ============================================================
//
// Simulates what a SvelteKit app does:
//   1. bootVict() with real YAML
//   2. createAdapter() with mock grid
//   3. subscribe() for reactive store updates
//   4. execute() to add/toggle/delete todos
//   5. Verify stores update, adapter rebuilds, overlays work
//
// This is the end-to-end dogfood test.

import { describe, it, expect } from 'vitest';
import { bootVict, createAdapter } from '../src/index.js';
import type { Adapter } from '../src/adapter.js';
import { LayoutEngine, Renderer } from '@vict/lang-space';

// ── Real YAML from the demo-todo app ───────────────────────

const TODO_APP_YAML = `
app:
  name: todo-app

grammars:
  - id: app
    file: grammar.yaml

blueprints:
  - grammar: app
    file: blueprint.yaml

cross-connections: []
cross-flows: []
`;

const TODO_GRAMMAR_YAML = `
grammar:
  name: app

  types:
    - name: source
      description: Entry point
      connectsTo: [function, fan, gate]
      properties:
        - name: kind
          description: Kind
      processor: source
    - name: function
      description: Transform
      connectsTo: [sink, store, function, external, fan, gate, join]
      properties:
        - name: handler
          description: Handler name
        - name: behavior
          description: Built-in behavior
      processor: function
    - name: sink
      description: Output
      connectsTo: []
      properties:
        - name: format
          description: Format
        - name: source
          description: Store source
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
    - [function, function]
    - [function, sink]
    - [function, store]
    - [store, function]

  effects:
    - name: auth
      phase: pre
      description: Auth check

  contracts:
    - name: error-signal
      fields:
        - name: error
          type: string
          required: true

  behaviors:
    - name: write
      description: Write to store
      fields:
        - name: store
          type: string
          required: true
          description: Store ID
        - name: intent
          type: string
          required: true
          description: Write mode
    - name: map
      description: Map fields
      fields:
        - name: mapping
          type: object
          required: true
          description: Mapping
`;

const TODO_BLUEPRINT_YAML = `
pieces:
  - id: add-todo
    type: source
    does: Add a new todo
    kind: submit
    field: text
  - id: write-todo
    type: function
    does: Write todo to store
    behavior: write
    store: todos
    intent: append
  - id: toggle-todo
    type: source
    does: Toggle todo
    kind: tap
    field: id
  - id: update-todo
    type: function
    does: Upsert todo
    behavior: write
    store: todos
    intent: upsert
  - id: delete-todo
    type: source
    does: Delete a todo
    kind: tap
    field: id
  - id: remove-todo
    type: function
    does: Remove todo from store
    behavior: write
    store: todos
    intent: delete
  - id: todos
    type: store
    does: Todo items
  - id: todo-list
    type: sink
    does: Display todos
    format: list
    source: todos

flows:
  - name: add-flow
    does: Add a new todo
    connections:
      - from: add-todo
        to: write-todo
        carries: data
  - name: toggle-flow
    does: Toggle a todo
    connections:
      - from: toggle-todo
        to: update-todo
        carries: data
  - name: delete-flow
    does: Delete a todo
    connections:
      - from: delete-todo
        to: remove-todo
        carries: data
`;

const TODO_LAYOUT_YAML = `
app:
  name: todo-app

screens:
  - id: main
    does: Main screen
    root:
      direction: row
      children:
        - area: sidebar
          width: 300
          collapsible: true
          items:
            - type: heading
              text: Add Todo
            - type: sink
              id: todo-list
              contains-inputs:
                - add-todo
        - area: content
          flex: 1
          items:
            - type: heading
              text: All Todos
            - type: sink
              id: todo-list
    overlays:
      - id: help
        anchor: right
        width: 320
        items:
          - type: heading
            text: Help
`;

// ── Mock grid API ──────────────────────────────────────────

function createMockGridApi() {
  const log: string[] = [];
  return {
    log,
    fromJSON(data: any) { log.push('fromJSON'); },
    clear() { log.push('clear'); },
    layout(w: number, h: number) { log.push(`layout:${w}x${h}`); },
    getPanel(id: string) {
      return { api: { setSize(opts: any) { log.push(`setSize:${id}`); } } };
    },
    width: 1200,
    height: 800,
  };
}

// ── Integration Tests ──────────────────────────────────────

describe('Todo app integration', () => {

  it('boots the full todo app with layout', async () => {
    const result = await bootVict({
      appYaml: TODO_APP_YAML,
      grammars: {
        app: {
          grammarYaml: TODO_GRAMMAR_YAML,
          blueprintYaml: TODO_BLUEPRINT_YAML,
        },
      },
      layoutYaml: TODO_LAYOUT_YAML,
    });

    // App booted
    expect(result.app).toBeDefined();
    expect(result.screens).toHaveLength(1);
    expect(result.screens[0].id).toBe('main');

    // Pieces created
    const state = result.app.inspect();
    const ids = state.pieces.map(p => p.id);
    expect(ids).toContain('add-todo');
    expect(ids).toContain('write-todo');
    expect(ids).toContain('toggle-todo');
    expect(ids).toContain('todos');
    expect(ids).toContain('todo-list');

    // Layout has 2 areas + 1 overlay
    expect(result.screens[0].root.children.length).toBe(2);
    expect(result.screens[0].overlays.length).toBe(1);
  });

  it('adds todos and receives store updates', async () => {
    const result = await bootVict({
      appYaml: TODO_APP_YAML,
      grammars: {
        app: {
          grammarYaml: TODO_GRAMMAR_YAML,
          blueprintYaml: TODO_BLUEPRINT_YAML,
        },
      },
      layoutYaml: TODO_LAYOUT_YAML,
    });

    let storeSnapshot: Record<string, any[]> = {};
    result.subscribe((stores) => {
      storeSnapshot = stores;
    });

    // Add first todo
    await result.app.execute('add-todo', { text: 'Build the demo', id: '1' });

    // Store should have 1 todo
    expect(storeSnapshot['todos']).toBeDefined();
    expect(storeSnapshot['todos'].length).toBe(1);
    expect(storeSnapshot['todos'][0].text).toBe('Build the demo');

    // Add second todo
    await result.app.execute('add-todo', { text: 'Test everything', id: '2' });

    // Store should have 2 todos
    expect(storeSnapshot['todos'].length).toBe(2);
    expect(storeSnapshot['todos'][1].text).toBe('Test everything');
  });

  it('toggles a todo via upsert', async () => {
    const result = await bootVict({
      appYaml: TODO_APP_YAML,
      grammars: {
        app: {
          grammarYaml: TODO_GRAMMAR_YAML,
          blueprintYaml: TODO_BLUEPRINT_YAML,
        },
      },
      layoutYaml: TODO_LAYOUT_YAML,
    });

    let storeSnapshot: Record<string, any[]> = {};
    result.subscribe((stores) => { storeSnapshot = stores; });

    // Add a todo
    await result.app.execute('add-todo', { text: 'Toggle me', id: '1' });

    // Toggle it
    await result.app.execute('toggle-todo', { id: '1', text: 'Toggle me', completed: true });

    // Verify completed flag set
    expect(storeSnapshot['todos'].length).toBe(1);
    expect(storeSnapshot['todos'][0].completed).toBe(true);
  });

  it('deletes a todo', async () => {
    const result = await bootVict({
      appYaml: TODO_APP_YAML,
      grammars: {
        app: {
          grammarYaml: TODO_GRAMMAR_YAML,
          blueprintYaml: TODO_BLUEPRINT_YAML,
        },
      },
      layoutYaml: TODO_LAYOUT_YAML,
    });

    let storeSnapshot: Record<string, any[]> = {};
    result.subscribe((stores) => { storeSnapshot = stores; });

    // Add two todos
    await result.app.execute('add-todo', { text: 'Keep me', id: '1' });
    await result.app.execute('add-todo', { text: 'Delete me', id: '2' });
    expect(storeSnapshot['todos'].length).toBe(2);

    // Delete one
    await result.app.execute('delete-todo', { id: '2' });
    expect(storeSnapshot['todos'].length).toBe(1);
    expect(storeSnapshot['todos'][0].text).toBe('Keep me');
  });

  it('creates adapter and builds grid from resolved layout', async () => {
    const booted = await bootVict({
      appYaml: TODO_APP_YAML,
      grammars: {
        app: {
          grammarYaml: TODO_GRAMMAR_YAML,
          blueprintYaml: TODO_BLUEPRINT_YAML,
        },
      },
      layoutYaml: TODO_LAYOUT_YAML,
    });

    let stores: Record<string, any[]> = {};
    booted.subscribe((s) => { stores = s; });

    const gridApi = createMockGridApi();
    const adapter = createAdapter({
      gridApi,
      engine: booted.engine,
      renderer: booted.renderer,
      screens: booted.screens,
      initialScreen: 'main',
      getStoreData: () => stores,
      inject: (id, payload) => booted.app.execute(id, payload),
    });

    adapter.start();

    // Grid API was called to build layout
    expect(gridApi.log).toContain('fromJSON');
  });

  it('full CRUD cycle: add → toggle → verify → delete → verify empty', async () => {
    const booted = await bootVict({
      appYaml: TODO_APP_YAML,
      grammars: {
        app: {
          grammarYaml: TODO_GRAMMAR_YAML,
          blueprintYaml: TODO_BLUEPRINT_YAML,
        },
      },
      layoutYaml: TODO_LAYOUT_YAML,
    });

    let stores: Record<string, any[]> = {};
    booted.subscribe((s) => { stores = s; });

    // 1. Add three todos
    await booted.app.execute('add-todo', { text: 'First', id: '1' });
    await booted.app.execute('add-todo', { text: 'Second', id: '2' });
    await booted.app.execute('add-todo', { text: 'Third', id: '3' });
    expect(stores['todos'].length).toBe(3);

    // 2. Toggle first and third
    await booted.app.execute('toggle-todo', { id: '1', text: 'First', completed: true });
    await booted.app.execute('toggle-todo', { id: '3', text: 'Third', completed: true });

    const completed = stores['todos'].filter((t: any) => t.completed);
    expect(completed.length).toBe(2);

    // 3. Delete second
    await booted.app.execute('delete-todo', { id: '2' });
    expect(stores['todos'].length).toBe(2);
    expect(stores['todos'].map((t: any) => t.text).sort()).toEqual(['First', 'Third']);

    // 4. Delete remaining
    await booted.app.execute('delete-todo', { id: '1' });
    await booted.app.execute('delete-todo', { id: '3' });
    expect(stores['todos'].length).toBe(0);
  });

  it('overlay toggle works through the adapter', async () => {
    const booted = await bootVict({
      appYaml: TODO_APP_YAML,
      grammars: {
        app: {
          grammarYaml: TODO_GRAMMAR_YAML,
          blueprintYaml: TODO_BLUEPRINT_YAML,
        },
      },
      layoutYaml: TODO_LAYOUT_YAML,
    });

    const gridApi = createMockGridApi();
    const adapter = createAdapter({
      gridApi,
      engine: booted.engine,
      renderer: booted.renderer,
      screens: booted.screens,
      initialScreen: 'main',
      getStoreData: () => ({}),
      inject: () => {},
    });

    adapter.start();

    // Overlays exist
    const overlays = adapter.getOverlays();
    expect(overlays.length).toBe(1);
    expect(overlays[0].id).toBe('help');
    expect(overlays[0].isOpen).toBe(false);

    // Toggle open
    adapter.toggleOverlay('help');
    expect(adapter.isOverlayOpen('help')).toBe(true);

    // Updated overlays reflect the open state
    const updated = adapter.getOverlays();
    expect(updated[0].isOpen).toBe(true);

    // Toggle closed
    adapter.toggleOverlay('help');
    expect(adapter.isOverlayOpen('help')).toBe(false);
  });

  it('renderer resolves layout with todo pieces in piece map', async () => {
    const booted = await bootVict({
      appYaml: TODO_APP_YAML,
      grammars: {
        app: {
          grammarYaml: TODO_GRAMMAR_YAML,
          blueprintYaml: TODO_BLUEPRINT_YAML,
        },
      },
      layoutYaml: TODO_LAYOUT_YAML,
    });

    // Renderer has pieces from the booted app
    const piece = booted.renderer.getPiece('todo-list');
    expect(piece).toBeDefined();
    expect(piece.id).toBe('todo-list');
    expect(piece.type).toBe('sink');

    // Resolve the screen
    const tree = booted.renderer.resolveScreen(booted.screens[0], booted.engine);

    // Root has 2 children (sidebar + content)
    expect(tree.children.length).toBe(2);

    // Sidebar area
    const sidebar = tree.children[0] as any;
    expect(sidebar.name).toBe('sidebar');
    expect(sidebar.collapsible).toBe(true);
    expect(sidebar.width).toBe(300);

    // Content area
    const content = tree.children[1] as any;
    expect(content.name).toBe('content');
    expect(content.flex).toBe(1);

    // Overlays resolved
    expect(tree.overlays.length).toBe(1);
    expect(tree.overlays[0].id).toBe('help');
    expect(tree.overlays[0].isOpen).toBe(false);
  });

  it('store subscription fires data-written events during execution', async () => {
    const booted = await bootVict({
      appYaml: TODO_APP_YAML,
      grammars: {
        app: {
          grammarYaml: TODO_GRAMMAR_YAML,
          blueprintYaml: TODO_BLUEPRINT_YAML,
        },
      },
      layoutYaml: TODO_LAYOUT_YAML,
    });

    // Track grammar events directly
    const events: any[] = [];
    booted.app.onGrammarEvent((e: any) => events.push(e));

    // Execute add
    const result = await booted.app.execute('add-todo', { text: 'Track events', id: '99' });

    // Should have data-written event
    const dataWritten = events.filter(e => e.type === 'data-written');
    expect(dataWritten.length).toBeGreaterThan(0);
    expect(dataWritten[0].pieceId).toBe('todos');

    // Execution succeeded
    expect(result.success).toBe(true);

    // Grammar events captured in result
    expect(result.grammarEvents.length).toBeGreaterThan(0);
    expect(result.grammarEvents.some((e: any) => e.type === 'data-written')).toBe(true);
  });
});
