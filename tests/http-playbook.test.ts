// ============================================================
// HTTP PLAYBOOK TEST — Runtime HTTP endpoints for playbooks
// ============================================================

import { describe, it, expect, afterEach } from 'vitest';
import { serve } from '../src/http.js';
import { boot } from '../src/boot.js';
import { createTestEntry } from './helpers.js';
import { toServable } from '../src/app-instance.js';
import { loadPlaybooks } from '../src/playbook-loader.js';
import { resolve } from 'node:path';
import type { HttpInstance } from '../src/types.js';

const GRAMMAR_YAML = `
grammar:
  name: test-app
  types:
    - name: source
      description: Entry point
      connectsTo: [function]
      properties: []
    - name: function
      description: Transforms data
      connectsTo: [function, sink, store]
      properties: []
    - name: sink
      description: Sink
      connectsTo: []
      properties: []
    - name: store
      description: Store
      connectsTo: [function]
      properties: []
  effects: []
`;

const BLUEPRINT_YAML = `
pieces: []
flows: []
effects: []
`;

let server: HttpInstance | null = null;

afterEach(() => {
  if (server) {
    server.close();
    server = null;
  }
});

async function get(url: string): Promise<any> {
  const res = await fetch(url);
  return res.json();
}

// ── Tests ───────────────────────────────────────────────────

describe('HTTP — playbook endpoints', () => {
  it('GET /playbooks returns catalog', async () => {
    const entry = createTestEntry({ grammarYaml: GRAMMAR_YAML, blueprintYaml: BLUEPRINT_YAML });
    const app = await boot({ grammar: entry.grammar, parsedBlueprint: entry.parsedBlueprint });

    // Load playbooks from lang-app
    const langAppDir = resolve(import.meta.dirname, '../../lang-app');
    const playbookStore = loadPlaybooks([langAppDir]);
    const servable = toServable(app, playbookStore);
    server = await serve(servable, { port: 0 });

    const result = await get(`${server.url}/playbooks`);

    expect(result.patterns).toBeDefined();
    expect(Array.isArray(result.patterns)).toBe(true);
    expect(result.patterns.length).toBe(9);
    // No composition field — playbooks are self-describing via tags
    expect(result.composition).toBeUndefined();

    // Each catalog entry has name, tags, when
    for (const item of result.patterns) {
      expect(item.name).toBeDefined();
      expect(Array.isArray(item.tags)).toBe(true);
      expect(item.when).toBeDefined();
      // No graph or reasoning in catalog
      expect(item.graph).toBeUndefined();
      expect(item.reasoning).toBeUndefined();
    }
  });

  it('GET /playbooks/:name returns full entry', async () => {
    const entry = createTestEntry({ grammarYaml: GRAMMAR_YAML, blueprintYaml: BLUEPRINT_YAML });
    const app = await boot({ grammar: entry.grammar, parsedBlueprint: entry.parsedBlueprint });

    const langAppDir = resolve(import.meta.dirname, '../../lang-app');
    const playbookStore = loadPlaybooks([langAppDir]);
    const servable = toServable(app, playbookStore);
    server = await serve(servable, { port: 0 });

    const result = await get(`${server.url}/playbooks/search-with-external-api`);

    expect(result.name).toBe('search-with-external-api');
    expect(result.tags).toBeDefined();
    expect(result.when).toBeDefined();
    expect(result.reasoning).toBeDefined();
    expect(result.graph).toBeDefined();
    expect(result.graph.pieces.length).toBeGreaterThan(0);
    expect(result.graph.wires.length).toBeGreaterThan(0);
    expect(result.choices.length).toBeGreaterThan(0);
    expect(result.variants.length).toBeGreaterThan(0);
  });

  it('GET /playbooks/:name returns 404 for non-existent playbook', async () => {
    const entry = createTestEntry({ grammarYaml: GRAMMAR_YAML, blueprintYaml: BLUEPRINT_YAML });
    const app = await boot({ grammar: entry.grammar, parsedBlueprint: entry.parsedBlueprint });

    const langAppDir = resolve(import.meta.dirname, '../../lang-app');
    const playbookStore = loadPlaybooks([langAppDir]);
    const servable = toServable(app, playbookStore);
    server = await serve(servable, { port: 0 });

    const result = await get(`${server.url}/playbooks/nonexistent`);

    expect(result.error).toContain('Playbook not found');
  });

  it('GET /playbooks returns error when playbooks not supported', async () => {
    const entry = createTestEntry({ grammarYaml: GRAMMAR_YAML, blueprintYaml: BLUEPRINT_YAML });
    const app = await boot({ grammar: entry.grammar, parsedBlueprint: entry.parsedBlueprint });

    // No playbook store → servable without playbooks
    const servable = toServable(app);
    server = await serve(servable, { port: 0 });

    const result = await get(`${server.url}/playbooks`);

    expect(result.error).toContain('playbooks not supported');
  });

  it('GET /playbooks returns empty array when no playbook dirs', async () => {
    const entry = createTestEntry({ grammarYaml: GRAMMAR_YAML, blueprintYaml: BLUEPRINT_YAML });
    const app = await boot({ grammar: entry.grammar, parsedBlueprint: entry.parsedBlueprint });

    const playbookStore = loadPlaybooks(['/tmp/nonexistent']);
    const servable = toServable(app, playbookStore);
    server = await serve(servable, { port: 0 });

    const result = await get(`${server.url}/playbooks`);

    expect(result.patterns).toEqual([]);
    expect(result.composition).toBeUndefined();
  });
});
