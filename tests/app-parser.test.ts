import { describe, it, expect } from 'vitest';
import { parseAppYaml } from '../src/app-parser.js';

describe('parseAppYaml', () => {
  const VALID_YAML = `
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

  it('parses a valid app.yaml', () => {
    const result = parseAppYaml(VALID_YAML);

    expect(result.app.name).toBe('Test App');
    expect(result.grammars).toHaveLength(2);
    expect(result.blueprints).toHaveLength(2);
    expect(result.crossConnections).toHaveLength(1);
  });

  it('parses grammar entries', () => {
    const result = parseAppYaml(VALID_YAML);

    expect(result.grammars[0]).toEqual({ id: 'app-flow', file: 'grammar.yaml' });
    expect(result.grammars[1]).toEqual({ id: 'cli', file: 'cli-grammar.yaml' });
  });

  it('parses blueprint entries', () => {
    const result = parseAppYaml(VALID_YAML);

    expect(result.blueprints[0]).toEqual({ grammar: 'app-flow', file: 'app-flows.yaml' });
    expect(result.blueprints[1]).toEqual({ grammar: 'cli', file: 'cli.yaml' });
  });

  it('parses cross-connections', () => {
    const result = parseAppYaml(VALID_YAML);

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
});
