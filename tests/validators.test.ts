import { describe, it, expect } from 'vitest';
import { isConnectionValid } from '../src/validators.js';

const VALID_CONNECTIONS: [string, string][] = [
  ['input', 'function'],
  ['function', 'function'],
  ['function', 'output'],
  ['function', 'data'],
  ['data', 'function'],
  ['function', 'external'],
  ['external', 'function'],
];

describe('Validators — Connection Rules', () => {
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
