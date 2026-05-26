#!/usr/bin/env node
// ============================================================
// VICT CLI — Boots Vict apps and exposes them over HTTP
// ============================================================
//
// Usage:
//   npx tsx runtime/src/cli.ts ./my-app --port=4321
//
// Single-language convention-based discovery:
//   blueprint.yaml     — required
//   grammar.yaml        — optional (falls back to ../lang-app/grammar.yaml)
//   handlers/*.ts       — each file's `handler` export, keyed by filename
//   effects/*.ts        — each file's `handler` export, keyed by filename
//
// Multi-language (when app.yaml exists in app dir):
//   app.yaml            — declares grammars, blueprints, cross-connections
//   <blueprint files>   — one per grammar, as declared in app.yaml
//   grammar.yaml        — one per grammar, in each grammar's directory
//
// The CLI auto-detects: if app.yaml exists → multi-language boot.
// Otherwise → single-language boot.

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve, join, parse as parsePath, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { boot } from './boot.js';
import { bootMulti } from './multi-boot.js';
import { serve } from './http.js';
import { toServable, toMultiServable } from './app-instance.js';
import { loadPlaybooks } from './playbook-loader.js';
import { LanguageStore } from './language-store.js';
import { parseGrammar, parseBlueprint, parseAppYaml } from '@vict/grammar';
import { AppGrammar } from '@vict/lang-app';
import type { GrammarData } from '@vict/lang-app';
import type { ParsedBlueprintData } from '@vict/engine';

// ── Args ────────────────────────────────────────────────────

const args = process.argv.slice(2);
let appDir = '.';
let port = 0;

for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg.startsWith('--port')) {
    const val = arg.includes('=') ? arg.split('=')[1] : args[++i];
    port = parseInt(val, 10);
  }
  else if (arg === '--help' || arg === '-h') {
    console.log(`Usage: vict <app-dir> [options]

Options:
  --port <number>    Port to listen on (default: 0 = random)
  --help             Show this help
`);
    process.exit(0);
  }
  else if (!arg.startsWith('--')) appDir = arg;
}

// ── Resolve paths ───────────────────────────────────────────

appDir = resolve(appDir);

// ── Detect boot mode ────────────────────────────────────────

const appYamlPath = join(appDir, 'app.yaml');
const blueprintPath = join(appDir, 'blueprint.yaml');

if (existsSync(appYamlPath)) {
  // ── Multi-language boot ───────────────────────────────────
  await bootMultiLanguage();
} else if (existsSync(blueprintPath)) {
  // ── Single-language boot ──────────────────────────────────
  await bootSingleLanguage();
} else {
  console.error(`Error: No app.yaml or blueprint.yaml found in ${appDir}`);
  console.error(`  For single-language: provide blueprint.yaml (and optionally grammar.yaml)`);
  console.error(`  For multi-language: provide app.yaml declaring grammars and blueprints`);
  process.exit(1);
}

// ── Shared helpers ──────────────────────────────────────────

async function discoverHandlers(baseDir: string, dir: string): Promise<Record<string, any>> {
  const result: Record<string, any> = {};
  const fullDir = join(baseDir, dir);

  if (!existsSync(fullDir)) return result;

  const files = readdirSync(fullDir).filter(f => f.endsWith('.ts') || f.endsWith('.js'));

  for (const file of files) {
    const name = parsePath(file).name;
    const fullPath = resolve(fullDir, file);

    try {
      const mod = await import(pathToFileURL(fullPath).href);
      if (mod.handler) {
        result[name] = mod.handler;
      } else if (mod.default) {
        result[name] = mod.default;
      }
    } catch (err) {
      console.warn(`Warning: Could not import ${dir}/${file}: ${err instanceof Error ? err.message : err}`);
    }
  }

  return result;
}

function resolveGrammarPath(grammarFile: string): string {
  // First: relative to app dir
  let path = join(appDir, grammarFile);
  if (existsSync(path)) return resolve(path);

  // Fallback: relative to the lang-* package dirs
  const pkgName = grammarFile.replace(/\.yaml$/, '');
  path = join(appDir, '..', pkgName, 'grammar.yaml');
  if (existsSync(path)) return resolve(path);

  throw new Error(`Grammar file not found: ${grammarFile} (tried ${join(appDir, grammarFile)} and ${path})`);
}

function resolveBlueprintPath(blueprintFile: string): string {
  const path = join(appDir, blueprintFile);
  if (existsSync(path)) return resolve(path);
  throw new Error(`Blueprint file not found: ${blueprintFile} (tried ${path})`);
}

/**
 * Build an AppGrammar from a grammar.yaml + optional handlers/effects.
 * Shared between single-language and multi-language boot.
 */
