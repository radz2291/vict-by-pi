import { describe, it, expect } from 'vitest';
import { isConnectionValid } from '../src/validators.js';

const VALID_CONNECTIONS: [string, string][] = [
  ['source', 'function'],
  ['function', 'function'],
  ['function', 'sink'],
  ['function', 'store'],
  ['store', 'function'],
  ['function', 'external'],
  ['external', 'function'],
];

describe('Validators — Connection Rules', () => {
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
