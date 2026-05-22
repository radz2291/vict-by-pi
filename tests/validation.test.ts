// ============================================================
// VALIDATION TEST — Connection rules and edge validation
// ============================================================

import { describe, it, expect } from 'vitest';
import { isConnectionValid, validateEdge } from '../src/validation/types.js';
import type { EngineNode, EngineEdge } from '@vict/engine';
import type { Piece } from '../src/types.js';

const VALID_CONNECTIONS: [string, string][] = [
  ['input', 'function'],
  ['function', 'function'],
  ['function', 'output'],
  ['function', 'data'],
  ['data', 'function'],
  ['function', 'external'],
  ['external', 'function'],
];

describe('isConnectionValid', () => {
  it('has exactly 7 valid connections', () => {
    expect(VALID_CONNECTIONS).toHaveLength(7);
  });

  it('validates all 7 allowed connections', () => {
    expect(isConnectionValid('input', 'function', VALID_CONNECTIONS)).toBe(true);
    expect(isConnectionValid('function', 'function', VALID_CONNECTIONS)).toBe(true);
    expect(isConnectionValid('function', 'output', VALID_CONNECTIONS)).toBe(true);
    expect(isConnectionValid('function', 'data', VALID_CONNECTIONS)).toBe(true);
    expect(isConnectionValid('data', 'function', VALID_CONNECTIONS)).toBe(true);
    expect(isConnectionValid('function', 'external', VALID_CONNECTIONS)).toBe(true);
    expect(isConnectionValid('external', 'function', VALID_CONNECTIONS)).toBe(true);
  });

  it('rejects all invalid connections', () => {
    expect(isConnectionValid('input', 'output', VALID_CONNECTIONS)).toBe(false);
    expect(isConnectionValid('input', 'data', VALID_CONNECTIONS)).toBe(false);
    expect(isConnectionValid('input', 'external', VALID_CONNECTIONS)).toBe(false);
    expect(isConnectionValid('data', 'output', VALID_CONNECTIONS)).toBe(false);
    expect(isConnectionValid('data', 'data', VALID_CONNECTIONS)).toBe(false);
    expect(isConnectionValid('data', 'external', VALID_CONNECTIONS)).toBe(false);
    expect(isConnectionValid('external', 'output', VALID_CONNECTIONS)).toBe(false);
    expect(isConnectionValid('external', 'data', VALID_CONNECTIONS)).toBe(false);
    expect(isConnectionValid('external', 'external', VALID_CONNECTIONS)).toBe(false);
    expect(isConnectionValid('output', 'function', VALID_CONNECTIONS)).toBe(false);
    expect(isConnectionValid('output', 'anything', VALID_CONNECTIONS)).toBe(false);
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
    ['tap', { id: 'tap', type: 'input', does: 'Tap', properties: {} }],
    ['process', { id: 'process', type: 'function', does: 'Process', properties: {} }],
    ['display', { id: 'display', type: 'output', does: 'Display', properties: {} }],
  ]);

  const nodes: EngineNode[] = [
    { id: 'tap', type: 'input', properties: {}, children: [], parent: null },
    { id: 'process', type: 'function', properties: {}, children: [], parent: null },
    { id: 'display', type: 'output', properties: {}, children: [], parent: null },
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