async function buildAppGrammar(
  grammarYamlPath: string,
  baseDir: string,
  handlerDir: string = 'handlers',
  effectDir: string = 'effects',
): Promise<{ grammar: AppGrammar; parsedGrammar: ReturnType<typeof parseGrammar> }> {
  const grammarYaml = readFileSync(grammarYamlPath, 'utf-8');
  const parsedGrammar = parseGrammar(grammarYaml);

  const grammarData: GrammarData = {
    id: parsedGrammar.id,
    types: parsedGrammar.types.map(t => t.name),
    validConnections: parsedGrammar.validConnections,
    effectPhases: new Map(parsedGrammar.effectTypes.map(e => [e.name, e.phase])),
    contracts: parsedGrammar.contracts as any,
    typeDefinitions: parsedGrammar.types,
    behaviors: parsedGrammar.behaviors,
    guide: parsedGrammar.guide as any,
  };
  const grammar = new AppGrammar(grammarData);

  // Discover and register handlers
  const handlers = await discoverHandlers(baseDir, handlerDir);
  for (const [name, handler] of Object.entries(handlers)) {
    grammar.handlerRegistry.registerHandler(name, handler);
  }

  const effectHandlers = await discoverHandlers(baseDir, effectDir);
  for (const [name, handler] of Object.entries(effectHandlers)) {
    grammar.handlerRegistry.registerEffectHandler(name, handler);
  }

  return { grammar, parsedGrammar };
}

// ── Single-language boot ────────────────────────────────────

async function bootSingleLanguage() {
  let grammarPath = join(appDir, 'grammar.yaml');
  if (!existsSync(grammarPath)) {
    grammarPath = join(appDir, '..', 'lang-app', 'grammar.yaml');
  }
  grammarPath = resolve(grammarPath);

  if (!existsSync(grammarPath)) {
    console.error(`Error: No grammar.yaml found at ${grammarPath}`);
    process.exit(1);
  }

  const blueprintYaml = readFileSync(blueprintPath, 'utf-8');

  // Read app.yaml for handler config (optional)
  let appConfig: Record<string, any> = {};
  if (existsSync(appYamlPath)) {
    try {
      const appYamlContent = readFileSync(appYamlPath, 'utf-8');
      const { load: loadYaml } = await import('js-yaml');
      appConfig = loadYaml(appYamlContent) as Record<string, any>;
    } catch (err) {
      console.warn(`Warning: Could not parse app.yaml: ${err instanceof Error ? err.message : err}`);
    }
  }

  const firstLangConfig = Array.isArray(appConfig.languages)
    ? appConfig.languages[0]?.config as Record<string, string> | undefined
    : undefined;
  const configHandlers = appConfig.config?.handlers ?? firstLangConfig?.handlers;
  const configEffects = appConfig.config?.effects ?? firstLangConfig?.effects;

  const handlerDir = configHandlers
    ? String(configHandlers).replace(/\/\*+\.ts$/, '').replace(/\/$/, '')
    : 'handlers';
  const effectDir = configEffects
    ? String(configEffects).replace(/\/\*+\.ts$/, '').replace(/\/$/, '')
    : 'effects';

  const { grammar, parsedGrammar } = await buildAppGrammar(grammarPath, appDir, handlerDir, effectDir);
  const handlerCount = grammar.handlerRegistry.handlerCount();
  const effectCount = grammar.handlerRegistry.effectHandlerCount();

  console.log(`Booting ${appDir}`);
  console.log(`  Blueprint: ${blueprintPath}`);
  console.log(`  Grammar:   ${grammarPath}`);
  console.log(`  Handlers:  ${handlerCount}`);
  console.log(`  Effects:   ${effectCount}`);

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

  const app = await boot({ grammar, parsedBlueprint, checkParser, blueprintPath });

  // Language store
  const languageStore = new LanguageStore();
  languageStore.register(parsedGrammar);

  // Playbooks
  const playbookDirs = [resolve(grammarPath, '..')];
  const playbookStore = loadPlaybooks(playbookDirs);
  const playbookCount = playbookStore.names().length;
  if (playbookCount > 0) {
    console.log(`  Playbooks: ${playbookCount} (${playbookStore.names().join(', ')})`);
  }

  const servable = toServable(app, playbookStore, languageStore);
  const server = await serve(servable, { port });

  console.log(`\nVict listening on ${server.url}`);
  printRoutes();
}

// ── Multi-language boot ─────────────────────────────────────

