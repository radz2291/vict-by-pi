// ============================================================
// MODULE PARSER TEST — parseModule + mergeModules
// ============================================================

import { describe, it, expect } from 'vitest';
import { parseModule, mergeModules, parseBlueprint } from '../src/parser.js';

// ── parseModule ─────────────────────────────────────────────

describe('parseModule', () => {
  it('parses a module with pieces and flows', () => {
    const yaml = `
fusion:
  pool:
    - id: auth-tap
      type: source
      does: Auth button
      kind: tap
    - id: auth-process
      type: function
      does: Process auth
      handler: do-auth
  flows:
    - name: Auth Flow
      does: Authenticate user
      connections:
        - from: auth-tap
          to: auth-process
          carries: credentials
`;
    const result = parseModule(yaml);

    expect(result.pieces).toHaveLength(2);
    expect(result.flows).toHaveLength(1);
    expect(result.engine.nodes).toHaveLength(2);
    expect(result.engine.edges).toHaveLength(1);
  });

  it('parses empty module', () => {
    const yaml = `
fusion:
  pool: []
  flows: []
`;
    const result = parseModule(yaml);

    expect(result.pieces).toHaveLength(0);
    expect(result.flows).toHaveLength(0);
    expect(result.engine.nodes).toHaveLength(0);
  });

  it('handles bin-grouped pool in module', () => {
    const yaml = `
fusion:
  pool:
    Auth:
      - id: email
        type: source
        does: Email
        kind: text
`;
    const result = parseModule(yaml);

    expect(result.pieces).toHaveLength(1);
    expect(result.pieces[0].bin).toBe('Auth');
  });
});

// ── mergeModules ────────────────────────────────────────────

describe('mergeModules', () => {
  const ROOT_YAML = `
app:
  name: Root App
  description: The main app
grammar: ara-app
fusion:
  pool:
    - id: main-tap
      type: source
      does: Main tap
      kind: tap
    - id: main-process
      type: function
      does: Main process
      handler: main-handler
  flows:
    - name: Main Flow
      does: Main flow
      connections:
        - from: main-tap
          to: main-process
          carries: data
`;

  it('merges one module into root', () => {
    const root = parseBlueprint(ROOT_YAML);
    const mod = parseModule(`
fusion:
  pool:
    - id: chat-tap
      type: source
      does: Chat tap
      kind: tap
    - id: chat-process
      type: function
      does: Chat process
      handler: chat-handler
  flows:
    - name: Chat Flow
      does: Chat flow
      connections:
        - from: chat-tap
          to: chat-process
          carries: msg
`);
    const merged = mergeModules(root, [mod]);

    expect(merged.pieces).toHaveLength(4);
    expect(merged.flows).toHaveLength(2);
    expect(merged.engine.nodes).toHaveLength(4);
    expect(merged.engine.edges).toHaveLength(2);
  });

  it('merges multiple modules', () => {
    const root = parseBlueprint(ROOT_YAML);
    const mod1 = parseModule(`
fusion:
  pool:
    - id: mod1-tap
      type: source
      does: M1
      kind: tap
    - id: mod1-fn
      type: function
      does: M1F
      handler: m1
  flows:
    - name: M1 Flow
      does: M1F
      connections:
        - from: mod1-tap
          to: mod1-fn
          carries: x
`);
    const mod2 = parseModule(`
fusion:
  pool:
    - id: mod2-tap
      type: source
      does: M2
      kind: tap
    - id: mod2-fn
      type: function
      does: M2F
      handler: m2
  flows:
    - name: M2 Flow
      does: M2F
      connections:
        - from: mod2-tap
          to: mod2-fn
          carries: y
`);
    const merged = mergeModules(root, [mod1, mod2]);

    expect(merged.pieces).toHaveLength(6);
    expect(merged.flows).toHaveLength(3);
  });

  it('rejects duplicate IDs across modules', () => {
    const root = parseBlueprint(ROOT_YAML);
    const mod = parseModule(`
fusion:
  pool:
    - id: main-tap
      type: source
      does: Duplicate
      kind: tap
    - id: some-fn
      type: function
      does: Something
      handler: x
  flows:
    - name: f
      does: f
      connections:
        - from: main-tap
          to: some-fn
          carries: x
`);
    expect(() => mergeModules(root, [mod])).toThrow('Duplicate piece ID "main-tap"');
  });

  it('preserves root app metadata and effects', () => {
    const root = parseBlueprint(`
app:
  name: Test App
  description: Test
grammar: ara-app
fusion:
  pool:
    - id: tap
      type: source
      does: Tap
    - id: fn
      type: function
      does: Fn
      handler: x
  flows:
    - name: f
      does: f
      connections:
        - from: tap
          to: fn
          carries: x
effects:
  - on: fn
    type: validation
    handler: check
    rule: not empty
`);
    const mod = parseModule(`
fusion:
  pool:
    - id: extra
      type: sink
      does: Extra
  flows: []
`);
    const merged = mergeModules(root, [mod]);

    expect(merged.app.name).toBe('Test App');
    expect(merged.grammarId).toBe('ara-app');
    expect(merged.effects).toHaveLength(1);
  });
});
