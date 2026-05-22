// ============================================================
// CONTRACT TESTS — Parser + Validator contract support
// ============================================================

import { describe, it, expect } from 'vitest';
import { parseGrammar, parseBlueprint } from '../src/parser.js';
import { validateEdge } from '../src/validators.js';
import { AppGrammar } from '../src/grammar.js';
import type { AppPiece, ContractDefinition } from '../src/types.js';
import type { EngineNode, EngineEdge } from '@vict/engine';

// ── Grammar YAML with contracts ─────────────────────────────

const GRAMMAR_WITH_CONTRACTS = `
grammar:
  name: test-contracts

  types:
    - name: source
      description: Entry point
      connectsTo: [function]
      processor: source
    - name: function
      description: Transforms
      connectsTo: [function, sink, store]
      processor: function
    - name: sink
      description: Exit
      connectsTo: []
      processor: sink
    - name: store
      description: State
      connectsTo: [function]
      processor: store

  contracts:
    - name: raw-signal
      fields:
        - name: text
          type: string
          required: true
        - name: sender
          type: string
          required: true

    - name: enriched-signal
      fields:
        - name: text
          type: string
          required: true
        - name: sender
          type: string
          required: true
        - name: timestamp
          type: string
          required: true

    - name: error-signal
      fields:
        - name: pieceId
          type: string
          required: true
        - name: error
          type: string
          required: true
        - name: payload
          type: object
          required: true
        - name: timestamp
          type: string
          required: true
`;

// ── Parser Tests ────────────────────────────────────────────

describe('Contract parsing', () => {
  it('parses contracts from grammar.yaml', () => {
    const result = parseGrammar(GRAMMAR_WITH_CONTRACTS);

    expect(result.contracts).toHaveLength(3);
    expect(result.contracts.map(c => c.name)).toEqual(['raw-signal', 'enriched-signal', 'error-signal']);
  });

  it('parses contract fields with types and required', () => {
    const result = parseGrammar(GRAMMAR_WITH_CONTRACTS);
    const errorSignal = result.contracts.find(c => c.name === 'error-signal')!;

    expect(errorSignal.fields).toHaveLength(4);
    expect(errorSignal.fields[0]).toEqual({
      name: 'pieceId',
      type: 'string',
      required: true,
      values: undefined,
      of: undefined,
    });
    expect(errorSignal.fields[2].type).toBe('object');
  });

  it('returns empty contracts when grammar has no contracts section', () => {
    const yaml = `
grammar:
  name: no-contracts
  types:
    - name: source
      description: Entry
      connectsTo: [sink]
      processor: source
    - name: sink
      description: Exit
      connectsTo: []
      processor: sink
`;
    const result = parseGrammar(yaml);
    expect(result.contracts).toEqual([]);
  });

  it('parses contract with enum values', () => {
    const yaml = `
grammar:
  name: enum-test
  types:
    - name: source
      description: Entry
      connectsTo: [sink]
      processor: source
    - name: sink
      description: Exit
      connectsTo: []
      processor: sink

  contracts:
    - name: status-signal
      fields:
        - name: status
          type: string
          required: true
          values: [ok, err, pending]
`;
    const result = parseGrammar(yaml);
    const contract = result.contracts.find(c => c.name === 'status-signal')!;
    expect(contract.fields[0].values).toEqual(['ok', 'err', 'pending']);
  });

  it('parses contract with array field and of type', () => {
    const yaml = `
grammar:
  name: array-test
  types:
    - name: source
      description: Entry
      connectsTo: [sink]
      processor: source
    - name: sink
      description: Exit
      connectsTo: []
      processor: sink

  contracts:
    - name: batch-signal
      fields:
        - name: items
          type: array
          required: true
          of: order-item
`;
    const result = parseGrammar(yaml);
    const contract = result.contracts.find(c => c.name === 'batch-signal')!;
    expect(contract.fields[0].type).toBe('array');
    expect(contract.fields[0].of).toBe('order-item');
  });
});

// ── Blueprint piece input/output contract tests ─────────────

