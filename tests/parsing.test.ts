// ============================================================
// PARSING TEST — Grammar, Blueprint, Module, App parsing
// ============================================================

import { describe, it, expect } from 'vitest';
import { parseGrammar } from '../src/parsing/grammar-parser.js';
import { parseBlueprint, parseModule, mergeModules } from '../src/parsing/blueprint-parser.js';
import { parseAppYaml } from '../src/parsing/app-parser.js';
import {
  validatePieceStructure,
  validateDuplicateIds,
  validateConnectionReferences,
  validateComposition,
  validateStructure,
} from '../src/structure/piece.js';
import type { Piece, Connection } from '../src/types.js';

// ── Grammar Parser ──────────────────────────────────────────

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
    expect(() => parseGrammar('')).toThrow();
  });

  it('throws on invalid YAML', () => {
    expect(() => parseGrammar('not: valid: yaml:')).toThrow();
  });
});

// ── Blueprint Parser ────────────────────────────────────────

const SIMPLE_BLUEPRINT_YAML = `
app:
  name: Test App
  description: A test
grammar: ara-app

fusion:
  pool:
    - id: tap
      type: source
      does: User taps
      kind: tap
    - id: process
      type: function
      does: Process data
      handler: echo
    - id: display
      type: sink
      does: Show result
      format: list

  flows:
    - name: Main Flow
      does: Test flow
      connections:
        - from: tap
          to: process
          carries: input data
        - from: process
          to: display
          carries: result
`;

