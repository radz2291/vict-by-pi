// ============================================================
// GRAPH YAML TEST — Error wire round-trips through getGraph()
// ============================================================
//
// Verifies that /graph YAML output preserves error wire flags
// and that the YAML can be parsed back with correct structure.

import { describe, it, expect } from 'vitest';
import { boot } from '../src/boot.js';
import { createTestEntry } from './helpers.js';
import yaml from 'js-yaml';

// ── Grammar with error-compatible types ──────────────────────

const GRAMMAR_YAML = `
grammar:
  name: graph-yaml-test
  types:
    - name: source
      description: Entry point
      connectsTo: [function, sink]
      processor: source
    - name: function
      description: Transforms payloads
      connectsTo: [function, sink, store]
      processor: function
    - name: sink
      description: Terminal
      connectsTo: []
      processor: sink
    - name: store
      description: Reactive store
      connectsTo: [function]
      processor: store
`;

// ── Test cases ───────────────────────────────────────────────

describe('Graph YAML round-trip', () => {
  it('round-trips error wires correctly', async () => {
    const blueprintYaml = `
pieces:
  - id: tap
    type: source
    does: Tap
  - id: worker
    type: function
    does: Process
    handler: echo
  - id: display
    type: sink
    does: Show result
  - id: handle-err
    type: function
    does: Handle error
    handler: error-handler

flows:
  - name: main
    does: Main
    connections:
      - from: tap
        to: worker
        carries: data
      - from: worker
        to: display
        carries: result
      - from: worker
        to: handle-err
        carries: error-signal
        error: true

effects: []
`;

    const entry = createTestEntry({
      grammarYaml: GRAMMAR_YAML,
      blueprintYaml,
      handlers: {
        echo: async (p: any) => p,
        'error-handler': async (p: any) => ({ handled: true, error: p }),
      },
    });

    const app = await boot(entry);
    const graphYaml = app.getGraph();

    // The YAML must contain the error wire flag
    expect(graphYaml).toContain('error: true');

    // Parse the YAML back and verify structure
    const parsed = yaml.load(graphYaml) as any;

    // Find connections within flows
    const flowConnections = parsed.flows[0].connections as any[];
    const errorWires = flowConnections.filter((w: any) => w.error === true);
    expect(errorWires.length).toBe(1);
    expect(errorWires[0].from).toBe('worker');
    expect(errorWires[0].to).toBe('handle-err');

    // Count normal wires (no error flag)
    const normalWires = flowConnections.filter((w: any) => !w.error);
    expect(normalWires.length).toBe(2);

    // Total wires must be 3
    expect(flowConnections.length).toBe(3);
  });

  it('round-trips graph with no error wires', async () => {
    const blueprintYaml = `
pieces:
  - id: tap
    type: source
    does: Tap
  - id: process
    type: function
    does: Process
    handler: echo
  - id: show
    type: sink
    does: Show

flows:
  - name: main
    does: Main
    connections:
      - from: tap
        to: process
        carries: input
      - from: process
        to: show
        carries: result

effects: []
`;

    const entry = createTestEntry({
      grammarYaml: GRAMMAR_YAML,
      blueprintYaml,
      handlers: { echo: async (p: any) => p },
    });

    const app = await boot(entry);
    const graphYaml = app.getGraph();

    // No error wires in the YAML
    expect(graphYaml).not.toContain('error: true');

    const parsed = yaml.load(graphYaml) as any;
    const connections = parsed.flows[0].connections as any[];

    // All wires have no error flag
    expect(connections.length).toBe(2);
    for (const w of connections) {
      expect(w.error).toBeFalsy();
    }
  });

  it('round-trips mixed normal + error wires (3 connections, 1 error)', async () => {
    const blueprintYaml = `
pieces:
  - id: input
    type: source
    does: Input
  - id: compute
    type: function
    does: Compute
    handler: compute
  - id: output
    type: sink
    does: Output
  - id: fallback
    type: function
    does: Handle error
    handler: fallback

flows:
  - name: flow
    does: Flow
    connections:
      - from: input
        to: compute
        carries: data
      - from: compute
        to: output
        carries: result
      - from: compute
        to: fallback
        carries: error-data
        error: true

effects: []
`;

    const entry = createTestEntry({
      grammarYaml: GRAMMAR_YAML,
      blueprintYaml,
      handlers: {
        compute: async (p: any) => ({ ...p, computed: true }),
        fallback: async (p: any) => ({ handled: true }),
      },
    });

    const app = await boot(entry);
    const graphYaml = app.getGraph();

    // Parse back
    const parsed = yaml.load(graphYaml) as any;

    // 4 pieces
    const pieces = parsed.pieces as any[];
    expect(pieces.length).toBe(4);

    // 3 connections in the flow
    const connections = parsed.flows[0].connections as any[];
    expect(connections.length).toBe(3);

    // Find each wire by its from/to
    const normalToCompute = connections.find(w => w.from === 'input' && w.to === 'compute');
    const normalToOutput = connections.find(w => w.from === 'compute' && w.to === 'output');
    const errorToFallback = connections.find(w => w.from === 'compute' && w.to === 'fallback');

    expect(normalToCompute).toBeDefined();
    expect(normalToOutput).toBeDefined();
    expect(errorToFallback).toBeDefined();

    // Normal wires don't have error flag
    expect(normalToCompute!.error).toBeFalsy();
    expect(normalToOutput!.error).toBeFalsy();

    // Error wire has error: true
    expect(errorToFallback!.error).toBe(true);
    expect(errorToFallback!.carries).toBe('error-data');
  });

  it('quotes strings with colons in does fields', async () => {
    const blueprintYaml = `
pieces:
  - id: classify
    type: function
    does: 'Classify: auto-approve under $500'
    handler: classify
  - id: output
    type: sink
    does: Show result

flows:
  - name: main
    does: 'Classify: route items'
    connections:
      - from: classify
        to: output
        carries: 'classified: results'

effects: []
`;

    const entry = createTestEntry({
      grammarYaml: GRAMMAR_YAML,
      blueprintYaml,
      handlers: { classify: async (p: any) => p },
    });

    const app = await boot(entry);
    const graphYaml = app.getGraph();

    // Parse back — must not throw
    const parsed = yaml.load(graphYaml) as any;

    // Verify the does field with colon round-trips correctly
    const classifyPiece = (parsed.pieces as any[]).find((p: any) => p.id === 'classify');
    expect(classifyPiece.does).toBe('Classify: auto-approve under $500');

    // Flow does with colon
    expect(parsed.flows[0].does).toBe('Classify: route items');

    // Wire carries with colon
    expect(parsed.flows[0].connections[0].carries).toBe('classified: results');
  });

  it('does not quote simple strings unnecessarily', async () => {
    const blueprintYaml = `
pieces:
  - id: simple-fn
    type: function
    does: Simple process
    handler: echo
  - id: show
    type: sink
    does: Show result

flows:
  - name: main
    does: Main flow
    connections:
      - from: simple-fn
        to: show
        carries: data

effects: []
`;

    const entry = createTestEntry({
      grammarYaml: GRAMMAR_YAML,
      blueprintYaml,
      handlers: { echo: async (p: any) => p },
    });

    const app = await boot(entry);
    const graphYaml = app.getGraph();

    // Simple strings should NOT be quoted
    expect(graphYaml).toContain('does: Simple process');
    expect(graphYaml).not.toContain("does: 'Simple process'");
    expect(graphYaml).toContain('does: Main flow');
    expect(graphYaml).toContain('carries: data');
  });
});