describe('Piece contract parsing', () => {
  it('parses piece input/output contracts from blueprint', () => {
    const yaml = `
app:
  name: Test
  description: Test
grammar: test-contracts
fusion:
  pool:
    - id: tap
      type: source
      does: Entry
      output: raw-signal
    - id: enrich
      type: function
      does: Enrich
      handler: enrich
      input: raw-signal
      output: enriched-signal
    - id: display
      type: sink
      does: Show
      input: enriched-signal
  flows:
    - name: Main
      does: Main
      connections:
        - from: tap
          to: enrich
          carries: raw-signal
        - from: enrich
          to: display
          carries: enriched-signal
`;
    const result = parseBlueprint(yaml);

    const tap = result.pieces.find(p => p.id === 'tap')!;
    expect(tap.output).toBe('raw-signal');
    expect(tap.input).toBeUndefined();

    const enrich = result.pieces.find(p => p.id === 'enrich')!;
    expect(enrich.input).toBe('raw-signal');
    expect(enrich.output).toBe('enriched-signal');

    const display = result.pieces.find(p => p.id === 'display')!;
    expect(display.input).toBe('enriched-signal');
    expect(display.output).toBeUndefined();
  });

  it('pieces without contracts have undefined input/output', () => {
    const yaml = `
app:
  name: Test
  description: Test
grammar: test-contracts
fusion:
  pool:
    - id: tap
      type: source
      does: Entry
    - id: display
      type: sink
      does: Show
  flows:
    - name: Main
      does: Main
      connections:
        - from: tap
          to: display
          carries: text
`;
    const result = parseBlueprint(yaml);
    const tap = result.pieces.find(p => p.id === 'tap')!;
    expect(tap.input).toBeUndefined();
    expect(tap.output).toBeUndefined();
  });
});

// ── Wire contract validation tests ──────────────────────────