describe('parseBlueprint', () => {
  it('parses a simple blueprint', () => {
    const result = parseBlueprint(SIMPLE_BLUEPRINT_YAML);

    expect(result.app.name).toBe('Test App');
    expect(result.grammarId).toBe('ara-app');
    expect(result.pieces).toHaveLength(3);
    expect(result.flows).toHaveLength(1);
  });

  it('maps pieces to engine nodes', () => {
    const result = parseBlueprint(SIMPLE_BLUEPRINT_YAML);

    expect(result.engine.nodes).toHaveLength(3);

    const tap = result.engine.nodes.find(n => n.id === 'tap');
    expect(tap?.type).toBe('source');
    expect(tap?.properties.kind).toBe('tap');

    const process = result.engine.nodes.find(n => n.id === 'process');
    expect(process?.type).toBe('function');
    expect(process?.properties.handler).toBe('echo');
  });

  it('maps flows to engine edges with scope', () => {
    const result = parseBlueprint(SIMPLE_BLUEPRINT_YAML);

    expect(result.engine.edges).toHaveLength(2);
    expect(result.engine.edges[0].from).toBe('tap');
    expect(result.engine.edges[0].to).toBe('process');
    expect(result.engine.edges[0].scope).toBe('Main Flow');
    expect(result.engine.edges[0].properties.carries).toBe('input data');
  });

  it('maps effects', () => {
    const yaml = `
app:
  name: Test
  description: Test
fusion:
  pool:
    - id: tap
      type: source
      does: Tap
    - id: process
      type: function
      does: Process
      handler: save
    - id: display
      type: sink
      does: Result
  flows:
    - name: f
      does: f
      connections:
        - from: tap
          to: process
          carries: x
        - from: process
          to: display
          carries: y
effects:
  - on: process
    type: validation
    handler: not-empty
    rule: Message must not be empty
`;
    const result = parseBlueprint(yaml);

    expect(result.effects).toHaveLength(1);
    expect(result.effects[0].on).toBe('process');
    expect(result.effects[0].type).toBe('validation');
  });

  it('handles bin-grouped pool', () => {
    const yaml = `
app:
  name: Test
  description: Test
fusion:
  pool:
    Auth:
      - id: email
        type: source
        does: Email input
        kind: text
      - id: password
        type: source
        does: Password input
        kind: text
    Chat:
      - id: send
        type: source
        does: Send
        kind: tap
      - id: process
        type: function
        does: Process
        handler: send
  flows:
    - name: f
      does: f
      connections:
        - from: send
          to: process
          carries: msg
`;
    const result = parseBlueprint(yaml);

    expect(result.pieces).toHaveLength(4);

    const email = result.pieces.find(p => p.id === 'email');
    expect(email?.bin).toBe('Auth');
    expect(email?.properties.kind).toBe('text');

    const send = result.pieces.find(p => p.id === 'send');
    expect(send?.bin).toBe('Chat');
  });

  it('maps composition (contains)', () => {
    const yaml = `
app:
  name: Test
  description: Test
fusion:
  pool:
    - id: tap
      type: source
      does: Tap
    - id: composite
      type: function
      does: Composite
      contains: [step1, step2]
    - id: step1
      type: function
      does: Step 1
      handler: s1
    - id: step2
      type: function
      does: Step 2
      handler: s2
    - id: display
      type: sink
      does: Result
  flows:
    - name: f
      does: f
      connections:
        - from: tap
          to: composite
          carries: x
        - from: composite
          to: display
          carries: y
`;
    const result = parseBlueprint(yaml);

    const composite = result.pieces.find(p => p.id === 'composite');
    expect(composite?.contains).toEqual(['step1', 'step2']);

    const node = result.engine.nodes.find(n => n.id === 'composite');
    expect(node?.children).toEqual(['step1', 'step2']);
  });

  it('extracts module paths', () => {
    const yaml = `
app:
  name: Test
  description: Test
modules:
  - auth.yaml
  - chat.yaml
fusion:
  pool:
    - id: tap
      type: source
      does: Tap
    - id: process
      type: function
      does: Process
      handler: x
  flows:
    - name: f
      does: f
      connections:
        - from: tap
          to: process
          carries: x
`;
    const result = parseBlueprint(yaml);

    expect(result.modulePaths).toEqual(['auth.yaml', 'chat.yaml']);
  });

  it('maps flow config', () => {
    const yaml = `
app:
  name: Test
  description: Test
fusion:
  pool:
    - id: tap
      type: source
      does: Tap
    - id: process
      type: function
      does: Process
      handler: x
      params:
        scope: default
  flows:
    - name: f
      does: f
      connections:
        - from: tap
          to: process
          carries: x
      config:
        process:
          scope: overridden
`;
    const result = parseBlueprint(yaml);

    expect(result.flows[0].config).toEqual({ process: { scope: 'overridden' } });
  });

  it('maps branching connections (on field)', () => {
    const yaml = `
app:
  name: Test
  description: Test
fusion:
  pool:
    - id: tap
      type: source
      does: Tap
    - id: decide
      type: function
      does: Decide
      handler: branch
    - id: path-a
      type: sink
      does: Path A
    - id: path-b
      type: sink
      does: Path B
  flows:
    - name: f
      does: f
      connections:
        - from: tap
          to: decide
          carries: x
        - from: decide
          to: path-a
          carries: y
          on: a
        - from: decide
          to: path-b
          carries: z
          on: b
`;
    const result = parseBlueprint(yaml);

    const edgeA = result.engine.edges.find(e => e.to === 'path-a');
    expect(edgeA?.properties.on).toBe('a');

    const edgeB = result.engine.edges.find(e => e.to === 'path-b');
    expect(edgeB?.properties.on).toBe('b');
  });

  it('rejects missing required fields', () => {
    const yaml = `
app:
  name: Test
  description: Test
fusion:
  pool:
    - id: tap
      type: source
  flows: []
`;
    expect(() => parseBlueprint(yaml)).toThrow('missing required field: does');
  });

  it('rejects duplicate piece IDs', () => {
    const yaml = `
app:
  name: Test
  description: Test
fusion:
  pool:
    - id: tap
      type: source
      does: A
    - id: tap
      type: function
      does: B
  flows: []
`;
    expect(() => parseBlueprint(yaml)).toThrow('Duplicate');
  });

  it('rejects invalid connection references', () => {
    const yaml = `
app:
  name: Test
  description: Test
fusion:
  pool:
    - id: tap
      type: source
      does: Tap
  flows:
    - name: f
      does: f
      connections:
        - from: tap
          to: nonexistent
          carries: x
`;
    expect(() => parseBlueprint(yaml)).toThrow('not found');
  });

  it('skips reference checks when modules present', () => {
    const yaml = `
app:
  name: Test
  description: Test
modules:
  - extra.yaml
fusion:
  pool:
    - id: tap
      type: source
      does: Tap
  flows:
    - name: f
      does: f
      connections:
        - from: tap
          to: in-module
          carries: x
`;
    const result = parseBlueprint(yaml);
    expect(result.pieces).toHaveLength(1);
  });
});

// ── Module Parser ───────────────────────────────────────────

