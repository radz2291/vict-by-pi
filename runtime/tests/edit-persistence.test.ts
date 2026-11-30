// ============================================================
// EDIT PERSISTENCE — Tests that /edit writes back to blueprint.yaml
// ============================================================
//
// Verifies the fix for the bug where cli.ts didn't pass
// blueprintPath to boot(), making the persistence code dead.
// Also verifies that persisted YAML is round-trippable.

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { writeFileSync, mkdirSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import yaml from 'js-yaml';
import { boot } from '../src/boot.js';
import { createTestEntry } from './helpers.js';

const GRAMMAR_YAML = `
grammar:
  name: test-app
  types:
    - name: source
      description: Entry point
      connectsTo: [function, sink]
      processor: source
    - name: function
      description: Does work
      connectsTo: [function, sink]
      properties:
        - name: handler
          description: Handler name
      processor: function
    - name: sink
      description: End point
      connectsTo: []
      processor: sink
  effects: []
  contracts: []
  behaviors: []
`;

const BLUEPRINT_YAML = `
pieces:
  - id: source1
    type: source
    does: Entry point
  - id: func1
    type: function
    does: Does work
    properties:
      handler: test-handler

flows:
  - name: main
    does: Main flow
    connections:
      - from: source1
        to: func1
        carries: data
`;

describe('Edit persistence', () => {
  const tmpDir = join(process.cwd(), 'tmp-edit-persist-test');

  beforeEach(() => {
    if (!existsSync(tmpDir)) mkdirSync(tmpDir, { recursive: true });
  });

  afterEach(() => {
    if (existsSync(tmpDir)) rmSync(tmpDir, { recursive: true, force: true });
  });

  it('persists added pieces to blueprint file after /edit', async () => {
    const blueprintPath = join(tmpDir, 'blueprint.yaml');
    writeFileSync(blueprintPath, BLUEPRINT_YAML.trim(), 'utf-8');

    const entry = createTestEntry({
      grammarYaml: GRAMMAR_YAML,
      blueprintYaml: BLUEPRINT_YAML,
      handlers: {
        'test-handler': async (input: any) => ({ ...input, handled: true }),
      },
    });

    const app = await boot({
      grammar: entry.grammar,
      parsedBlueprint: entry.parsedBlueprint,
      checkParser: entry.checkParser,
      blueprintPath,
    });

    const result = app.edit!({
      add: [
        { id: 'sink1', type: 'sink', properties: {} },
        { from: 'func1', to: 'sink1' },
      ],
      remove: [],
    });

    expect(result.applied).toBe(true);

    const persisted = readFileSync(blueprintPath, 'utf-8');
    expect(persisted).toContain('sink1');

    // Parse the YAML — each piece must have does as a top-level field
    const parsed = yaml.load(persisted) as any;
    expect(parsed.pieces).toBeDefined();
    for (const piece of parsed.pieces) {
      expect(piece.does).toBeDefined();
      expect(typeof piece.does).toBe('string');
      // does should NOT be nested inside properties
      if (piece.properties) {
        expect(piece.properties.does).toBeUndefined();
      }
    }
  });

  it('does not persist failed edits to blueprint file', async () => {
    const blueprintPath = join(tmpDir, 'blueprint.yaml');
    writeFileSync(blueprintPath, BLUEPRINT_YAML.trim(), 'utf-8');

    const entry = createTestEntry({
      grammarYaml: GRAMMAR_YAML,
      blueprintYaml: BLUEPRINT_YAML,
    });

    const app = await boot({
      grammar: entry.grammar,
      parsedBlueprint: entry.parsedBlueprint,
      checkParser: entry.checkParser,
      blueprintPath,
    });

    const before = readFileSync(blueprintPath, 'utf-8');

    // Try to add an edge from a nonexistent node — should fail validation
    const result = app.edit!({
      add: [
        { from: 'nonexistent-node', to: 'source1' },
      ],
      remove: [],
    });

    expect(result.applied).toBe(false);

    const after = readFileSync(blueprintPath, 'utf-8');
    expect(after).toBe(before);
  });

  it('persists removed pieces to blueprint file after /edit', async () => {
    const blueprintPath = join(tmpDir, 'blueprint.yaml');
    writeFileSync(blueprintPath, BLUEPRINT_YAML.trim(), 'utf-8');

    const entry = createTestEntry({
      grammarYaml: GRAMMAR_YAML,
      blueprintYaml: BLUEPRINT_YAML,
    });

    const app = await boot({
      grammar: entry.grammar,
      parsedBlueprint: entry.parsedBlueprint,
      checkParser: entry.checkParser,
      blueprintPath,
    });

    const result = app.edit!({
      add: [],
      remove: [
        { type: 'edge', id: 'main:source1->func1:0' },
        { type: 'node', id: 'func1' },
      ],
    });

    expect(result.applied).toBe(true);

    const persisted = readFileSync(blueprintPath, 'utf-8');
    expect(persisted).not.toContain('func1');
  });

  it('persisted YAML is parseable by blueprint parser (round-trip)', async () => {
    const blueprintPath = join(tmpDir, 'blueprint.yaml');
    writeFileSync(blueprintPath, BLUEPRINT_YAML.trim(), 'utf-8');

    const entry = createTestEntry({
      grammarYaml: GRAMMAR_YAML,
      blueprintYaml: BLUEPRINT_YAML,
    });

    const app = await boot({
      grammar: entry.grammar,
      parsedBlueprint: entry.parsedBlueprint,
      checkParser: entry.checkParser,
      blueprintPath,
    });

    // Edit: add a sink
    app.edit!({
      add: [
        { id: 'sink1', type: 'sink', properties: {} },
        { from: 'func1', to: 'sink1' },
      ],
      remove: [],
    });

    // Read the persisted YAML
    const persisted = readFileSync(blueprintPath, 'utf-8');

    // Parse it back — must not throw
    const reParsed = entry.checkParser(persisted);
    expect(reParsed.engine.nodes.length).toBe(3); // source1 + func1 + sink1
    expect(reParsed.engine.edges.length).toBe(2); // source1->func1 + func1->sink1
  });

  it('does not persist when blueprintPath is undefined', async () => {
    const blueprintPath = join(tmpDir, 'blueprint.yaml');
    writeFileSync(blueprintPath, BLUEPRINT_YAML.trim(), 'utf-8');

    const entry = createTestEntry({
      grammarYaml: GRAMMAR_YAML,
      blueprintYaml: BLUEPRINT_YAML,
    });

    // Boot WITHOUT blueprintPath — this was the original bug
    const app = await boot({
      grammar: entry.grammar,
      parsedBlueprint: entry.parsedBlueprint,
      checkParser: entry.checkParser,
    });

    const before = readFileSync(blueprintPath, 'utf-8');

    app.edit!({
      add: [
        { id: 'sink1', type: 'sink', properties: {} },
      ],
      remove: [],
    });

    // File should be unchanged — no persistence without blueprintPath
    const after = readFileSync(blueprintPath, 'utf-8');
    expect(after).toBe(before);
  });

  it('round-trip: persisted YAML parses back to same pieces, flows, and edges', async () => {
    const blueprintPath = join(tmpDir, 'blueprint.yaml');
    writeFileSync(blueprintPath, BLUEPRINT_YAML.trim(), 'utf-8');

    const entry = createTestEntry({
      grammarYaml: GRAMMAR_YAML,
      blueprintYaml: BLUEPRINT_YAML,
    });

    const app = await boot({
      grammar: entry.grammar,
      parsedBlueprint: entry.parsedBlueprint,
      checkParser: entry.checkParser,
      blueprintPath,
    });

    // Edit: add a sink + wire with properties
    app.edit!({
      add: [
        { id: 'sink1', type: 'sink', properties: { does: 'Show results', format: 'list' } },
        { from: 'func1', to: 'sink1', properties: { carries: 'output' }, scope: 'main' },
      ],
      remove: [],
    });

    // Read the persisted YAML from disk
    const persisted = readFileSync(blueprintPath, 'utf-8');

    // 1. Parse it back through the blueprint parser — must not throw
    const reParsed = entry.checkParser(persisted);

    // 2. Same node count as live graph
    expect(reParsed.engine.nodes.length).toBe(3); // source1 + func1 + sink1

    // 3. Same edge count as live graph
    expect(reParsed.engine.edges.length).toBe(2); // source1->func1 + func1->sink1

    // 4. Every piece has 'does' as a top-level string
    const parsed = yaml.load(persisted) as any;
    for (const piece of parsed.pieces) {
      expect(piece.does).toBeDefined();
      expect(typeof piece.does).toBe('string');
      // does must NOT be nested inside properties
      if (piece.properties) {
        expect(piece.properties.does).toBeUndefined();
      }
    }

    // 5. Flows section exists with connections
    expect(parsed.flows).toBeDefined();
    expect(parsed.flows.length).toBeGreaterThan(0);
    const flow = parsed.flows[0];
    expect(flow.name).toBeDefined();
    expect(flow.does).toBeDefined();
    expect(flow.connections.length).toBe(2);

    // 6. Connection properties survive round-trip
    const sinkConn = flow.connections.find((c: any) => c.to === 'sink1');
    expect(sinkConn).toBeDefined();
    expect(sinkConn.carries).toBe('output');
  });
});