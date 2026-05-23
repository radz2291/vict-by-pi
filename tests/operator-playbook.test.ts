// ============================================================
// OPERATOR PLAYBOOK TEST — playbook + buildPlan methods
// ============================================================

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Operator } from '../src/operator.js';
import { boot, serve, toServable, loadPlaybooks } from '@vict/runtime';
import { parseGrammar, parseBlueprint } from '@vict/grammar';
import { AppGrammar } from '@vict/lang-app';
import type { GrammarData } from '@vict/lang-app';
import type { ParsedBlueprintData } from '@vict/engine';
import type { HttpInstance } from '@vict/runtime';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

// ── Test fixtures ───────────────────────────────────────────

const TEST_DIR = join(import.meta.dirname, '__operator_playbook_test__');

const grammarYaml = `
grammar:
  name: test-grammar
  types:
    - name: source
      description: Entry point
      connectsTo: [function]
      properties: []
    - name: function
      description: Workhorse
      connectsTo: [function, sink, store]
      properties: []
    - name: sink
      description: Terminal
      connectsTo: []
      properties: []
    - name: store
      description: Data store
      connectsTo: [function]
      properties: []
  effects: []
`;

const blueprintYaml = `
pieces: []
flows: []
effects: []
`;

let httpServer: HttpInstance;
let operator: Operator;

// ── Setup / Teardown ────────────────────────────────────────

beforeAll(async () => {
  mkdirSync(TEST_DIR, { recursive: true });
  writeFileSync(join(TEST_DIR, 'grammar.yaml'), grammarYaml);
  writeFileSync(join(TEST_DIR, 'blueprint.yaml'), blueprintYaml);

  const parsedGrammar = parseGrammar(grammarYaml);
  const grammarData: GrammarData = {
    id: parsedGrammar.id,
    types: parsedGrammar.types.map(t => t.name),
    validConnections: parsedGrammar.validConnections,
    effectPhases: new Map(parsedGrammar.effectTypes.map(e => [e.name, e.phase])),
    contracts: parsedGrammar.contracts as any,
  };
  const grammar = new AppGrammar(grammarData);

  const parsed = parseBlueprint(blueprintYaml);
  const parsedBlueprint: ParsedBlueprintData = {
    engine: parsed.engine,
    pieces: parsed.pieces,
    flows: parsed.flows,
    effects: parsed.effects,
  };
  const checkParser = (yaml: string): ParsedBlueprintData => {
    const p = parseBlueprint(yaml);
    return { engine: p.engine, pieces: p.pieces, flows: p.flows, effects: p.effects };
  };

  const app = await boot({
    grammar,
    parsedBlueprint,
    checkParser,
    blueprintPath: join(TEST_DIR, 'blueprint.yaml'),
  });

  // Load playbooks from lang-app directory
  const langAppDir = resolve(import.meta.dirname, '../../lang-app');
  const playbookStore = loadPlaybooks([langAppDir]);

  const servable = toServable(app, playbookStore);
  httpServer = await serve(servable, { port: 0 });
  operator = new Operator(httpServer.url);
});

afterAll(() => {
  httpServer?.close();
  rmSync(TEST_DIR, { recursive: true, force: true });
});

// ── Tests ───────────────────────────────────────────────────

describe('Operator — playbook methods', () => {

  describe('playbooks()', () => {
    it('returns the catalog as an array', async () => {
      const catalog = await operator.playbooks();

      expect(Array.isArray(catalog)).toBe(true);
      expect(catalog.length).toBe(7);

      // Each entry has name, tags, when
      for (const entry of catalog) {
        expect(entry.name).toBeDefined();
        expect(Array.isArray(entry.tags)).toBe(true);
        expect(entry.when).toBeDefined();
      }
    });
  });

  describe('playbook(name)', () => {
    it('returns full entry for existing playbook', async () => {
      const entry = await operator.playbook('search-with-external-api');

      expect(entry.name).toBe('search-with-external-api');
      expect(entry.tags.length).toBeGreaterThan(0);
      expect(entry.when.length).toBeGreaterThan(0);
      expect(entry.reasoning.length).toBeGreaterThan(0);
      expect(entry.graph.pieces.length).toBe(4); // entry, lookup, output, on-error
      expect(entry.graph.wires.length).toBe(3);
      expect(entry.choices.length).toBe(4);
      expect(entry.variants.length).toBe(1);
    });

    it('throws for non-existent playbook', async () => {
      await expect(operator.playbook('nonexistent')).rejects.toThrow();
    });

    it('entry graph pieces have valid types', async () => {
      const entry = await operator.playbook('search-with-external-api');
      const types = entry.graph.pieces.map(p => p.type);
      expect(types).toContain('source');
      expect(types).toContain('function');
      expect(types).toContain('sink');
    });

    it('entry variants have valid changes', async () => {
      const entry = await operator.playbook('search-with-external-api');
      const variant = entry.variants[0];

      expect(variant.name).toBe('search-with-local-store');
      expect(variant.when).toBeDefined();
      expect(variant.changes.length).toBeGreaterThan(0);
    });
  });
});