describe('parseModule', () => {
  it('parses a module with pieces and flows', () => {
    const yaml = `
fusion:
  pool:
    - id: login
      type: source
      does: Login
      kind: tap
    - id: auth
      type: function
      does: Authenticate
      handler: do-login
  flows:
    - name: auth-flow
      does: Authentication flow
      connections:
        - from: login
          to: auth
          carries: credentials
`;

    const result = parseModule(yaml);

    expect(result.pieces).toHaveLength(2);
    expect(result.flows).toHaveLength(1);
    expect(result.engine.nodes).toHaveLength(2);
    expect(result.engine.edges).toHaveLength(1);
  });

  it('parses a module with only pieces', () => {
    const yaml = `
fusion:
  pool:
    - id: x
      type: function
      does: X
      handler: x
  flows: []
`;

    const result = parseModule(yaml);

    expect(result.pieces).toHaveLength(1);
    expect(result.flows).toHaveLength(0);
  });

  it('throws on missing pieces and fusion keys', () => {
    expect(() => parseModule('flows: []')).toThrow('missing "pieces" or "fusion" key');
  });
});

// ── Module Merge ────────────────────────────────────────────

describe('mergeModules', () => {
  it('merges root and modules', () => {
    const rootYaml = `
app:
  name: Test
  description: Test
fusion:
  pool:
    - id: tap
      type: source
      does: Tap
    - id: process
      type: function
      does: Process
      handler: x
  flows:
    - name: main
      does: Main
      connections:
        - from: tap
          to: process
          carries: x
`;

    const moduleYaml = `
fusion:
  pool:
    - id: display
      type: sink
      does: Display
  flows:
    - name: display-flow
      does: Display
      connections:
        - from: process
          to: display
          carries: result
`;

    const root = parseBlueprint(rootYaml);
    const mod = parseModule(moduleYaml);
    const merged = mergeModules(root, [mod]);

    expect(merged.pieces).toHaveLength(3);
    expect(merged.flows).toHaveLength(2);
    expect(merged.engine.nodes).toHaveLength(3);
    expect(merged.engine.edges).toHaveLength(2);
  });

  it('rejects duplicate piece IDs across modules', () => {
    const rootYaml = `
app:
  name: Test
  description: Test
fusion:
  pool:
    - id: tap
      type: source
      does: Tap
  flows: []
`;

    const moduleYaml = `
fusion:
  pool:
    - id: tap
      type: function
      does: Duplicate
      handler: x
  flows: []
`;

    const root = parseBlueprint(rootYaml);
    const mod = parseModule(moduleYaml);

    expect(() => mergeModules(root, [mod])).toThrow('Duplicate piece ID "tap"');
  });
});

// ── Structure Validation ────────────────────────────────────

describe('validatePieceStructure', () => {
  it('accepts valid piece', () => {
    const piece = { id: 'tap', type: 'source', does: 'Tap', properties: {} };
    const errors = validatePieceStructure(piece);
    expect(errors).toHaveLength(0);
  });

  it('rejects missing id', () => {
    const piece = { type: 'source', does: 'Tap', properties: {} };
    const errors = validatePieceStructure(piece);
    expect(errors).toHaveLength(1);
    expect(errors[0].message).toContain('id');
  });

  it('rejects missing type', () => {
    const piece = { id: 'tap', does: 'Tap', properties: {} };
    const errors = validatePieceStructure(piece);
    expect(errors).toHaveLength(1);
    expect(errors[0].message).toContain('type');
  });

  it('rejects missing does', () => {
    const piece = { id: 'tap', type: 'source', properties: {} };
    const errors = validatePieceStructure(piece);
    expect(errors).toHaveLength(1);
    expect(errors[0].message).toContain('does');
  });

  it('rejects all three missing', () => {
    const errors = validatePieceStructure({});
    expect(errors).toHaveLength(3);
  });
});

describe('validateDuplicateIds', () => {
  it('accepts unique IDs', () => {
    const pieces: Piece[] = [
      { id: 'a', type: 'source', does: 'A', properties: {} },
      { id: 'b', type: 'function', does: 'B', properties: {} },
    ];
    const errors = validateDuplicateIds(pieces);
    expect(errors).toHaveLength(0);
  });

  it('rejects duplicate IDs', () => {
    const pieces: Piece[] = [
      { id: 'a', type: 'source', does: 'A', properties: {} },
      { id: 'a', type: 'function', does: 'B', properties: {} },
    ];
    const errors = validateDuplicateIds(pieces);
    expect(errors).toHaveLength(1);
    expect(errors[0].message).toContain('Duplicate');
  });
});