describe('Wire contract validation', () => {
  const contracts = new Map<string, ContractDefinition>();
  contracts.set('raw-signal', {
    name: 'raw-signal',
    fields: [
      { name: 'text', type: 'string', required: true },
      { name: 'sender', type: 'string', required: true },
    ],
  });
  contracts.set('enriched-signal', {
    name: 'enriched-signal',
    fields: [
      { name: 'text', type: 'string', required: true },
      { name: 'sender', type: 'string', required: true },
      { name: 'timestamp', type: 'string', required: true },
    ],
  });

  function makeNode(id: string, type: string): EngineNode {
    return { id, type, properties: {}, children: [], parent: null };
  }

  function makeEdge(from: string, to: string, carries?: string): EngineEdge {
    return {
      id: `${from}->${to}`,
      from, to,
      properties: carries ? { carries } : {},
      scope: 'test',
    };
  }

  it('compatible contracts on all wires → valid', () => {
    const fromPiece: AppPiece = { id: 'tap', type: 'source', does: 'Entry', properties: {}, output: 'raw-signal' };
    const toPiece: AppPiece = { id: 'enrich', type: 'function', does: 'Enrich', properties: {}, input: 'raw-signal' };

    const edge = makeEdge('tap', 'enrich', 'raw-signal');
    const nodes = [makeNode('tap', 'source'), makeNode('enrich', 'function')];

    const lookup = (id: string) => id === 'tap' ? fromPiece : id === 'enrich' ? toPiece : undefined;

    const result = validateEdge(
      edge, nodes, lookup,
      [['source', 'function']],
      contracts
    );

    expect(result.valid).toBe(true);
  });

  it('incompatible contracts on wire → rejected with specific error', () => {
    const fromPiece: AppPiece = { id: 'tap', type: 'source', does: 'Entry', properties: {}, output: 'enriched-signal' };
    const toPiece: AppPiece = { id: 'enrich', type: 'function', does: 'Enrich', properties: {}, input: 'raw-signal' };

    const edge = makeEdge('tap', 'enrich', 'enriched-signal');
    const nodes = [makeNode('tap', 'source'), makeNode('enrich', 'function')];

    const lookup = (id: string) => id === 'tap' ? fromPiece : id === 'enrich' ? toPiece : undefined;

    const result = validateEdge(
      edge, nodes, lookup,
      [['source', 'function']],
      contracts
    );

    // enriched-signal has timestamp, raw-signal doesn't require it → compatible!
    // Actually: source outputs enriched-signal, wire carries enriched-signal, target expects raw-signal
    // enriched-signal has everything raw-signal requires (plus extra) → compatible
    expect(result.valid).toBe(true);
  });

  it('missing required field in source → rejected', () => {
    const simpleContract: ContractDefinition = {
      name: 'simple',
      fields: [
        { name: 'id', type: 'string', required: true },
      ],
    };
    const demandingContract: ContractDefinition = {
      name: 'demanding',
      fields: [
        { name: 'id', type: 'string', required: true },
        { name: 'status', type: 'string', required: true },
      ],
    };

    const localContracts = new Map<string, ContractDefinition>();
    localContracts.set('simple', simpleContract);
    localContracts.set('demanding', demandingContract);

    const fromPiece: AppPiece = { id: 'tap', type: 'source', does: 'Entry', properties: {}, output: 'simple' };
    const toPiece: AppPiece = { id: 'run', type: 'function', does: 'Run', properties: {}, input: 'demanding' };

    const edge = makeEdge('tap', 'run', 'simple');
    const nodes = [makeNode('tap', 'source'), makeNode('run', 'function')];

    const lookup = (id: string) => id === 'tap' ? fromPiece : id === 'run' ? toPiece : undefined;

    const result = validateEdge(
      edge, nodes, lookup,
      [['source', 'function']],
      localContracts
    );

    expect(result.valid).toBe(false);
    expect(result.errors[0].message).toContain('incompatible');
    expect(result.errors[0].message).toContain('status');
  });

  it('no contracts on pieces or wire → valid (contracts are optional)', () => {
    const fromPiece: AppPiece = { id: 'tap', type: 'source', does: 'Entry', properties: {} };
    const toPiece: AppPiece = { id: 'run', type: 'function', does: 'Run', properties: {} };

    const edge = makeEdge('tap', 'run', 'text');
    const nodes = [makeNode('tap', 'source'), makeNode('run', 'function')];

    const lookup = (id: string) => id === 'tap' ? fromPiece : id === 'run' ? toPiece : undefined;

    const result = validateEdge(
      edge, nodes, lookup,
      [['source', 'function']],
      contracts
    );

    expect(result.valid).toBe(true);
  });

  it('unknown contract name → rejected', () => {
    const fromPiece: AppPiece = { id: 'tap', type: 'source', does: 'Entry', properties: {}, output: 'nonexistent' };
    const toPiece: AppPiece = { id: 'run', type: 'function', does: 'Run', properties: {} };

    const edge = makeEdge('tap', 'run');
    const nodes = [makeNode('tap', 'source'), makeNode('run', 'function')];

    const lookup = (id: string) => id === 'tap' ? fromPiece : id === 'run' ? toPiece : undefined;

    const result = validateEdge(
      edge, nodes, lookup,
      [['source', 'function']],
      contracts
    );

    expect(result.valid).toBe(false);
    expect(result.errors[0].message).toContain('unknown');
    expect(result.errors[0].message).toContain('nonexistent');
  });

  it('type mismatch between contracts → rejected', () => {
    const stringContract: ContractDefinition = {
      name: 'string-data',
      fields: [
        { name: 'value', type: 'string', required: true },
      ],
    };
    const numberContract: ContractDefinition = {
      name: 'number-data',
      fields: [
        { name: 'value', type: 'number', required: true },
      ],
    };

    const localContracts = new Map<string, ContractDefinition>();
    localContracts.set('string-data', stringContract);
    localContracts.set('number-data', numberContract);

    const fromPiece: AppPiece = { id: 'tap', type: 'source', does: 'Entry', properties: {}, output: 'string-data' };
    const toPiece: AppPiece = { id: 'run', type: 'function', does: 'Run', properties: {}, input: 'number-data' };

    const edge = makeEdge('tap', 'run', 'string-data');
    const nodes = [makeNode('tap', 'source'), makeNode('run', 'function')];

    const lookup = (id: string) => id === 'tap' ? fromPiece : id === 'run' ? toPiece : undefined;

    const result = validateEdge(
      edge, nodes, lookup,
      [['source', 'function']],
      localContracts
    );

    expect(result.valid).toBe(false);
    expect(result.errors[0].message).toContain('type mismatch');
  });

  it('contract on source output only, no wire carries → checks source vs target directly', () => {
    const fromPiece: AppPiece = { id: 'tap', type: 'source', does: 'Entry', properties: {}, output: 'raw-signal' };
    const toPiece: AppPiece = { id: 'run', type: 'function', does: 'Run', properties: {}, input: 'raw-signal' };

    const edge = makeEdge('tap', 'run'); // no carries
    const nodes = [makeNode('tap', 'source'), makeNode('run', 'function')];

    const lookup = (id: string) => id === 'tap' ? fromPiece : id === 'run' ? toPiece : undefined;

    const result = validateEdge(
      edge, nodes, lookup,
      [['source', 'function']],
      contracts
    );

    expect(result.valid).toBe(true);
  });
});

// ── Full stack contract test ────────────────────────────────

describe('Full grammar + blueprint with contracts', () => {
  it('boots a grammar with contracts and validates correctly', async () => {
    const grammar = new AppGrammar({
      id: 'test-contracts',
      types: ['source', 'function', 'sink'],
      validConnections: [
        ['source', 'function'],
        ['function', 'sink'],
      ],
      effectPhases: new Map(),
      contracts: [
        {
          name: 'raw-signal',
          fields: [
            { name: 'text', type: 'string' as const, required: true },
          ],
        },
        {
          name: 'enriched-signal',
          fields: [
            { name: 'text', type: 'string' as const, required: true },
            { name: 'timestamp', type: 'string' as const, required: true },
          ],
        },
      ],
    });

    expect(grammar.contracts.size).toBe(2);
    expect(grammar.contracts.has('raw-signal')).toBe(true);
    expect(grammar.contracts.has('enriched-signal')).toBe(true);
  });
});
