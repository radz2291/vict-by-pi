// ============================================================
// VALIDATION TEST — Connection rules and edge validation
// ============================================================

import { describe, it, expect } from 'vitest';
import { isConnectionValid, validateEdge } from '../src/validation/types.js';
import type { EngineNode, EngineEdge } from '@vict/engine';
import type { Piece } from '../src/types.js';

const VALID_CONNECTIONS: [string, string][] = [
  ['source', 'function'],
  ['function', 'function'],
  ['function', 'sink'],
  ['function', 'store'],
  ['store', 'function'],
  ['function', 'external'],
  ['external', 'function'],
];

describe('isConnectionValid', () => {
  it('has exactly 7 valid connections', () => {
    expect(VALID_CONNECTIONS).toHaveLength(7);
  });

  it('validates all 7 allowed connections', () => {
    expect(isConnectionValid('source', 'function', VALID_CONNECTIONS)).toBe(true);
    expect(isConnectionValid('function', 'function', VALID_CONNECTIONS)).toBe(true);
    expect(isConnectionValid('function', 'sink', VALID_CONNECTIONS)).toBe(true);
    expect(isConnectionValid('function', 'store', VALID_CONNECTIONS)).toBe(true);
    expect(isConnectionValid('store', 'function', VALID_CONNECTIONS)).toBe(true);
    expect(isConnectionValid('function', 'external', VALID_CONNECTIONS)).toBe(true);
    expect(isConnectionValid('external', 'function', VALID_CONNECTIONS)).toBe(true);
  });

  it('rejects all invalid connections', () => {
    expect(isConnectionValid('source', 'sink', VALID_CONNECTIONS)).toBe(false);
    expect(isConnectionValid('source', 'store', VALID_CONNECTIONS)).toBe(false);
    expect(isConnectionValid('source', 'external', VALID_CONNECTIONS)).toBe(false);
    expect(isConnectionValid('store', 'sink', VALID_CONNECTIONS)).toBe(false);
    expect(isConnectionValid('store', 'store', VALID_CONNECTIONS)).toBe(false);
    expect(isConnectionValid('store', 'external', VALID_CONNECTIONS)).toBe(false);
    expect(isConnectionValid('external', 'sink', VALID_CONNECTIONS)).toBe(false);
    expect(isConnectionValid('external', 'store', VALID_CONNECTIONS)).toBe(false);
    expect(isConnectionValid('external', 'external', VALID_CONNECTIONS)).toBe(false);
    expect(isConnectionValid('sink', 'function', VALID_CONNECTIONS)).toBe(false);
    expect(isConnectionValid('sink', 'anything', VALID_CONNECTIONS)).toBe(false);
  });

  it('works with custom grammar connections', () => {
    const customConnections: [string, string][] = [
      ['source', 'filter'],
      ['filter', 'sink'],
    ];

    expect(isConnectionValid('source', 'filter', customConnections)).toBe(true);
    expect(isConnectionValid('source', 'sink', customConnections)).toBe(false);
    expect(isConnectionValid('filter', 'sink', customConnections)).toBe(true);
  });
});

describe('validateEdge', () => {
  const pieces = new Map<string, Piece>([
    ['tap', { id: 'tap', type: 'source', does: 'Tap', properties: {} }],
    ['process', { id: 'process', type: 'function', does: 'Process', properties: {} }],
    ['display', { id: 'display', type: 'sink', does: 'Display', properties: {} }],
  ]);

  const nodes: EngineNode[] = [
    { id: 'tap', type: 'source', properties: {}, children: [], parent: null },
    { id: 'process', type: 'function', properties: {}, children: [], parent: null },
    { id: 'display', type: 'sink', properties: {}, children: [], parent: null },
  ];

  it('accepts valid edge', () => {
    const edge: EngineEdge = { id: 'e1', from: 'tap', to: 'process', properties: {}, scope: null };
    const result = validateEdge(edge, nodes, (id) => pieces.get(id), VALID_CONNECTIONS);
    expect(result.valid).toBe(true);
  });

  it('rejects invalid edge', () => {
    const edge: EngineEdge = { id: 'e1', from: 'tap', to: 'display', properties: {}, scope: null };
    const result = validateEdge(edge, nodes, (id) => pieces.get(id), VALID_CONNECTIONS);
    expect(result.valid).toBe(false);
    expect(result.errors[0].message).toContain('Invalid connection');
  });

  it('passes when nodes not found (engine checks existence)', () => {
    const edge: EngineEdge = { id: 'e1', from: 'unknown', to: 'also-unknown', properties: {}, scope: null };
    const result = validateEdge(edge, nodes, (id) => pieces.get(id), VALID_CONNECTIONS);
    expect(result.valid).toBe(true);
  });
});
