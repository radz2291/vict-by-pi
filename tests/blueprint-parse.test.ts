// ============================================================
// BLUEPRINT PARSER TEST — parseBlueprint
// ============================================================

import { describe, it, expect } from 'vitest';
import { parseBlueprint } from '../src/parser.js';

// ── Minimal valid blueprint ─────────────────────────────────

const SIMPLE_YAML = `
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
    const result = parseBlueprint(SIMPLE_YAML);

    expect(result.app.name).toBe('Test App');
    expect(result.grammarId).toBe('ara-app');
    expect(result.pieces).toHaveLength(3);
    expect(result.flows).toHaveLength(1);
  });

  it('maps pieces to engine nodes', () => {
    const result = parseBlueprint(SIMPLE_YAML);

    expect(result.engine.nodes).toHaveLength(3);

    const tap = result.engine.nodes.find(n => n.id === 'tap');
    expect(tap?.type).toBe('source');
    expect(tap?.properties.kind).toBe('tap');

    const process = result.engine.nodes.find(n => n.id === 'process');
    expect(process?.type).toBe('function');
    expect(process?.properties.handler).toBe('echo');
  });

  it('maps flows to engine edges with scope', () => {
    const result = parseBlueprint(SIMPLE_YAML);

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
    // Should NOT throw — reference check skipped because modules may contain 'in-module'
    const result = parseBlueprint(yaml);
    expect(result.pieces).toHaveLength(1);
  });
});
