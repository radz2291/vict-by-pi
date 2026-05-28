// ============================================================
// PLAYBOOK LOADER TEST — Unit tests for loadPlaybooks()
// ============================================================

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { loadPlaybooks } from '../src/playbook-loader.js';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

const TEST_DIR = join(import.meta.dirname, '__playbook_loader_test__');

beforeAll(() => {
  mkdirSync(TEST_DIR, { recursive: true });
  mkdirSync(join(TEST_DIR, 'playbooks'), { recursive: true });
});

afterAll(() => {
  rmSync(TEST_DIR, { recursive: true, force: true });
});

describe('Playbook loader', () => {
  it('loads playbooks from a YAML file', () => {
    writeFileSync(join(TEST_DIR, 'playbooks', 'test.yaml'), `
- name: test-pattern
  tags: [source, function]
  when: "When testing"
  reasoning: "Because tests"
  graph:
    pieces:
      - id: \${entry}
        type: source
        does: "Test entry"
    wires:
      - from: \${entry}
        to: \${output}
  choices:
    - "\${entry}: what triggers?"
  variants: []
`);

    const store = loadPlaybooks([TEST_DIR]);

    expect(store.names()).toEqual(['test-pattern']);

    const catalog = store.catalog();
    expect(catalog).toHaveLength(1);
    expect(catalog[0].name).toBe('test-pattern');
    expect(catalog[0].tags).toEqual(['source', 'function']);
    expect(catalog[0].when).toBe('When testing');
  });

  it('returns null for non-existent playbook', () => {
    writeFileSync(join(TEST_DIR, 'playbooks', 'test.yaml'), `
- name: only-this
  tags: []
  when: "Only this"
  reasoning: "Reason"
  graph:
    pieces: []
    wires: []
  choices: []
  variants: []
`);

    const store = loadPlaybooks([TEST_DIR]);
    expect(store.get('nonexistent')).toBeNull();
  });

  it('loads multiple patterns from one file', () => {
    writeFileSync(join(TEST_DIR, 'playbooks', 'multi.yaml'), `
- name: pattern-a
  tags: [a]
  when: "When A"
  reasoning: "Reason A"
  graph:
    pieces: []
    wires: []
  choices: []
  variants: []

- name: pattern-b
  tags: [b]
  when: "When B"
  reasoning: "Reason B"
  graph:
    pieces: []
    wires: []
  choices: []
  variants: []
`);

    const store = loadPlaybooks([TEST_DIR]);

    expect(store.names()).toContain('pattern-a');
    expect(store.names()).toContain('pattern-b');
  });

  it('loads from multiple YAML files in same directory', () => {
    writeFileSync(join(TEST_DIR, 'playbooks', 'file1.yaml'), `
- name: from-file-1
  tags: []
  when: "File 1"
  reasoning: "R1"
  graph:
    pieces: []
    wires: []
  choices: []
  variants: []
`);

    writeFileSync(join(TEST_DIR, 'playbooks', 'file2.yaml'), `
- name: from-file-2
  tags: []
  when: "File 2"
  reasoning: "R2"
  graph:
    pieces: []
    wires: []
  choices: []
  variants: []
`);

    const store = loadPlaybooks([TEST_DIR]);

    expect(store.names()).toContain('from-file-1');
    expect(store.names()).toContain('from-file-2');
  });

  it('skips entries without name', () => {
    writeFileSync(join(TEST_DIR, 'playbooks', 'bad.yaml'), `
- tags: []
  when: "No name"
  reasoning: "No name"
  graph:
    pieces: []
    wires: []
  choices: []
  variants: []
`);

    const store = loadPlaybooks([TEST_DIR]);
    // Should not crash, just skip the bad entry
    expect(store.get('undefined')).toBeNull();
  });

  it('handles missing playbooks/ directory', () => {
    const store = loadPlaybooks(['/tmp/no-such-dir']);
    expect(store.names()).toEqual([]);
    expect(store.catalog()).toEqual([]);
  });

  it('handles multiple input directories', () => {
    const dir2 = join(TEST_DIR, 'other');
    mkdirSync(join(dir2, 'playbooks'), { recursive: true });
    writeFileSync(join(dir2, 'playbooks', 'other.yaml'), `
- name: from-other-dir
  tags: []
  when: "Other dir"
  reasoning: "R"
  graph:
    pieces: []
    wires: []
  choices: []
  variants: []
`);

    const store = loadPlaybooks([TEST_DIR, dir2]);
    expect(store.names()).toContain('from-other-dir');
  });

  it('full entry has all fields', () => {
    writeFileSync(join(TEST_DIR, 'playbooks', 'full.yaml'), `
- name: full-entry
  tags: [a, b, c]
  when: "Full test"
  reasoning: "Detailed reasoning"
  graph:
    pieces:
      - id: \${src}
        type: source
        does: "Entry point"
      - id: \${fn}
        type: function
        does: "Do work"
    wires:
      - from: \${src}
        to: \${fn}
  choices:
    - "Choice 1"
    - "Choice 2"
  variants:
    - name: variant-a
      when: "When variant A"
      changes:
        - remove:
            piece: \${fn}
        - add:
            pieces:
              - id: \${alt}
                type: sink
                does: "Alternative"
            wires:
              - from: \${src}
                to: \${alt}
`);

    const store = loadPlaybooks([TEST_DIR]);
    const entry = store.get('full-entry')!;

    expect(entry).not.toBeNull();
    expect(entry.name).toBe('full-entry');
    expect(entry.tags).toEqual(['a', 'b', 'c']);
    expect(entry.when).toBe('Full test');
    expect(entry.reasoning).toBe('Detailed reasoning');
    expect(entry.graph.pieces).toHaveLength(2);
    expect(entry.graph.wires).toHaveLength(1);
    expect(entry.choices).toEqual(['Choice 1', 'Choice 2']);
    expect(entry.variants).toHaveLength(1);
    expect(entry.variants[0].name).toBe('variant-a');
    expect(entry.variants[0].changes).toHaveLength(2);
  });

  it('playbook tags enable cross-language discovery', () => {
    // Tags are the discovery mechanism — agents search by tag to find relevant patterns.
    // No hardcoded composition hints needed; playbooks are self-describing.
    writeFileSync(join(TEST_DIR, 'playbooks', 'tags-test.yaml'), `
- name: test-pattern-a
  tags: [source, function, query]
  when: "When testing A"
  reasoning: "Because A"
  graph:
    pieces:
      - id: \${entry}
        type: source
        does: "Entry"
    wires: []
  choices: []
  variants: []
- name: test-pattern-b
  tags: [mutation, storage, cross-language]
  when: "When testing B"
  reasoning: "Because B"
  graph:
    pieces:
      - id: \${writer}
        type: function
        does: "Write"
    wires: []
  choices: []
  variants: []
`);
    const store = loadPlaybooks([TEST_DIR]);
    const catalog = store.catalog();
    const allTags = new Set(catalog.flatMap((e: any) => e.tags));
    expect(allTags.size).toBeGreaterThan(0);
    expect(allTags.has('query')).toBe(true);
    expect(allTags.has('cross-language')).toBe(true);
    // The two new entries must have tags
    const entryA = catalog.find((e: any) => e.name === 'test-pattern-a');
    const entryB = catalog.find((e: any) => e.name === 'test-pattern-b');
    expect(entryA).toBeDefined();
    expect(entryA.tags).toContain('query');
    expect(entryB).toBeDefined();
    expect(entryB.tags).toContain('cross-language');
  });
});
