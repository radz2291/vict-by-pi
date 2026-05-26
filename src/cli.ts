#!/usr/bin/env node
// ============================================================
// VICT CLI — Boots lang-app apps and exposes them over HTTP
// ============================================================
//
// Usage:
//   npx tsx runtime/src/cli.ts ./my-app --port=4321
//
// Convention-based discovery for lang-app apps:
//   blueprint.yaml     — required
//   grammar.yaml        — optional (falls back to ../lang-app/grammar.yaml)
//   handlers/*.ts       — each file's `handler` export, keyed by filename
//   effects/*.ts        — each file's `handler` export, keyed by filename

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve, join, parse as parsePath } from 'node:path';
import { pathToFileURL } from 'node:url';
import { boot } from './boot.js';
import { serve } from './http.js';
import { toServable } from './app-instance.js';
import { loadPlaybooks } from './playbook-loader.js';
import { LanguageStore } from './language-store.js';
import { parseGrammar, parseBlueprint } from '@vict/grammar';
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

const blueprintPath = join(appDir, 'blueprint.yaml');
if (!existsSync(blueprintPath)) {
  console.error(`Error: No blueprint.yaml found in ${appDir}`);
  process.exit(1);
}

let grammarPath = join(appDir, 'grammar.yaml');
if (!existsSync(grammarPath)) {
  grammarPath = join(appDir, '..', 'lang-app', 'grammar.yaml');
}
grammarPath = resolve(grammarPath);

if (!existsSync(grammarPath)) {
  console.error(`Error: No grammar.yaml found at ${grammarPath}`);
  process.exit(1);
}

// ── Read YAML ───────────────────────────────────────────────

const blueprintYaml = readFileSync(blueprintPath, 'utf-8');
const grammarYaml = readFileSync(grammarPath, 'utf-8');

// ── Discover handlers ───────────────────────────────────────

async function discoverHandlers(dir: string, pattern?: string): Promise<Record<string, any>> {
  const result: Record<string, any> = {};
  const fullDir = join(appDir, dir);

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

// Read app.yaml for handler config
let appConfig: Record<string, any> = {};
const appYamlPath = join(appDir, 'app.yaml');
if (existsSync(appYamlPath)) {
  try {
    const appYamlContent = readFileSync(appYamlPath, 'utf-8');
    const { load: loadYaml } = await import('js-yaml');
    appConfig = loadYaml(appYamlContent) as Record<string, any>;
  } catch (err) {
    console.warn(`Warning: Could not parse app.yaml: ${err instanceof Error ? err.message : err}`);
  }
}

// Determine handler and effect directories from config or defaults
// Check both flat config (config.handlers) and multi-language format (languages[0].config.handlers)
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

const handlers = await discoverHandlers(handlerDir);
const effectHandlers = await discoverHandlers(effectDir);

// ── Boot ────────────────────────────────────────────────────

const handlerCount = Object.keys(handlers).length;
const effectCount = Object.keys(effectHandlers).length;

console.log(`Booting ${appDir}`);
console.log(`  Blueprint: ${blueprintPath}`);
console.log(`  Grammar:   ${grammarPath}`);
console.log(`  Handlers:  ${handlerCount} (${Object.keys(handlers).join(', ')})`);
console.log(`  Effects:   ${effectCount} (${Object.keys(effectHandlers).join(', ')})`);

// Build grammar + parse blueprint directly (no boot factory)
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

for (const [name, handler] of Object.entries(handlers)) {
  grammar.handlerRegistry.registerHandler(name, handler);
}
for (const [name, handler] of Object.entries(effectHandlers)) {
  grammar.handlerRegistry.registerEffectHandler(name, handler);
}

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

// ── Load language store ─────────────────────────────────────

const languageStore = new LanguageStore();
languageStore.register(parsedGrammar);

// ── Load playbooks ──────────────────────────────────────────

// Scan the lang-app directory (where grammar.yaml lives) for playbooks
const playbookDirs = [resolve(grammarPath, '..')];
const playbookStore = loadPlaybooks(playbookDirs);
const playbookCount = playbookStore.names().length;
if (playbookCount > 0) {
  console.log(`  Playbooks: ${playbookCount} (${playbookStore.names().join(', ')})`);
}

// ── Serve ───────────────────────────────────────────────────

const servable = toServable(app, playbookStore, languageStore);
const server = await serve(servable, { port });

console.log(`\nVict listening on ${server.url}`);
console.log(`Routes: GET /grammar | GET /state | GET /graph | POST /execute | POST /edit | POST /test/:id | POST /check | POST /resume/:gateId | GET /trace/:id | GET /event-log | DELETE /event-log | GET /playbooks | GET /playbooks/:name | GET /language | GET /language/:id | POST /language/validate`);