describe('Operator — buildPlan()', () => {
  it('builds valid plan with all pieces and wires created', async () => {
    const result = await operator.buildPlan({
      task: 'Search for users',
      sourcePlaybook: 'search-with-external-api',
      pieces: [
        { id: 'search-input', type: 'source', does: 'Search input' },
        { id: 'run-search', type: 'function', does: 'Search users' },
        { id: 'show-results', type: 'sink', does: 'Show results' },
      ],
      wires: [
        { from: 'search-input', to: 'run-search', carries: 'data' },
        { from: 'run-search', to: 'show-results', carries: 'data' },
      ],
      choices: { 'search-input': 'user types query' },
      questions: [],
      assumptions: ['Simple API call'],
    });

    expect(result.allApplied).toBe(true);
    expect(result.pieces.length).toBe(3);
    expect(result.wires.length).toBe(2);

    for (const piece of result.pieces) {
      expect(piece.success).toBe(true);
    }
    for (const wire of result.wires) {
      expect(wire.success).toBe(true);
    }
  });

  it('reports failure for duplicate piece ID', async () => {
    // First add a piece
    await operator.addPiece({ id: 'dup-piece', type: 'source', does: 'Original' });

    // Now buildPlan with the same ID should fail
    const result = await operator.buildPlan({
      task: 'Duplicate test',
      sourcePlaybook: 'test',
      pieces: [
        { id: 'dup-piece', type: 'source', does: 'Duplicate' },
      ],
      wires: [],
      choices: {},
      questions: [],
      assumptions: [],
    });

    expect(result.allApplied).toBe(false);
    expect(result.pieces.length).toBe(1);
    expect(result.pieces[0].success).toBe(false);
  });

  it('reports failure for invalid wire (missing node)', async () => {
    const result = await operator.buildPlan({
      task: 'Bad wire',
      sourcePlaybook: 'test',
      pieces: [
        { id: 'src-only', type: 'source', does: 'Source only' },
      ],
      wires: [
        { from: 'src-only', to: 'nonexistent-target', carries: 'data' },
      ],
      choices: {},
      questions: [],
      assumptions: [],
    });

    expect(result.allApplied).toBe(false);
  });

  it('builds from search-with-external-api pattern (concrete IDs)', async () => {
    const result = await operator.buildPlan({
      task: 'Search products',
      sourcePlaybook: 'search-with-external-api',
      pieces: [
        { id: 'product-search', type: 'source', does: 'Product search input' },
        { id: 'lookup-product', type: 'function', does: 'Lookup product in API' },
        { id: 'display-results', type: 'sink', does: 'Display search results' },
        { id: 'handle-error', type: 'function', does: 'Log error' },
      ],
      wires: [
        { from: 'product-search', to: 'lookup-product', carries: 'data' },
        { from: 'lookup-product', to: 'display-results', carries: 'data' },
        { from: 'lookup-product', to: 'handle-error', carries: 'error-signal', error: true },
      ],
      choices: {
        'product-search': 'user types product name',
        'lookup-product': 'call behavior with external API URL',
      },
      questions: ['What API endpoint?'],
      assumptions: ['External API is REST'],
    });

    expect(result.allApplied).toBe(true);
    expect(result.pieces).toHaveLength(4);
    expect(result.wires).toHaveLength(3);
  });
});
