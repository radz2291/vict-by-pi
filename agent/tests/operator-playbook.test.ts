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
    it('returns patterns catalog', async () => {
      const result = await operator.playbooks();

      // Catalog returns patterns only — playbooks are self-describing via tags
      expect(result.patterns).toBeDefined();
      expect(Array.isArray(result.patterns)).toBe(true);
      expect(result.patterns.length).toBe(9);
      expect(result.composition).toBeUndefined();

      // Each pattern entry has name, tags, when
      for (const entry of result.patterns) {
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
      sourcePlaybook: 'search-with-external-api',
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
      sourcePlaybook: 'search-with-external-api',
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

  it('returns error when sourcePlaybook does not exist', async () => {
    const result = await operator.buildPlan({
      task: 'Test error',
      sourcePlaybook: 'nonexistent',
      pieces: [
        { id: 'err-src', type: 'source', does: 'Source' },
        { id: 'err-fn', type: 'function', does: 'Function' },
      ],
      wires: [
        { from: 'err-src', to: 'err-fn', carries: 'data' },
      ],
      choices: {},
      questions: [],
      assumptions: [],
    });

    expect(result.allApplied).toBe(false);
    expect(result.pieces).toEqual([]);
    expect(result.wires).toEqual([]);
    expect(result.errors).toBeDefined();
    expect(result.errors!.length).toBe(1);
    expect(result.errors![0]).toContain('nonexistent');
    expect(result.errors![0]).toContain('not found');
    expect(result.errors![0]).toContain('not applied');
  });
});

describe('Operator — playbookWithVariant()', () => {
  it('merges base graph with variant changes', async () => {
    const result = await operator.playbookWithVariant('search-with-external-api', 'search-with-local-store');
    expect(result.variantApplied).toBe('search-with-local-store');

    // Base has: entry, lookup, output, on-error
    // Variant removes: on-error
    // Variant adds: error-store, log-error + 2 wires
    const pieceIds = result.graph.pieces.map(p => p.id);
    expect(pieceIds).not.toContain('${on-error}');
    expect(pieceIds).toContain('${error-store}');
    expect(pieceIds).toContain('${log-error}');

    // Choices: ${on-error} removed, ${entry}/${lookup}/${output} kept
    expect(result.choices).not.toContainEqual(expect.stringContaining('${on-error}'));
    expect(result.choices).toContainEqual(expect.stringContaining('${entry}'));
    expect(result.choices).toContainEqual(expect.stringContaining('${lookup}'));
    expect(result.choices).toContainEqual(expect.stringContaining('${output}'));
  });

  it('throws for non-existent variant', async () => {
    await expect(operator.playbookWithVariant('search-with-external-api', 'nonexistent'))
      .rejects.toThrow('Variant "nonexistent" not found');
  });

  it('throws for non-existent playbook', async () => {
    await expect(operator.playbookWithVariant('nonexistent', 'any-variant'))
      .rejects.toThrow();
  });

  it('human-approval conditional-gate-skip adds classify + route + auto-approved', async () => {
    const result = await operator.playbookWithVariant('human-approval', 'conditional-gate-skip');
    expect(result.variantApplied).toBe('conditional-gate-skip');

    const pieceIds = result.graph.pieces.map(p => p.id);
    expect(pieceIds).toContain('${classify}');
    expect(pieceIds).toContain('${route}');
    expect(pieceIds).toContain('${auto-approved}');
    // Original pieces still present
    expect(pieceIds).toContain('${entry}');
    expect(pieceIds).toContain('${wait-for-review}');
    expect(pieceIds).toContain('${approved-output}');
  });

  it('send-notification notification-to-store replaces deliver with store', async () => {
    const result = await operator.playbookWithVariant('send-notification', 'notification-to-store');
    expect(result.variantApplied).toBe('notification-to-store');

    const pieceIds = result.graph.pieces.map(p => p.id);
    expect(pieceIds).not.toContain('${deliver}');
    expect(pieceIds).toContain('${notification-store}');
    expect(pieceIds).toContain('${log-notification}');

    // Choices: ${deliver} removed, free-text choice kept
    expect(result.choices).not.toContainEqual(expect.stringContaining('${deliver}'));
    // The free-text choice about connecting existing graph pieces should survive
    const freeTextChoices = result.choices.filter(c => !c.startsWith('${'));
    expect(freeTextChoices.length).toBeGreaterThan(0);
  });

  it('passthrough-pipeline pipeline-with-per-step-errors adds separate handlers', async () => {
    const result = await operator.playbookWithVariant('passthrough-pipeline', 'pipeline-with-per-step-errors');
    expect(result.variantApplied).toBe('pipeline-with-per-step-errors');

    const pieceIds = result.graph.pieces.map(p => p.id);
    expect(pieceIds).toContain('${step-1-error-handler}');
    expect(pieceIds).toContain('${step-2-error-handler}');
    // Original pieces still present
    expect(pieceIds).toContain('${entry}');
    expect(pieceIds).toContain('${step-1}');
    expect(pieceIds).toContain('${step-2}');
  });

  it('passthrough-pipeline pipeline-to-store replaces output with store', async () => {
    const result = await operator.playbookWithVariant('passthrough-pipeline', 'pipeline-to-store');
    expect(result.variantApplied).toBe('pipeline-to-store');

    const pieceIds = result.graph.pieces.map(p => p.id);
    expect(pieceIds).not.toContain('${output}');
    expect(pieceIds).toContain('${data-store}');
    expect(pieceIds).toContain('${store-result}');
    // No wire from store-result to data-store
    const hasStoreWire = result.graph.wires.some(
      w => w.from === '${store-result}' && w.to === '${data-store}'
    );
    expect(hasStoreWire).toBe(false);
    // Wire from step-2 to store-result exists
    const hasStepWire = result.graph.wires.some(
      w => w.from === '${step-2}' && w.to === '${store-result}'
    );
    expect(hasStepWire).toBe(true);

    // Choices: ${output} removed
    expect(result.choices).not.toContainEqual(expect.stringContaining('${output}'));
  });
});

describe('Operator — playbook error handling', () => {
  it('playbook() throws clean error for non-existent playbook (not double-encoded)', async () => {
    try {
      await operator.playbook('nonexistent-pattern');
      expect.fail('Should have thrown');
    } catch (err: any) {
      // The message should NOT be JSON (double-encoded)
      expect(() => JSON.parse(err.message)).toThrow();
      expect(err.message).toContain('Playbook not found');
    }
  });
});

describe('Operator — choice pruning after variant merge', () => {
  it('prunes choices for removed pieces', async () => {
    const base = await operator.playbook('search-with-external-api');
    const merged = await operator.playbookWithVariant('search-with-external-api', 'search-with-local-store');

    // Base has ${on-error} choice, variant removes ${on-error} piece
    const baseOnError = base.choices.find(c => c.startsWith('${on-error}'));
    expect(baseOnError).toBeDefined();
    expect(merged.choices.find(c => c.startsWith('${on-error}'))).toBeUndefined();
  });

  it('keeps choices for surviving pieces', async () => {
    const merged = await operator.playbookWithVariant('search-with-external-api', 'search-with-local-store');

    // ${entry}, ${lookup}, ${output} survive the merge
    expect(merged.choices.find(c => c.startsWith('${entry}'))).toBeDefined();
    expect(merged.choices.find(c => c.startsWith('${lookup}'))).toBeDefined();
    expect(merged.choices.find(c => c.startsWith('${output}'))).toBeDefined();
  });

  it('keeps free-text choices (no ${variable} prefix)', async () => {
    const merged = await operator.playbookWithVariant('send-notification', 'notification-to-store');

    // send-notification has a free-text choice about connecting existing pieces
    const freeTextChoices = merged.choices.filter(c => !c.startsWith('${'));
    expect(freeTextChoices.length).toBeGreaterThan(0);
  });

  it('preserves all choices when no pieces are removed', async () => {
    const base = await operator.playbook('human-approval');
    const merged = await operator.playbookWithVariant('human-approval', 'conditional-gate-skip');

    // conditional-gate-skip only ADDS pieces, doesn't remove any
    // So all base choices should survive
    for (const choice of base.choices) {
      expect(merged.choices).toContain(choice);
    }
  });

  it('choice count is always <= base choice count', async () => {
    const base = await operator.playbook('search-with-external-api');
    const merged = await operator.playbookWithVariant('search-with-external-api', 'search-with-local-store');

    expect(merged.choices.length).toBeLessThanOrEqual(base.choices.length);
  });
});
