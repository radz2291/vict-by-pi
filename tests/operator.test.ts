// ============================================================
// OPERATOR TEST — typed HTTP client for every Vict endpoint
// ============================================================
//
// Integration tests using a real HTTP server (via @vict/runtime).
// The operator is tested against actual wire format.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Operator } from '../src/operator.js';
import { boot, serve, toServable } from '@vict/runtime';
import { parseGrammar, parseBlueprint } from '@vict/grammar';
import { AppGrammar } from '@vict/lang-app';
import type { GrammarData } from '@vict/lang-app';
import type { ParsedBlueprintData } from '@vict/engine';
import type { HttpInstance } from '@vict/runtime';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

// ── Test fixtures ───────────────────────────────────────────

const TEST_DIR = join(import.meta.dirname, '__operator_test_app__');

const grammarYaml = `
grammar:
  name: test-grammar

  types:
    - name: source
      description: Entry point
      connectsTo: [function]
      properties:
        - name: handler
          description: Handler name
        - name: kind
          description: Source variant

    - name: function
      description: Workhorse piece
      connectsTo: [function, sink, store, fan, gate, join]
      properties:
        - name: handler
          description: Handler function name
        - name: input
          description: Input contract
        - name: output
          description: Output contract

    - name: sink
      description: Terminal piece
      connectsTo: []
      properties: []

    - name: store
      description: Data store
      connectsTo: [function]
      properties: []

    - name: fan
      description: Parallel fan-out
      connectsTo: [function, join]
      properties:
        - name: over
          description: Array field to iterate
        - name: as
          description: Name for each item

    - name: gate
      description: Suspends execution
      connectsTo: [function]
      properties: []

    - name: join
      description: Collects fan results
      connectsTo: [function, sink]
      properties: []

    - name: external
      description: External service
      connectsTo: [function, sink]
      properties:
        - name: url
          description: Service URL

  validConnections:
    - [source, function]
    - [function, function]
    - [function, sink]
    - [function, store]
    - [function, fan]
    - [function, gate]
    - [function, join]
    - [store, function]
    - [fan, function]
    - [fan, join]
    - [gate, function]
    - [join, function]
    - [join, sink]
    - [external, function]
    - [external, sink]

  contracts:
    - name: error-signal
      fields:
        - name: pieceId
          type: string
          required: true
        - name: error
          type: string
          required: true

  behaviors:
    - name: map
      description: Transform fields
      fields:
        - name: from
          description: Source field
        - name: to
          description: Target field
    - name: call
      description: HTTP call
      fields:
        - name: url
          description: Target URL
        - name: method
          description: HTTP method
    - name: write
      description: Write to store
      fields:
        - name: store
          description: Target store ID
    - name: route
      description: Conditional routing
      fields:
        - name: field
          description: Field to check
    - name: default
      description: Provide fallback
      fields:
        - name: value
          description: Fallback value
`;

const blueprintYaml = `
pieces: []
flows: []
effects: []
`;

let httpServer: HttpInstance;
let operator: Operator;

// ── Setup / Teardown ────────────────────────────────────────