describe('validateConnectionReferences', () => {
  it('accepts valid references', () => {
    const conns: Connection[] = [
      { from: 'a', to: 'b', carries: 'data' },
    ];
    const errors = validateConnectionReferences(conns, new Set(['a', 'b']), 'test-flow');
    expect(errors).toHaveLength(0);
  });

  it('rejects unknown from', () => {
    const conns: Connection[] = [
      { from: 'x', to: 'b', carries: 'data' },
    ];
    const errors = validateConnectionReferences(conns, new Set(['b']), 'test-flow');
    expect(errors).toHaveLength(1);
    expect(errors[0].message).toContain('From');
  });

  it('rejects unknown to', () => {
    const conns: Connection[] = [
      { from: 'a', to: 'x', carries: 'data' },
    ];
    const errors = validateConnectionReferences(conns, new Set(['a']), 'test-flow');
    expect(errors).toHaveLength(1);
    expect(errors[0].message).toContain('To');
  });

  it('rejects missing carries', () => {
    const conns: Connection[] = [
      { from: 'a', to: 'b', carries: '' },
    ];
    const errors = validateConnectionReferences(conns, new Set(['a', 'b']), 'test-flow');
    expect(errors).toHaveLength(1);
    expect(errors[0].message).toContain('carries');
  });
});

describe('validateComposition', () => {
  it('accepts composition of same type', () => {
    const pieces: Piece[] = [
      { id: 'parent', type: 'function', does: 'Parent', properties: {}, contains: ['child'] },
      { id: 'child', type: 'function', does: 'Child', properties: {} },
    ];
    const map = new Map(pieces.map(p => [p.id, p]));
    const errors = validateComposition(pieces, map);
    expect(errors).toHaveLength(0);
  });

  it('rejects composition of different type', () => {
    const pieces: Piece[] = [
      { id: 'parent', type: 'function', does: 'Parent', properties: {}, contains: ['child'] },
      { id: 'child', type: 'source', does: 'Child', properties: {} },
    ];
    const map = new Map(pieces.map(p => [p.id, p]));
    const errors = validateComposition(pieces, map);
    expect(errors).toHaveLength(1);
    expect(errors[0].message).toContain('composition requires same type');
  });
});

describe('validateStructure (full)', () => {
  it('accepts valid blueprint', () => {
    const pieces: Piece[] = [
      { id: 'tap', type: 'source', does: 'Tap', properties: {} },
      { id: 'process', type: 'function', does: 'Process', properties: {} },
    ];
    const flows = [{ name: 'test', connections: [{ from: 'tap', to: 'process', carries: 'data' }] }];
    const errors = validateStructure(pieces, flows);
    expect(errors).toHaveLength(0);
  });

  it('skips reference checks when asked', () => {
    const pieces: Piece[] = [
      { id: 'tap', type: 'source', does: 'Tap', properties: {} },
    ];
    const flows = [{ name: 'test', connections: [{ from: 'tap', to: 'process', carries: 'data' }] }];
    const errors = validateStructure(pieces, flows, true);
    expect(errors).toHaveLength(0);
  });
});

// ── App Parser ──────────────────────────────────────────────

const VALID_APP_YAML = `
app:
  name: Test App
  description: A test

grammars:
  - id: app-flow
    file: grammar.yaml
  - id: cli
    file: cli-grammar.yaml

blueprints:
  - grammar: app-flow
    file: app-flows.yaml
  - grammar: cli
    file: cli.yaml

cross-connections:
  - from: cli.action
    to: app-flow.input
`;

