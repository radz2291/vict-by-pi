// ============================================================
// OPERATOR LANGUAGE TEST — languages(), language(), languageValidate()
// ============================================================
//
// Integration tests for the operator's language surface methods.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Operator } from '../src/operator.js';
import { boot, serve, toServable, LanguageStore } from '@vict/runtime';
import { parseGrammar, parseBlueprint } from '@vict/grammar';
import { AppGrammar } from '@vict/lang-app';
import type { GrammarData } from '@vict/lang-app';
import type { ParsedBlueprintData } from '@vict/engine';
import type { HttpInstance } from '@vict/runtime';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

// ── Test fixtures ───────────────────────────────────────────

const TEST_DIR = join(import.meta.dirname, '__lang_operator_test_app__');

const grammarYaml = `
grammar:
  name: test-app
  types:
    - name: source
      description: Entry point
      connectsTo: [function]
    - name: function
      description: Processing
      connectsTo: [sink]
    - name: sink
      description: Output
      connectsTo: []
  behaviors:
    - name: map
      description: Transform data
  contracts:
    - name: query
      fields:
        - name: text
          type: string
          required: true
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

  const parsedGrammar = parseGrammar(grammarYaml);
  const grammarData: GrammarData = {
    id: parsedGrammar.id,
    types: parsedGrammar.types.map(t => t.name),
    validConnections: parsedGrammar.validConnections,
    effectPhases: new Map(),
    contracts: parsedGrammar.contracts as any,
    typeDefinitions: parsedGrammar.types,
    behaviors: parsedGrammar.behaviors,
  };
  const grammar = new AppGrammar(grammarData);

  const parsed = parseBlueprint(blueprintYaml);
  const parsedBlueprint: ParsedBlueprintData = {
    engine: parsed.engine,
    pieces: parsed.pieces,
    flows: parsed.flows,
    effects: parsed.effects,
  };

  const app = await boot({ grammar, parsedBlueprint });

  // Wire language store
  const languageStore = new LanguageStore();
  languageStore.register(parsedGrammar);

  const servable = toServable(app, undefined, languageStore);
  httpServer = await serve(servable, { port: 0 });
  operator = new Operator(httpServer.url);
});

afterAll(() => {
  httpServer?.close();
  rmSync(TEST_DIR, { recursive: true, force: true });
});

// ── languages() ─────────────────────────────────────────────

describe('Operator — languages()', () => {
  it('returns list with one language', async () => {
    const langs = await operator.languages();

    expect(langs).toHaveLength(1);
    expect(langs[0].id).toBe('test-app');
    expect(langs[0].typeCount).toBe(3);
    expect(langs[0].types).toEqual(['source', 'function', 'sink']);
    expect(langs[0].contractCount).toBe(1);
    expect(langs[0].behaviorCount).toBe(1);
  });

  it('returns empty array when no languages loaded', async () => {
    // Create a server without language store
    const parsedGrammar = parseGrammar(grammarYaml);
    const grammarData: GrammarData = {
      id: parsedGrammar.id,
      types: parsedGrammar.types.map(t => t.name),
      validConnections: parsedGrammar.validConnections,
      effectPhases: new Map(),
    };
    const grammar = new AppGrammar(grammarData);
    const parsed = parseBlueprint(blueprintYaml);
    const parsedBlueprint: ParsedBlueprintData = {
      engine: parsed.engine,
      pieces: parsed.pieces,
      flows: parsed.flows,
      effects: parsed.effects,
    };
    const app = await boot({ grammar, parsedBlueprint });
    const servable = toServable(app); // no language store
    const tempServer = await serve(servable, { port: 0 });
    const tempOp = new Operator(tempServer.url);

    const langs = await tempOp.languages();
    expect(langs).toEqual([]);

    tempServer.close();
  });
});

// ── language(id) ────────────────────────────────────────────

describe('Operator — language(id)', () => {
  it('returns full detail for known language', async () => {
    const detail = await operator.language('test-app');

    expect(detail.id).toBe('test-app');
    expect(detail.types).toHaveLength(3);
    expect(detail.types[0].name).toBe('source');
    expect(detail.types[0].description).toBe('Entry point');
    expect(detail.types[0].connectsTo).toEqual(['function']);
    expect(detail.validConnections.length).toBeGreaterThan(0);
    expect(detail.contracts).toHaveLength(1);
    expect(detail.contracts![0].name).toBe('query');
    expect(detail.behaviors).toHaveLength(1);
    expect(detail.behaviors![0].name).toBe('map');
  });

  it('throws for unknown language', async () => {
    await expect(operator.language('nonexistent')).rejects.toThrow('Language not found: nonexistent');
  });
});

// ── languageValidate(yaml) ──────────────────────────────────

describe('Operator — languageValidate(yaml)', () => {
  it('validates a correct grammar', async () => {
    const result = await operator.languageValidate(`
grammar:
  name: new-lang
  types:
    - name: input
      description: Input
      connectsTo: [output]
    - name: output
      description: Output
      connectsTo: []
`);

    expect(result.valid).toBe(true);
    expect(result.types).toEqual(['input', 'output']);
    expect(result.errors).toEqual([]);
  });

  it('reports invalid YAML', async () => {
    const result = await operator.languageValidate('not valid yaml {{{');

    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it('detects type collisions', async () => {
    const result = await operator.languageValidate(`
grammar:
  name: colliding
  types:
    - name: source
      description: My source
      connectsTo: []
`);

    expect(result.valid).toBe(true);
    expect(result.warnings.length).toBeGreaterThan(0);
    const collision = result.warnings.find(w => w.type === 'collision');
    expect(collision).toBeDefined();
    expect(collision!.existingLanguage).toBe('test-app');
  });

  it('detects self-inconsistent connectsTo', async () => {
    const result = await operator.languageValidate(`
grammar:
  name: bad-lang
  types:
    - name: input
      description: Input
      connectsTo: [nonexistent]
`);

    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.message.includes("connectsTo 'nonexistent'"))).toBe(true);
  });

  it('rejects grammar with no types', async () => {
    const result = await operator.languageValidate(`
grammar:
  name: empty
  types: []
`);

    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.message.includes('at least one type'))).toBe(true);
  });
});