beforeAll(async () => {
  mkdirSync(TEST_DIR, { recursive: true });
  writeFileSync(join(TEST_DIR, 'grammar.yaml'), grammarYaml);
  writeFileSync(join(TEST_DIR, 'blueprint.yaml'), blueprintYaml);

  const parsedGrammar = parseGrammar(grammarYaml);
  const grammarData: GrammarData = {
    id: parsedGrammar.id,
    types: parsedGrammar.types.map(t => t.name),
    validConnections: parsedGrammar.validConnections,
    effectPhases: new Map(parsedGrammar.effectTypes.map(e => [e.name, e.phase])),
    contracts: parsedGrammar.contracts as any,
    typeDefinitions: parsedGrammar.types,
    behaviors: parsedGrammar.behaviors,
    guide: parsedGrammar.guide as any,
  };
  const grammar = new AppGrammar(grammarData);

  const parsed = parseBlueprint(blueprintYaml);
  const parsedBlueprint: ParsedBlueprintData = {
    engine: parsed.engine,
    pieces: parsed.pieces,
    flows: parsed.flows,
    effects: parsed.effects,
  };
  const checkParser = (yaml: string): ParsedBlueprintData => {
    const p = parseBlueprint(yaml);
    return { engine: p.engine, pieces: p.pieces, flows: p.flows, effects: p.effects };
  };

  const app = await boot({
    grammar,
    parsedBlueprint,
    checkParser,
    blueprintPath: join(TEST_DIR, 'blueprint.yaml'),
  });

  const servable = toServable(app);
  httpServer = await serve(servable, { port: 0 });
  operator = new Operator(httpServer.url);
});

afterAll(() => {
  httpServer?.close();
  rmSync(TEST_DIR, { recursive: true, force: true });
});

// ── Tests ───────────────────────────────────────────────────

