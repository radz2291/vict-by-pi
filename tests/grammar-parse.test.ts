// ============================================================
// GRAMMAR PARSER TEST — parseGrammar
// ============================================================

import { describe, it, expect } from 'vitest';
import { parseGrammar } from '../src/parser.js';

const ARA_GRAMMAR_YAML = `
grammar:
  name: ara-app

  types:
    - name: source
      description: Entry point for user actions
      connectsTo: [function]
      properties:
        - name: kind
          values: [tap, text, toggle, submit, swipe, select]
        - name: field
        - name: goesTo
      processor: source

    - name: function
      description: Transforms payloads
      connectsTo: [function, sink, store, external]
      properties:
        - name: handler
        - name: contains
          type: composition
        - name: params
          type: map
      processor: function

    - name: sink
      description: Renders data
      connectsTo: []
      properties:
        - name: format
          values: [list, grid, single, chart, badge, notification]
        - name: component
        - name: source
        - name: display
      processor: sink

    - name: store
      description: Reactive store
      connectsTo: [function]
      properties:
        - name: structure
        - name: persist
          values: [local]
      processor: store

    - name: external
      description: Gateway to outside systems
      connectsTo: [function]
      properties:
        - name: handler
        - name: protocol
        - name: endpoint
        - name: config
          type: map
      processor: external

  effects:
    - name: auth
      phase: pre
    - name: validation
      phase: pre
    - name: loading
      phase: wrap
    - name: caching
      phase: wrap
    - name: error
      phase: post
    - name: logging
      phase: post
`;

describe('parseGrammar', () => {
  it('parses the ara-app grammar', () => {
    const result = parseGrammar(ARA_GRAMMAR_YAML);

    expect(result.id).toBe('ara-app');
    expect(result.types).toHaveLength(5);
    expect(result.effectTypes).toHaveLength(6);
  });

  it('extracts all five types', () => {
    const result = parseGrammar(ARA_GRAMMAR_YAML);
    const names = result.types.map(t => t.name);

    expect(names).toEqual(['source', 'function', 'sink', 'store', 'external']);
  });

  it('derives seven valid connections', () => {
    const result = parseGrammar(ARA_GRAMMAR_YAML);

    expect(result.validConnections).toEqual([
      ['source', 'function'],
      ['function', 'function'],
      ['function', 'sink'],
      ['function', 'store'],
      ['function', 'external'],
      ['store', 'function'],
      ['external', 'function'],
    ]);
  });

  it('extracts type properties', () => {
    const result = parseGrammar(ARA_GRAMMAR_YAML);
    const input = result.types.find(t => t.name === 'source')!;

    expect(input.description).toBe('Entry point for user actions');
    expect(input.connectsTo).toEqual(['function']);
    expect(input.processor).toBe('source');

    const kindProp = input.properties.find(p => p.name === 'kind')!;
    expect(kindProp.values).toEqual(['tap', 'text', 'toggle', 'submit', 'swipe', 'select']);
  });

  it('extracts property types', () => {
    const result = parseGrammar(ARA_GRAMMAR_YAML);
    const fn = result.types.find(t => t.name === 'function')!;

    const containsProp = fn.properties.find(p => p.name === 'contains')!;
    expect(containsProp.type).toBe('composition');

    const paramsProp = fn.properties.find(p => p.name === 'params')!;
    expect(paramsProp.type).toBe('map');
  });

  it('extracts effect types with phases', () => {
    const result = parseGrammar(ARA_GRAMMAR_YAML);

    const auth = result.effectTypes.find(e => e.name === 'auth')!;
    expect(auth.phase).toBe('pre');

    const caching = result.effectTypes.find(e => e.name === 'caching')!;
    expect(caching.phase).toBe('wrap');

    const logging = result.effectTypes.find(e => e.name === 'logging')!;
    expect(logging.phase).toBe('post');
  });

  it('handles grammar with no effects', () => {
    const yaml = `
grammar:
  name: minimal
  types:
    - name: a
      description: Type A
      connectsTo: [b]
      processor: a-proc
    - name: b
      description: Type B
      connectsTo: []
      processor: b-proc
`;
    const result = parseGrammar(yaml);

    expect(result.effectTypes).toHaveLength(0);
    expect(result.validConnections).toEqual([['a', 'b']]);
  });

  it('throws on missing grammar key', () => {
    expect(() => parseBlueprint('')).toThrow();
  });

  it('throws on invalid YAML', () => {
    expect(() => parseGrammar('not: valid: yaml:')).toThrow();
  });
});

// We need to import this for the error test
function parseBlueprint(input: string) { return parseGrammar(input); }