describe('parseAppYaml', () => {
  it('parses a valid app.yaml', () => {
    const result = parseAppYaml(VALID_APP_YAML);

    expect(result.app.name).toBe('Test App');
    expect(result.grammars).toHaveLength(2);
    expect(result.blueprints).toHaveLength(2);
    expect(result.crossConnections).toHaveLength(1);
  });

  it('parses grammar entries', () => {
    const result = parseAppYaml(VALID_APP_YAML);

    expect(result.grammars[0]).toEqual({ id: 'app-flow', file: 'grammar.yaml' });
    expect(result.grammars[1]).toEqual({ id: 'cli', file: 'cli-grammar.yaml' });
  });

  it('parses blueprint entries', () => {
    const result = parseAppYaml(VALID_APP_YAML);

    expect(result.blueprints[0]).toEqual({ grammar: 'app-flow', file: 'app-flows.yaml' });
    expect(result.blueprints[1]).toEqual({ grammar: 'cli', file: 'cli.yaml' });
  });

  it('parses cross-connections', () => {
    const result = parseAppYaml(VALID_APP_YAML);

    expect(result.crossConnections[0]).toEqual({
      from: 'cli.action',
      to: 'app-flow.input',
    });
  });

  it('handles no cross-connections', () => {
    const yaml = `
app:
  name: Single
grammars:
  - id: app-flow
    file: grammar.yaml
blueprints:
  - grammar: app-flow
    file: app-flows.yaml
`;
    const result = parseAppYaml(yaml);
    expect(result.crossConnections).toEqual([]);
  });

  it('rejects missing app key', () => {
    expect(() => parseAppYaml('grammars: []')).toThrow('missing "app" key');
  });

  it('rejects missing grammars', () => {
    const yaml = `
app:
  name: X
blueprints:
  - grammar: x
    file: x.yaml
`;
    expect(() => parseAppYaml(yaml)).toThrow('at least one grammar');
  });

  it('rejects missing blueprints', () => {
    const yaml = `
app:
  name: X
grammars:
  - id: x
    file: x.yaml
`;
    expect(() => parseAppYaml(yaml)).toThrow('at least one blueprint');
  });

  it('rejects duplicate grammar IDs', () => {
    const yaml = `
app:
  name: X
grammars:
  - id: x
    file: a.yaml
  - id: x
    file: b.yaml
blueprints:
  - grammar: x
    file: c.yaml
`;
    expect(() => parseAppYaml(yaml)).toThrow('duplicate grammar ID "x"');
  });

  it('rejects blueprint referencing unknown grammar', () => {
    const yaml = `
app:
  name: X
grammars:
  - id: a
    file: a.yaml
blueprints:
  - grammar: b
    file: b.yaml
`;
    expect(() => parseAppYaml(yaml)).toThrow('unknown grammar "b"');
  });

  it('rejects malformed cross-connection', () => {
    const yaml = `
app:
  name: X
grammars:
  - id: a
    file: a.yaml
blueprints:
  - grammar: a
    file: a.yaml
cross-connections:
  - from: badformat
    to: a.input
`;
    expect(() => parseAppYaml(yaml)).toThrow('"grammarId.type" format');
  });

  it('rejects cross-connection referencing unknown grammar', () => {
    const yaml = `
app:
  name: X
grammars:
  - id: a
    file: a.yaml
blueprints:
  - grammar: a
    file: a.yaml
cross-connections:
  - from: b.action
    to: a.input
`;
    expect(() => parseAppYaml(yaml)).toThrow('unknown grammar "b"');
  });

  it('parses cross-flows', () => {
    const yaml = `
app:
  name: X
grammars:
  - id: a
    file: a.yaml
  - id: b
    file: b.yaml
blueprints:
  - grammar: a
    file: a.yaml
  - grammar: b
    file: b.yaml
cross-connections:
  - from: a.source
    to: b.sink
cross-flows:
  - name: cross
    connections:
      - { from: my-src, to: my-sink, carries: data }
      - { from: my-sink, to: my-other, on: success }
`;
    const result = parseAppYaml(yaml);
    expect(result.crossFlows).toHaveLength(1);
    expect(result.crossFlows[0].name).toBe('cross');
    expect(result.crossFlows[0].connections).toHaveLength(2);
    expect(result.crossFlows[0].connections[0]).toEqual({
      from: 'my-src',
      to: 'my-sink',
      carries: 'data',
      on: undefined,
      error: undefined,
    });
    expect(result.crossFlows[0].connections[1]).toEqual({
      from: 'my-sink',
      to: 'my-other',
      carries: undefined,
      on: 'success',
      error: undefined,
    });
  });

  it('handles no cross-flows', () => {
    const result = parseAppYaml(VALID_APP_YAML);
    expect(result.crossFlows).toEqual([]);
  });

  it('parses package and config on grammar entries', () => {
    const yaml = `
app:
  name: X
grammars:
  - id: a
    file: a.yaml
    package: "@myorg/lang-custom"
    config:
      handlers: custom-handlers/*.ts
      effects: custom-effects/*.ts
blueprints:
  - grammar: a
    file: a.yaml
`;
    const result = parseAppYaml(yaml);
    expect(result.grammars[0].package).toBe('@myorg/lang-custom');
    expect(result.grammars[0].config).toEqual({
      handlers: 'custom-handlers/*.ts',
      effects: 'custom-effects/*.ts',
    });
  });

  it('rejects cross-flow missing name', () => {
    const yaml = `
app:
  name: X
grammars:
  - id: a
    file: a.yaml
blueprints:
  - grammar: a
    file: a.yaml
cross-flows:
  - connections:
      - { from: x, to: y }
`;
    expect(() => parseAppYaml(yaml)).toThrow('missing "name"');
  });

  it('rejects cross-flow connection missing from or to', () => {
    const yaml = `
app:
  name: X
grammars:
  - id: a
    file: a.yaml
blueprints:
  - grammar: a
    file: a.yaml
cross-flows:
  - name: test
    connections:
      - { from: x }
`;
    expect(() => parseAppYaml(yaml)).toThrow('missing "from" or "to"');
  });
});;