describe('Operator', () => {

  // ── brief() ───────────────────────────────────────────────

  describe('brief()', () => {
    it('returns merged grammar + empty state', async () => {
      const b = await operator.brief();

      // Types from grammar (via typeDefinitions)
      expect(Object.keys(b.types).length).toBeGreaterThanOrEqual(7);
      expect(b.types['source']).toBeDefined();
      expect(b.types['function']).toBeDefined();
      expect(b.types['sink']).toBeDefined();
      expect(b.types['store']).toBeDefined();
      expect(b.types['fan']).toBeDefined();
      expect(b.types['gate']).toBeDefined();
      expect(b.types['join']).toBeDefined();

      // Contracts
      expect(b.contracts['error-signal']).toBeDefined();

      // Behaviors
      expect(Object.keys(b.behaviors).length).toBeGreaterThanOrEqual(4);
      expect(b.behaviors['map']).toBeDefined();
      expect(b.behaviors['call']).toBeDefined();

      // Empty state (no pieces loaded yet)
      expect(b.pieces).toEqual([]);
      expect(b.stores).toEqual({});
    });

    it('includes live state after adding pieces', async () => {
      await operator.addPiece({ id: 'brief-src', type: 'source', does: 'Test source' });

      const b = await operator.brief();
      expect(b.pieces.length).toBeGreaterThanOrEqual(1);
      expect(b.pieces.some(p => p.id === 'brief-src')).toBe(true);
    });
  });

  // ── readState() ───────────────────────────────────────────

  describe('readState()', () => {
    it('returns pieces, dataStores, eventLog', async () => {
      const state = await operator.readState();

      expect(Array.isArray(state.pieces)).toBe(true);
      expect(typeof state.dataStores).toBe('object');
      expect(Array.isArray(state.eventLog)).toBe(true);
    });
  });

  // ── readGraph() ───────────────────────────────────────────

  describe('readGraph()', () => {
    it('returns a YAML string with pieces', async () => {
      const yaml = await operator.readGraph();

      expect(typeof yaml).toBe('string');
      expect(yaml).toContain('brief-src');
    });
  });

  // ── addPiece() ────────────────────────────────────────────

  describe('addPiece()', () => {
    it('adds a piece and returns EditResult', async () => {
      const result = await operator.addPiece({
        id: 'my-func',
        type: 'function',
        does: 'My function',
        handler: 'my-handler',
      });

      expect(result.applied).toBe(true);
      expect(result.changes.added).toContain('my-func');
      expect(result.errors).toHaveLength(0);
      expect(result.state.storesPreserved).toBe(true);
    });

    it('preserves properties', async () => {
      const result = await operator.addPiece({
        id: 'func-props',
        type: 'function',
        does: 'Function with properties',
        input: 'search-query',
        output: 'search-results',
      });

      expect(result.applied).toBe(true);
    });

    it('adds piece with behavior containing fields', async () => {
      const result = await operator.addPiece({
        id: 'route-test',
        type: 'function',
        does: 'Test route',
        input: 'test-in',
        output: 'test-out',
        behavior: { type: 'route', fields: { field: 'status', branches: { ok: 'success', _: 'fail' } } },
      });
      expect(result.applied).toBe(true);
    });

    it('adds piece with behavior type only (no fields) without crashing', async () => {
      const result = await operator.addPiece({
        id: 'map-test',
        type: 'function',
        does: 'Test map',
        behavior: { type: 'map' },
      });
      expect(result.applied).toBe(true);
    });
  });

  // ── addWire() ─────────────────────────────────────────────

  describe('addWire()', () => {
    it('adds a wire and returns EditResult', async () => {
      const result = await operator.addWire({
        from: 'brief-src',
        to: 'my-func',
        carries: 'data',
      });

      expect(result.applied).toBe(true);
      expect(result.changes.added.length).toBeGreaterThan(0);
      expect(result.errors).toHaveLength(0);
    });

    it('adds error wire', async () => {
      const result = await operator.addWire({
        from: 'my-func',
        to: 'func-props',
        carries: 'error-signal',
        error: true,
      });

      expect(result.applied).toBe(true);
    });

    it('adds conditional wire', async () => {
      await operator.addPiece({ id: 'my-gate', type: 'gate', does: 'Gate' });
      await operator.addWire({ from: 'func-props', to: 'my-gate', carries: 'data' });
      await operator.addPiece({ id: 'on-yes', type: 'function', does: 'Yes branch' });
      await operator.addPiece({ id: 'on-no', type: 'function', does: 'No branch' });

      const yes = await operator.addWire({
        from: 'my-gate',
        to: 'on-yes',
        carries: 'data',
        condition: 'yes',
      });
      expect(yes.applied).toBe(true);

      const no = await operator.addWire({
        from: 'my-gate',
        to: 'on-no',
        carries: 'data',
        condition: 'no',
      });
      expect(no.applied).toBe(true);
    });
  });

  // ── Duplicate piece → error ───────────────────────────────

  describe('addPiece() with duplicate id', () => {
    it('returns errors and applied:false for duplicate id', async () => {
      const result = await operator.addPiece({
        id: 'my-func',  // already added above
        type: 'function',
        does: 'Duplicate',
      });

      expect(result.applied).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    });
  });

  // ── Wire to nonexistent node → error ──────────────────────

  describe('addWire() with missing node', () => {
    it('returns errors for nonexistent source', async () => {
      const result = await operator.addWire({
        from: 'nonexistent',
        to: 'my-func',
        carries: 'data',
      });

      expect(result.applied).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    });
  });

  // ── test() ────────────────────────────────────────────────

  describe('test()', () => {
    it('tests a piece in isolation and returns structured result', async () => {
      const result = await operator.test('brief-src', { text: 'hello' });

      expect(result.pieceId).toBe('brief-src');
      expect(result.output).toBeDefined();
      expect(Array.isArray(result.targets)).toBe(true);
      expect(result.duration).toBeGreaterThanOrEqual(0);
    });
  });

  // ── execute() ─────────────────────────────────────────────

  describe('execute()', () => {
    it('executes a flow and returns events', async () => {
      await operator.addPiece({ id: 'my-sink', type: 'sink', does: 'Output sink' });
      await operator.addWire({ from: 'my-func', to: 'my-sink', carries: 'data' });

      const result = await operator.execute('brief-src', { text: 'hello' });

      expect(typeof result.success).toBe('boolean');
      expect(Array.isArray(result.events)).toBe(true);
      expect(typeof result.duration).toBe('number');
    });
  });

  // ── trace() ───────────────────────────────────────────────

  describe('trace()', () => {
    it('traces from a piece and returns nodes + edges', async () => {
      const result = await operator.trace('brief-src');

      expect(result.pieceId).toBe('brief-src');
      expect(Array.isArray(result.nodes)).toBe(true);
      expect(Array.isArray(result.edges)).toBe(true);
      expect(result.nodes.length).toBeGreaterThan(0);
      expect(result.error).toBeUndefined();
    });

    it('returns error for non-existent piece', async () => {
      const result = await operator.trace('nonexistent-piece');

      expect(result.pieceId).toBe('nonexistent-piece');
      expect(result.nodes).toEqual([]);
      expect(result.edges).toEqual([]);
      expect(result.error).toContain('Piece not found');
    });
  });

  // ── edit() batch ──────────────────────────────────────────

  describe('edit() batch', () => {
    it('adds multiple pieces and wires in one call', async () => {
      const result = await operator.edit({
        addPieces: [
          { id: 'batch-a', type: 'source', does: 'Batch source A' },
          { id: 'batch-b', type: 'function', does: 'Batch function B' },
        ],
        addWires: [
          { from: 'batch-a', to: 'batch-b', carries: 'data' },
        ],
      });

      expect(result.applied).toBe(true);
      expect(result.changes.added.length).toBeGreaterThanOrEqual(3);
    });

    it('removes pieces', async () => {
      await operator.addPiece({ id: 'to-remove', type: 'function', does: 'Temporary' });

      const result = await operator.edit({
        removePieces: ['to-remove'],
      });

      expect(result.applied).toBe(true);
      expect(result.changes.removed).toContain('to-remove');
    });
  });

  // ── removePiece() ─────────────────────────────────────────

  describe('removePiece()', () => {
    it('removes an isolated piece by id', async () => {
      await operator.addPiece({ id: 'temp-piece', type: 'function', does: 'Temp' });
      const result = await operator.removePiece('temp-piece');

      expect(result.applied).toBe(true);
      expect(result.changes.removed).toContain('temp-piece');
    });
  });

  // ── removeWire() ──────────────────────────────────────────

  describe('removeWire()', () => {
    it('removes a wire by looking up the real edge ID', async () => {
      await operator.addPiece({ id: 'rw-from', type: 'source', does: 'Wire from' });
      await operator.addPiece({ id: 'rw-to', type: 'function', does: 'Wire to' });
      const wireResult = await operator.addWire({ from: 'rw-from', to: 'rw-to', carries: 'data' });
      expect(wireResult.applied).toBe(true);

      // Verify wire exists via trace
      const before = await operator.trace('rw-from');
      const matchingEdges = before.edges.filter(e => e.from === 'rw-from' && e.to === 'rw-to');
      expect(matchingEdges.length).toBeGreaterThanOrEqual(1);

      const result = await operator.removeWire('rw-from', 'rw-to');
      expect(result.applied).toBe(true);
      expect(result.changes.removed.length).toBeGreaterThanOrEqual(1);

      // Verify wire is gone via trace
      const after = await operator.trace('rw-from');
      const remaining = after.edges.filter(e => e.from === 'rw-from' && e.to === 'rw-to');
      expect(remaining).toHaveLength(0);
    });

    it('returns error when wire does not exist', async () => {
      const result = await operator.removeWire('nonexistent', 'also-nonexistent');
      expect(result.applied).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.errors[0].message).toContain('No wire found');
    });

    it('can add, remove, and re-add a wire', async () => {
      await operator.addPiece({ id: 'rw-cycle-src', type: 'source', does: 'Cycle source' });
      await operator.addPiece({ id: 'rw-cycle-fn', type: 'function', does: 'Cycle function' });

      // Add wire
      const add1 = await operator.addWire({ from: 'rw-cycle-src', to: 'rw-cycle-fn', carries: 'data' });
      expect(add1.applied).toBe(true);

      // Remove it
      const remove = await operator.removeWire('rw-cycle-src', 'rw-cycle-fn');
      expect(remove.applied).toBe(true);

      // Add it again
      const add2 = await operator.addWire({ from: 'rw-cycle-src', to: 'rw-cycle-fn', carries: 'data' });
      expect(add2.applied).toBe(true);

      // Verify flow still works via trace
      const trace = await operator.trace('rw-cycle-src');
      const edges = trace.edges.filter(e => e.from === 'rw-cycle-src' && e.to === 'rw-cycle-fn');
      expect(edges).toHaveLength(1);
    });
  });

  // ── Batch removeWires via edit() ─────────────────────────

  describe('edit() batch with removeWires', () => {
    it('resolves edge IDs and removes multiple wires in one batch', async () => {
      await operator.addPiece({ id: 'batch-rm-a', type: 'source', does: 'Batch remove A' });
      await operator.addPiece({ id: 'batch-rm-b', type: 'function', does: 'Batch remove B' });
      await operator.addPiece({ id: 'batch-rm-c', type: 'sink', does: 'Batch remove C' });
      const w1 = await operator.addWire({ from: 'batch-rm-a', to: 'batch-rm-b', carries: 'data' });
      const w2 = await operator.addWire({ from: 'batch-rm-b', to: 'batch-rm-c', carries: 'data' });
      expect(w1.applied).toBe(true);
      expect(w2.applied).toBe(true);

      // Remove both wires in one batch
      const result = await operator.edit({
        removeWires: [
          { from: 'batch-rm-a', to: 'batch-rm-b' },
          { from: 'batch-rm-b', to: 'batch-rm-c' },
        ],
      });
      expect(result.applied).toBe(true);
      expect(result.changes.removed.length).toBeGreaterThanOrEqual(2);

      // Verify both wires are gone
      const traceA = await operator.trace('batch-rm-a');
      expect(traceA.edges.filter(e => e.from === 'batch-rm-a').length).toBe(0);
      const traceB = await operator.trace('batch-rm-b');
      expect(traceB.edges.filter(e => e.from === 'batch-rm-b').length).toBe(0);
    });
  });

  // ── removePiece with connected wires ─────────────────────

  describe('removePiece() cascades to connected wires', () => {
    it('engine requires removing wires before removing connected piece', async () => {
      await operator.addPiece({ id: 'rm-cascade-src', type: 'source', does: 'Cascade source' });
      await operator.addPiece({ id: 'rm-cascade-fn', type: 'function', does: 'Cascade function' });
      const wire = await operator.addWire({ from: 'rm-cascade-src', to: 'rm-cascade-fn', carries: 'data' });
      expect(wire.applied).toBe(true);

      // Engine rejects removal when connected wires exist
      const directRemove = await operator.removePiece('rm-cascade-fn');
      expect(directRemove.applied).toBe(false);
      expect(directRemove.errors.length).toBeGreaterThan(0);

      // Remove wire first, then piece works
      const wireRemove = await operator.removeWire('rm-cascade-src', 'rm-cascade-fn');
      expect(wireRemove.applied).toBe(true);

      const pieceRemove = await operator.removePiece('rm-cascade-fn');
      expect(pieceRemove.applied).toBe(true);

      // Wire should be gone from the source's outgoing
      const trace = await operator.trace('rm-cascade-src');
      expect(trace.edges.filter(e => e.from === 'rm-cascade-src').length).toBe(0);
    });
  });

  // ── readEventLog() / clearEventLog() ──────────────────────

  describe('event log', () => {
    it('reads event log after execution', async () => {
      await operator.execute('brief-src', { text: 'event-log-test' });

      const log = await operator.readEventLog();
      expect(Array.isArray(log)).toBe(true);
    });

    it('clears event log', async () => {
      await operator.clearEventLog();
      const log = await operator.readEventLog();
      expect(log).toHaveLength(0);
    });
  });

  // ── check() ───────────────────────────────────────────────

  describe('check()', () => {
    it('validates a valid blueprint YAML', async () => {
      const yaml = `
pieces:
  - id: check-source
    type: source
    does: Check source
flows: []
effects: []
`;
      const result = await operator.check(yaml);
      expect(result.success).toBe(true);
      expect(result.nodeCount).toBeGreaterThanOrEqual(1);
    });

    it('reports errors for empty blueprint', async () => {
      const yaml = `
pieces: []
flows: []
effects: []
`;
      const result = await operator.check(yaml);
      // Empty blueprint is valid but has 0 nodes
      expect(result.success).toBe(true);
      expect(result.nodeCount).toBe(0);
    });
  });

  // ── Error handling ────────────────────────────────────────

  describe('error handling', () => {
    it('handles server errors gracefully', async () => {
      // Execute on nonexistent node — should return error result, not throw
      const result = await operator.execute('nonexistent-node', {});
      // The server returns 500 with error message, operator wraps it
      expect(result).toBeDefined();
    });
  });

  // ── Write behavior warning ─────────────────────────────────

  describe('write behavior duplication warning', () => {
    it('warns when adding wire from write-behavior function to its target store', async () => {
      // Add a function with write behavior targeting warn-target-store
      await operator.addPiece({
        id: 'warn-writer',
        type: 'function',
        does: 'Write errors',
        behavior: { type: 'write', fields: { store: 'warn-target-store', intent: 'append' } },
      });
      await operator.addPiece({ id: 'warn-target-store', type: 'store', does: 'Target' });

      // Add a wire from warn-writer to warn-target-store — should warn
      const result = await operator.addWire({
        from: 'warn-writer',
        to: 'warn-target-store',
        carries: 'data',
      });

      expect(result.applied).toBe(true);  // Not blocked — just warned
      expect(result.warnings.length).toBe(1);
      expect(result.warnings[0].message).toContain('write behavior');
      expect(result.warnings[0].message).toContain('duplicate');
    });

    it('does NOT warn when wire goes to a different store', async () => {
      await operator.addPiece({
        id: 'warn-writer-2',
        type: 'function',
        does: 'Write elsewhere',
        behavior: { type: 'write', fields: { store: 'warn-other-store', intent: 'append' } },
      });
      await operator.addPiece({ id: 'warn-different-store', type: 'store', does: 'Different' });

      const result = await operator.addWire({
        from: 'warn-writer-2',
        to: 'warn-different-store',
        carries: 'data',
      });

      expect(result.applied).toBe(true);
      expect(result.warnings.length).toBe(0);
    });
  });

  // ── Trace includes incoming edges ───────────────────────────

  describe('trace includes incoming edges', () => {
    it('shows both incoming and outgoing edges for a middle piece', async () => {
      await operator.addPiece({ id: 'trace-src', type: 'source', does: 'T source' });
      await operator.addPiece({ id: 'trace-mid', type: 'function', does: 'T middle' });
      await operator.addPiece({ id: 'trace-sink', type: 'sink', does: 'T sink' });
      await operator.addWire({ from: 'trace-src', to: 'trace-mid', carries: 'data' });
      await operator.addWire({ from: 'trace-mid', to: 'trace-sink', carries: 'data' });

      const result = await operator.trace('trace-mid');

      // Should show incoming edge from trace-src
      const incoming = result.edges.filter(e => e.to === 'trace-mid');
      expect(incoming.length).toBe(1);
      expect(incoming[0].from).toBe('trace-src');

      // Should show outgoing edge to trace-sink
      const outgoing = result.edges.filter(e => e.from === 'trace-mid');
      expect(outgoing.length).toBe(1);
      expect(outgoing[0].to).toBe('trace-sink');

      // Should include all three nodes
      const nodeIds = result.nodes.map(n => n.id);
      expect(nodeIds).toContain('trace-src');
      expect(nodeIds).toContain('trace-mid');
      expect(nodeIds).toContain('trace-sink');
    });
  });
});
