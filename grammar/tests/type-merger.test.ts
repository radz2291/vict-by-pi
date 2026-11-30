// ============================================================
// TYPE MERGER TEST — Multi-language type merging
// ============================================================

import { describe, it, expect } from 'vitest';
import { mergeTypeInventories } from '../src/boot/type-merger.js';
import type { ParsedGrammar } from '../src/types.js';

function makeGrammar(id: string, types: string[], connections: [string, string][]): ParsedGrammar {
  return {
    id,
    types: types.map(t => ({
      name: t,
      description: `${id} type ${t}`,
      connectsTo: connections.filter(([f]) => f === t).map(([, to]) => to),
      properties: [],
    })),
    effectTypes: [],
    validConnections: connections,
  };
}

describe('mergeTypeInventories', () => {
  it('merges single grammar', () => {
    const grammars = new Map<string, ParsedGrammar>([
      ['app', makeGrammar('app', ['source', 'function'], [['source', 'function']])],
    ]);

    const result = mergeTypeInventories(grammars);

    expect(result.allTypes).toEqual(['source', 'function']);
    expect(result.ownership.get('source')).toBe('app');
    expect(result.ownership.get('function')).toBe('app');
    expect(result.validConnections).toEqual([['source', 'function']]);
    expect(result.errors).toHaveLength(0);
  });

  it('merges multiple grammars without conflicts', () => {
    const grammars = new Map<string, ParsedGrammar>([
      ['app', makeGrammar('app', ['source', 'function'], [['source', 'function']])],
      ['cli', makeGrammar('cli', ['menu', 'action'], [['menu', 'action']])],
    ]);

    const result = mergeTypeInventories(grammars);

    expect(result.allTypes).toEqual(['source', 'function', 'menu', 'action']);
    expect(result.ownership.size).toBe(4);
    expect(result.validConnections).toEqual([
      ['source', 'function'],
      ['menu', 'action'],
    ]);
    expect(result.errors).toHaveLength(0);
  });

  it('detects type conflicts', () => {
    const grammars = new Map<string, ParsedGrammar>([
      ['app', makeGrammar('app', ['function'], [])],
      ['cli', makeGrammar('cli', ['function'], [])],
    ]);

    const result = mergeTypeInventories(grammars);

    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain('Type conflict');
    expect(result.errors[0]).toContain('"function"');
  });

  it('adds cross-connections', () => {
    const grammars = new Map<string, ParsedGrammar>([
      ['app', makeGrammar('app', ['source', 'function'], [['source', 'function']])],
      ['cli', makeGrammar('cli', ['action'], [])],
    ]);

    const result = mergeTypeInventories(grammars, [
      { from: 'cli.action', to: 'app.source' },
    ]);

    expect(result.validConnections).toContainEqual(['action', 'source']);
  });

  it('handles empty grammars', () => {
    const grammars = new Map<string, ParsedGrammar>();
    const result = mergeTypeInventories(grammars);

    expect(result.allTypes).toEqual([]);
    expect(result.validConnections).toEqual([]);
    expect(result.errors).toHaveLength(0);
  });
});
