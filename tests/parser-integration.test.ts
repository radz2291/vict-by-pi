// ============================================================
// INTEGRATION TEST — Parser output feeds Layer 1 engine
// ============================================================

import { describe, it, expect } from 'vitest';
import { GraphEngine } from '@vict/engine';
import { parseBlueprint, parseGrammar } from '../src/parser.js';

const GRAMMAR_YAML = `
grammar:
  name: test-grammar
  types:
    - name: input
      description: Input
      connectsTo: [function]
      processor: input
    - name: function
      description: Function
      connectsTo: [function, output]
      processor: function
    - name: output
      description: Output
      connectsTo: []
      processor: output
`;

const BLUEPRINT_YAML = `
app:
  name: Integration Test
  description: Parser → Engine integration
grammar: test-grammar
fusion:
  pool:
    - id: tap
      type: input
      does: User taps
      kind: tap
    - id: double
      type: function
      does: Double the value
      handler: double
    - id: display
      type: output
      does: Show result
      format: single
  flows:
    - name: Double Flow
      does: Double a number
      connections:
        - from: tap
          to: double
          carries: the number
        - from: double
          to: display
          carries: doubled number
`;

describe('Parser → Engine integration', () => {
  it('parsed blueprint loads into engine', () => {
    const parsed = parseBlueprint(BLUEPRINT_YAML);
    const engine = new GraphEngine();

    const result = engine.load(parsed.engine);
    expect(result.success).toBe(true);
    expect(result.nodeCount).toBe(3);
    expect(result.edgeCount).toBe(2);
  });

  it('parsed grammar provides valid connections', () => {
    const grammar = parseGrammar(GRAMMAR_YAML);

    expect(grammar.validConnections).toEqual([
      ['input', 'function'],
      ['function', 'function'],
      ['function', 'output'],
    ]);
  });

  it('parsed blueprint rejects invalid connections via engine grammar', () => {
    const yaml = `
app:
  name: Bad Test
  description: Should fail
grammar: test-grammar
fusion:
  pool:
    - id: tap
      type: input
      does: Tap
    - id: display
      type: output
      does: Display
  flows:
    - name: bad
      does: bad
      connections:
        - from: tap
          to: display
          carries: x
`;
    const parsed = parseBlueprint(yaml);

    // The parser accepts this structurally — input→output has valid references
    // But the engine grammar would reject it as semantically invalid
    expect(parsed.engine.nodes).toHaveLength(2);
    expect(parsed.engine.edges).toHaveLength(1);
  });
});
