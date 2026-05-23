// ============================================================
// PLAYBOOK LOADER TEST — Unit tests for loadPlaybooks()
// ============================================================

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { loadPlaybooks, COMPOSITION_GUIDE } from '../src/playbook-loader.js';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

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

  it('COMPOSITION_GUIDE has valid entries with playbook names', () => {
    expect(COMPOSITION_GUIDE.length).toBeGreaterThan(0);
    for (const hint of COMPOSITION_GUIDE) {
      expect(Array.isArray(hint.combine)).toBe(true);
      expect(hint.combine.length).toBeGreaterThanOrEqual(2);
      expect(typeof hint.when).toBe('string');
      expect(hint.when.length).toBeGreaterThan(0);
      expect(typeof hint.hint).toBe('string');
      expect(hint.hint.length).toBeGreaterThan(0);
    }
  });
});
