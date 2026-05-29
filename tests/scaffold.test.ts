// ============================================================
// SCAFFOLD TEST — Unit tests for agent/src/scaffold.ts
// ============================================================
//
// Tests the scaffold function with various language combinations.
// Uses the real grammar.yaml files from the monorepo.

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { scaffold, discoverLanguages } from '../src/scaffold.js';
import { existsSync, readFileSync, rmSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

// ── Test setup ─────────────────────────────────────────────

const VICT_ROOT = resolve(import.meta.dirname, '..', '..');
const TEST_OUTPUT = join(import.meta.dirname, '__scaffold_test_output__');

// Clean up test output directory before and after each test
beforeEach(() => {
  if (existsSync(TEST_OUTPUT)) {
    rmSync(TEST_OUTPUT, { recursive: true, force: true });
  }
});

afterEach(() => {
  if (existsSync(TEST_OUTPUT)) {
    rmSync(TEST_OUTPUT, { recursive: true, force: true });
  }
});

// ── Single language: app only ──────────────────────────────

describe('scaffold: single language (app)', () => {
  it('creates project with correct files', () => {
    const result = scaffold('test-app', ['app'], VICT_ROOT, TEST_OUTPUT);

    expect(result.success).toBe(true);
    expect(result.files).toContain('app.yaml');
    expect(result.files).toContain('package.json');
    expect(result.files).toContain('tsconfig.json');
    expect(result.files).toContain('blueprint.yaml');
    expect(result.files).toContain('handlers/.gitkeep');
    expect(result.errors).toHaveLength(0);
  });

  it('generates valid app.yaml', () => {
    const result = scaffold('test-app', ['app'], VICT_ROOT, TEST_OUTPUT);
    expect(result.success).toBe(true);

    const appYaml = readFileSync(join(result.directory, 'app.yaml'), 'utf-8');
    expect(appYaml).toContain('name: test-app');
    expect(appYaml).toContain('id: app');
    expect(appYaml).toContain('file: ../lang-app/grammar.yaml');
    expect(appYaml).toContain('blueprint.yaml');
  });

  it('generates package.json with correct dependencies', () => {
    const result = scaffold('test-app', ['app'], VICT_ROOT, TEST_OUTPUT);
    expect(result.success).toBe(true);

    const pkg = JSON.parse(readFileSync(join(result.directory, 'package.json'), 'utf-8'));
    expect(pkg.name).toBe('test-app');
    expect(pkg.dependencies).toBeDefined();
    expect(pkg.dependencies['@vict/runtime']).toBeDefined();
    expect(pkg.dependencies['@vict/lang-app']).toBeDefined();
  });

  it('generates tsconfig.json', () => {
    const result = scaffold('test-app', ['app'], VICT_ROOT, TEST_OUTPUT);
    expect(result.success).toBe(true);

    const tsconfig = JSON.parse(readFileSync(join(result.directory, 'tsconfig.json'), 'utf-8'));
    expect(tsconfig.compilerOptions.target).toBe('ES2022');
    expect(tsconfig.compilerOptions.module).toBe('ES2022');
  });

  it('generates empty blueprint', () => {
    const result = scaffold('test-app', ['app'], VICT_ROOT, TEST_OUTPUT);
    expect(result.success).toBe(true);

    const blueprint = readFileSync(join(result.directory, 'blueprint.yaml'), 'utf-8');
    expect(blueprint).toContain('pieces: []');
    expect(blueprint).toContain('flows: []');
  });

  it('creates handlers directory', () => {
    const result = scaffold('test-app', ['app'], VICT_ROOT, TEST_OUTPUT);
    expect(result.success).toBe(true);

    expect(existsSync(join(result.directory, 'handlers', '.gitkeep'))).toBe(true);
  });

  it('provides next steps', () => {
    const result = scaffold('test-app', ['app'], VICT_ROOT, TEST_OUTPUT);
    expect(result.success).toBe(true);
    expect(result.nextSteps.length).toBeGreaterThan(0);
    expect(result.nextSteps[0]).toContain('cd test-app');
    expect(result.nextSteps).toContain('npm install');
  });

  it('does not generate .env.example (app has no config)', () => {
    const result = scaffold('test-app', ['app'], VICT_ROOT, TEST_OUTPUT);
    expect(result.success).toBe(true);
    expect(result.files).not.toContain('.env.example');
  });
});

// ── Multi-language: app + supabase ─────────────────────────

describe('scaffold: multi-language (app + supabase)', () => {
  it('creates project with correct files', () => {
    const result = scaffold('test-multi', ['app', 'supabase'], VICT_ROOT, TEST_OUTPUT);

    expect(result.success).toBe(true);
    expect(result.files).toContain('app.yaml');
    expect(result.files).toContain('package.json');
    expect(result.files).toContain('tsconfig.json');
    expect(result.files).toContain('blueprint.yaml');
    expect(result.files).toContain('blueprint-supabase.yaml');
    expect(result.files).toContain('.env.example');
    expect(result.files).toContain('handlers/.gitkeep');
  });

  it('generates app.yaml with both languages', () => {
    const result = scaffold('test-multi', ['app', 'supabase'], VICT_ROOT, TEST_OUTPUT);
    expect(result.success).toBe(true);

    const appYaml = readFileSync(join(result.directory, 'app.yaml'), 'utf-8');
    expect(appYaml).toContain('id: app');
    expect(appYaml).toContain('id: supabase');
    expect(appYaml).toContain('file: ../lang-app/grammar.yaml');
    expect(appYaml).toContain('file: ../lang-supabase/grammar.yaml');
    expect(appYaml).toContain('cross-connections:');
  });

  it('generates .env.example with supabase credentials', () => {
    const result = scaffold('test-multi', ['app', 'supabase'], VICT_ROOT, TEST_OUTPUT);
    expect(result.success).toBe(true);

    const env = readFileSync(join(result.directory, '.env.example'), 'utf-8');
    expect(env).toContain('SUPABASE_URL');
    expect(env).toContain('SUPABASE_ANON_KEY');
    expect(env).toContain('# REQUIRED');
  });

  it('generates package.json with both language deps', () => {
    const result = scaffold('test-multi', ['app', 'supabase'], VICT_ROOT, TEST_OUTPUT);
    expect(result.success).toBe(true);

    const pkg = JSON.parse(readFileSync(join(result.directory, 'package.json'), 'utf-8'));
    expect(pkg.dependencies['@vict/lang-app']).toBeDefined();
    expect(pkg.dependencies['@vict/lang-supabase']).toBeDefined();
    expect(pkg.dependencies['@vict/runtime']).toBeDefined();
  });

  it('mentions cross-connections in next steps', () => {
    const result = scaffold('test-multi', ['app', 'supabase'], VICT_ROOT, TEST_OUTPUT);
    expect(result.success).toBe(true);
    const hasCrossStep = result.nextSteps.some(s => s.includes('cross-connections'));
    expect(hasCrossStep).toBe(true);
  });
});

// ── Language with config (.env generation) ─────────────────

describe('scaffold: language with config (supabase)', () => {
  it('generates .env.example for supabase config', () => {
    const result = scaffold('test-sb', ['supabase'], VICT_ROOT, TEST_OUTPUT);
    expect(result.success).toBe(true);
    expect(result.files).toContain('.env.example');

    const env = readFileSync(join(result.directory, '.env.example'), 'utf-8');
    expect(env).toContain('SUPABASE_URL');
    expect(env).toContain('SUPABASE_ANON_KEY');
  });

  it('app.yaml contains config section for supabase', () => {
    const result = scaffold('test-sb', ['supabase'], VICT_ROOT, TEST_OUTPUT);
    expect(result.success).toBe(true);

    const appYaml = readFileSync(join(result.directory, 'app.yaml'), 'utf-8');
    expect(appYaml).toContain('config:');
    expect(appYaml).toContain('url:');
    expect(appYaml).toContain('key:');
  });
});

// ── Language with handlers ────────────────────────────────

describe('scaffold: language with handlers (app)', () => {
  it('creates handlers/ directory', () => {
    const result = scaffold('test-handlers', ['app'], VICT_ROOT, TEST_OUTPUT);
    expect(result.success).toBe(true);
    expect(existsSync(join(result.directory, 'handlers'))).toBe(true);
    expect(existsSync(join(result.directory, 'handlers', '.gitkeep'))).toBe(true);
  });
});

// ── Language without handlers ─────────────────────────────

describe('scaffold: language without handlers (supabase)', () => {
  it('does not create handlers/ directory', () => {
    const result = scaffold('test-no-handlers', ['supabase'], VICT_ROOT, TEST_OUTPUT);
    expect(result.success).toBe(true);
    expect(existsSync(join(result.directory, 'handlers'))).toBe(false);
  });
});

// ── Language with extra-files ─────────────────────────────

describe('scaffold: language with extra-files (space)', () => {
  it('creates layout.yaml for lang-space', () => {
    const result = scaffold('test-space', ['space'], VICT_ROOT, TEST_OUTPUT);
    expect(result.success).toBe(true);
    expect(result.files).toContain('layout.yaml');

    const layoutContent = readFileSync(join(result.directory, 'layout.yaml'), 'utf-8');
    expect(layoutContent).toContain('Layout blueprint');
  });
});

// ── Invalid language name ─────────────────────────────────

describe('scaffold: error cases', () => {
  it('returns error for unknown language', () => {
    const result = scaffold('test-err', ['nonexistent'], VICT_ROOT, TEST_OUTPUT);

    expect(result.success).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.errors[0]).toContain('Unknown language');
    expect(result.errors[0]).toContain('nonexistent');
  });

  it('returns error for existing directory', () => {
    // Create the directory first
    mkdirSync(join(TEST_OUTPUT, 'existing-app'), { recursive: true });

    const result = scaffold('existing-app', ['app'], VICT_ROOT, TEST_OUTPUT);

    expect(result.success).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.errors[0]).toContain('already exists');
  });

  it('returns error for invalid app name', () => {
    const result = scaffold('123-invalid', ['app'], VICT_ROOT, TEST_OUTPUT);

    expect(result.success).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.errors[0]).toContain('Invalid app name');
  });

  it('returns error for empty language list', () => {
    const result = scaffold('test-empty', [], VICT_ROOT, TEST_OUTPUT);

    expect(result.success).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.errors[0]).toContain('No languages specified');
  });

  it('returns error for empty app name', () => {
    const result = scaffold('', ['app'], VICT_ROOT, TEST_OUTPUT);

    expect(result.success).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.errors[0]).toContain('Invalid app name');
  });
});