async function bootMultiLanguage() {
  const appYamlContent = readFileSync(appYamlPath, 'utf-8');
  const parsedApp = parseAppYaml(appYamlContent);

  console.log(`Booting ${appDir} (multi-language)`);
  console.log(`  App:       ${parsedApp.app.name}`);
  console.log(`  Languages: ${parsedApp.grammars.map(g => g.id).join(', ')}`);

  // Build grammar entries
  const grammarEntries: Record<string, any> = {};
  const languageStore = new LanguageStore();
  const playbookDirs: string[] = [];

  for (const grammarDecl of parsedApp.grammars) {
    const grammarId = grammarDecl.id;
    const grammarFile = grammarDecl.file;

    // Resolve grammar.yaml path
    const grammarPath = resolveGrammarPath(grammarFile);
    const grammarYaml = readFileSync(grammarPath, 'utf-8');
    const parsedGrammar = parseGrammar(grammarYaml);
    languageStore.register(parsedGrammar);
    playbookDirs.push(resolve(grammarPath, '..'));

    // Determine language module type from parsed grammar ID
    const grammarName = parsedGrammar.id;

    // Find the matching blueprint
    const blueprintDecl = parsedApp.blueprints.find(bp => bp.grammar === grammarId);
    if (!blueprintDecl) {
      console.error(`Error: No blueprint declared for grammar "${grammarId}"`);
      process.exit(1);
    }

    const blueprintPathResolved = resolveBlueprintPath(blueprintDecl.file);
    const blueprintYaml = readFileSync(blueprintPathResolved, 'utf-8');

    if (grammarName === 'ara-app') {
      // lang-app: AppGrammar with convention-based handlers
      const bpDir = dirname(blueprintPathResolved);

      // Check for language-specific handler/effect dirs in app.yaml
      // Format: languages[].config.handlers, languages[].config.effects
      const langDecl = (parsedApp as any).languages?.find((l: any) => l.id === grammarId);
      const langConfig = langDecl?.config ?? {};
      const handlerDir = langConfig.handlers
        ? String(langConfig.handlers).replace(/\/\*+\.ts$/, '').replace(/\/$/, '')
        : 'handlers';
      const effectDir = langConfig.effects
        ? String(langConfig.effects).replace(/\/\*+\.ts$/, '').replace(/\/$/, '')
        : 'effects';

      const { grammar } = await buildAppGrammar(grammarPath, bpDir, handlerDir, effectDir);
      const parsed = parseBlueprint(blueprintYaml);

      grammarEntries[grammarId] = {
        grammar,
        parsedBlueprint: {
          engine: parsed.engine,
          pieces: parsed.pieces,
          flows: parsed.flows,
          effects: parsed.effects,
        },
      };

      console.log(`  ${grammarId}: ${parsedGrammar.types.length} types, ${parsed.engine.nodes.length} nodes`);
    } else if (grammarName === 'pi-chat') {
      // lang-ai: PiServiceGrammar with graceful degradation
      const { PiServiceGrammar } = await import('@vict/lang-ai');
      const parsed = parseBlueprint(blueprintYaml);

      const grammar = new PiServiceGrammar({ offline: true });
      grammarEntries[grammarId] = {
        grammar,
        parsedBlueprint: {
          engine: parsed.engine,
          pieces: parsed.pieces,
          flows: parsed.flows,
          effects: parsed.effects,
        },
      };

      console.log(`  ${grammarId}: ${parsedGrammar.types.length} types, ${parsed.engine.nodes.length} nodes (offline mode)`);
    } else {
      // Generic grammar — attempt to build a minimal GrammarDefinition
      // This handles unknown language types by creating a pass-through grammar
      const parsed = parseBlueprint(blueprintYaml);

      const grammar: any = {
        id: grammarName,
        types: parsedGrammar.types.map(t => t.name),
        validConnections: parsedGrammar.validConnections,
        validateEdge: () => ({ valid: true, errors: [] }),
        validateGraph: () => ({ valid: true, errors: [] }),
        processNode: async (node: any, payload: any) => ({ result: payload, targets: [] }),
        processError: async () => ({ action: 'stop' }),
        pieces: new Map((parsed.pieces ?? []).map((p: any) => [p.id, p])),
        flows: new Map((parsed.flows ?? []).map((f: any) => [f.name, f])),
      };

      grammarEntries[grammarId] = {
        grammar,
        parsedBlueprint: {
          engine: parsed.engine,
          pieces: parsed.pieces,
          flows: parsed.flows,
          effects: parsed.effects,
        },
      };

      console.log(`  ${grammarId}: ${parsedGrammar.types.length} types, ${parsed.engine.nodes.length} nodes (generic)`);
    }
  }

  // Cross-language edges from app.yaml
  if (parsedApp.crossConnections.length > 0) {
    console.log(`  Cross-connections: ${parsedApp.crossConnections.length}`);
  }

  // Check parser for multi-language
  const checkParser = (yaml: string): ParsedBlueprintData => {
    const p = parseBlueprint(yaml);
    return { engine: p.engine, pieces: p.pieces, flows: p.flows, effects: p.effects };
  };

  // Boot multi-language
  const app = await bootMulti({
    appYaml: appYamlContent,
    grammars: grammarEntries,
    checkParser,
  });

  // Playbooks
  const playbookStore = loadPlaybooks(playbookDirs);
  const playbookCount = playbookStore.names().length;
  if (playbookCount > 0) {
    console.log(`  Playbooks: ${playbookCount} (${playbookStore.names().join(', ')})`);
  }

  // Register cross-connections in language store for /language surface
  languageStore.setCrossConnections(parsedApp.crossConnections);

  const servable = toMultiServable(app, playbookStore, languageStore);
  const server = await serve(servable, { port });

  console.log(`\nVict listening on ${server.url}`);
  printRoutes();
}

// ── Route list ──────────────────────────────────────────────

function printRoutes() {
  console.log(`Routes: GET /grammar | GET /state | GET /graph | POST /execute | POST /edit | POST /test/:id | POST /check | POST /resume/:gateId | GET /trace/:id | GET /event-log | DELETE /event-log | GET /playbooks | GET /playbooks/:name | GET /language | GET /language/:id | POST /language/validate`);
}