// ── Optional Carries ──────────────────────────────────────────

describe('Optional carries on connections', () => {
  it('generates default carries from from-to when missing', () => {
    const yaml = `
pieces:
  - id: in
    type: source
    does: Input
  - id: out
    type: sink
    does: Output
flows:
  - name: main
    does: Main flow
    connections:
      - from: in
        to: out
`;
    const result = parseBlueprint(yaml);
    expect(result.flows[0].connections[0].carries).toBe('in-out');
    expect(result.engine.edges[0].properties.carries).toBe('in-out');
  });

  it('uses explicit carries when provided', () => {
    const yaml = `
pieces:
  - id: in
    type: source
    does: Input
  - id: out
    type: sink
    does: Output
flows:
  - name: main
    does: Main flow
    connections:
      - from: in
        to: out
        carries: user-data
`;
    const result = parseBlueprint(yaml);
    expect(result.flows[0].connections[0].carries).toBe('user-data');
    expect(result.engine.edges[0].properties.carries).toBe('user-data');
  });
});

// ── mapPiece property flattening ───────────────────────────────

describe('mapPiece flattens nested properties', () => {
  it('flat properties remain flat', () => {
    const yaml = `
pieces:
  - id: fan-out
    type: fan
    does: Distribute items
    properties:
      over: items
      as: order
  - id: sink-a
    type: function
    does: Sink A

flows:
  - name: main
    does: Test
    connections:
      - from: fan-out
        to: sink-a

effects: []
`;
    const result = parseBlueprint(yaml);
    const piece = result.pieces.find(p => p.id === 'fan-out');
    expect(piece).toBeDefined();
    expect(piece!.properties.over).toBe('items');
    expect(piece!.properties.as).toBe('order');
  });

  it('nested properties are flattened (properties.properties → top level)', () => {
    // This is the regression case: YAML that nests properties under
    // a `properties` key should still produce flat access
    const yaml = `
pieces:
  - id: fan-out
    type: fan
    does: Distribute items
    properties:
      properties:
        over: items
        as: order
  - id: sink-a
    type: function
    does: Sink A

flows:
  - name: main
    does: Test
    connections:
      - from: fan-out
        to: sink-a

effects: []
`;
    const result = parseBlueprint(yaml);
    const piece = result.pieces.find(p => p.id === 'fan-out');
    expect(piece).toBeDefined();
    // The nested `properties.properties.over` must be promoted to
    // `properties.over` — NOT left as `properties.properties.over`
    expect(piece!.properties.over).toBe('items');
    expect(piece!.properties.as).toBe('order');
    // There should be NO nested `properties` key in the result
    expect(piece!.properties.properties).toBeUndefined();
  });

  it('fan type with nested properties flattens over and as', () => {
    const yaml = `
pieces:
  - id: distribute
    type: fan
    does: Fan out
    properties:
      properties:
        over: orders
        as: item
  - id: worker
    type: function
    does: Worker

flows:
  - name: main
    does: Test
    connections:
      - from: distribute
        to: worker

effects: []
`;
    const result = parseBlueprint(yaml);
    const piece = result.pieces.find(p => p.id === 'distribute');
    expect(piece!.properties.over).toBe('orders');
    expect(piece!.properties.as).toBe('item');
    expect(piece!.properties.properties).toBeUndefined();
  });

  it('gate type with nested properties containing timeout flattens correctly', () => {
    const yaml = `
pieces:
  - id: approval-gate
    type: gate
    does: Wait for approval
    properties:
      properties:
        timeout: 30
  - id: done
    type: function
    does: Done

flows:
  - name: main
    does: Test
    connections:
      - from: approval-gate
        to: done

effects: []
`;
    const result = parseBlueprint(yaml);
    const piece = result.pieces.find(p => p.id === 'approval-gate');
    expect(piece!.properties.timeout).toBe(30);
    expect(piece!.properties.properties).toBeUndefined();
  });
});