// ── Language discovery ────────────────────────────────────

describe('discoverLanguages', () => {
  it('finds all four languages in the monorepo', () => {
    const languages = discoverLanguages(VICT_ROOT);

    expect(languages.length).toBeGreaterThanOrEqual(4);

    const names = languages.map(l => l.name);
    expect(names).toContain('app');
    expect(names).toContain('ai');
    expect(names).toContain('space');
    expect(names).toContain('supabase');
  });

  it('each language has grammarName and typeCount', () => {
    const languages = discoverLanguages(VICT_ROOT);

    for (const lang of languages) {
      expect(lang.grammarName).toBeTruthy();
      expect(lang.typeCount).toBeGreaterThan(0);
      expect(lang.dirName).toMatch(/^lang-/);
    }
  });
});

// ── AI language ───────────────────────────────────────────

describe('scaffold: ai language', () => {
  it('creates project with correct files', () => {
    const result = scaffold('test-chat', ['ai'], VICT_ROOT, TEST_OUTPUT);

    expect(result.success).toBe(true);
    expect(result.files).toContain('app.yaml');
    expect(result.files).toContain('package.json');
    expect(result.files).toContain('blueprint.yaml');
    expect(result.files).not.toContain('handlers/.gitkeep');
  });

  it('app.yaml references pi-chat language', () => {
    const result = scaffold('test-chat', ['ai'], VICT_ROOT, TEST_OUTPUT);
    expect(result.success).toBe(true);

    const appYaml = readFileSync(join(result.directory, 'app.yaml'), 'utf-8');
    expect(appYaml).toContain('id: ai');
    expect(appYaml).toContain('file: ../lang-ai/grammar.yaml');
  });
});

// ── All four languages together ───────────────────────────

describe('scaffold: all languages', () => {
  it('creates project with all four languages', () => {
    const result = scaffold('test-all', ['app', 'ai', 'space', 'supabase'], VICT_ROOT, TEST_OUTPUT);

    expect(result.success).toBe(true);
    expect(result.files).toContain('app.yaml');
    expect(result.files).toContain('blueprint.yaml');
    expect(result.files).toContain('blueprint-ai.yaml');
    expect(result.files).toContain('blueprint-space.yaml');
    expect(result.files).toContain('blueprint-supabase.yaml');
    expect(result.files).toContain('handlers/.gitkeep');
    expect(result.files).toContain('layout.yaml');
    expect(result.files).toContain('.env.example');

    const pkg = JSON.parse(readFileSync(join(result.directory, 'package.json'), 'utf-8'));
    expect(pkg.dependencies['@vict/lang-app']).toBeDefined();
    expect(pkg.dependencies['@vict/lang-ai']).toBeDefined();
    expect(pkg.dependencies['@vict/lang-space']).toBeDefined();
    expect(pkg.dependencies['@vict/lang-supabase']).toBeDefined();
  });
});
