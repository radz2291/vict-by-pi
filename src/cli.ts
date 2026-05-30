#!/usr/bin/env node
// ============================================================
// VICT CLI — Boots Vict apps and exposes them over HTTP
// ============================================================
//
// Usage:
//   npx tsx runtime/src/cli.ts ./my-app --port=4321
//
// Single-language (blueprint.yaml exists, no app.yaml):
//   blueprint.yaml     — required
//   grammar.yaml        — optional (falls back to ../lang-app/grammar.yaml)
//   handlers/*.ts       — each file's `handler` export, keyed by filename
//   effects/*.ts        — each file's `handler` export, keyed by filename
//
// Multi-language (app.yaml exists):
//   app.yaml            — declares grammars, blueprints, cross-connections
//   <blueprint files>   — one per grammar, as declared in app.yaml
//   grammar.yaml        — one per grammar, in each grammar's directory
//
// The CLI auto-detects: if app.yaml exists → multi-language boot.
// Otherwise → single-language boot.
//
// Language module discovery is convention-based:
//   1. grammar.yaml's `name` field (e.g. "ara-app") → try @vict/lang-ara-app
//   2. app.yaml can override with `package: "@myorg/lang-foo"`
//   3. Each package must export createLanguage(config) → { grammar, parsedBlueprint }

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve, join, parse as parsePath, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { config as dotenvConfig } from 'dotenv';
import { boot } from './boot.js';
import { bootMulti } from './multi-boot.js';
import { serve } from './http.js';
import { toServable, toMultiServable } from './app-instance.js';
import { loadPlaybooks } from './playbook-loader.js';
import { LanguageStore } from './language-store.js';
import { resolveConfigEnvVars } from './config-resolver.js';
import { parseGrammar, parseBlueprint, parseAppYaml } from '@vict/grammar';
import type { LanguageFactory, LanguageFactoryConfig } from '@vict/grammar';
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

// ── Load .env from app directory ─────────────────────────────
const envPath = join(appDir, '.env');
if (existsSync(envPath)) {
  dotenvConfig({ path: envPath });
}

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

/**
 * Map grammar name → npm package.
 * Convention: "ara-app" → "@vict/lang-app" (strip "ara-" prefix, prefix with "lang-")
 *             "pi-chat" → "@vict/lang-ai"
 *             any other → "@vict/lang-{name}"
 *
 * app.yaml can override with `package: "@myorg/lang-foo"` on each grammar entry.
 */
function grammarNameToPackage(name: string): string {
  // Known aliases (legacy naming)
  const aliases: Record<string, string> = {
    'ara-app': '@vict/lang-app',
    'pi-chat': '@vict/lang-ai',
  };
  return aliases[name] ?? `@vict/lang-${name}`;
}

/**
 * Dynamically import a language module and call its createLanguage() factory.
 * Falls back to a generic pass-through if the package can't be loaded.
 */
async function loadLanguageGrammar(
  grammarName: string,
  packageName: string,
  config: LanguageFactoryConfig,
): Promise<{ grammar: any; parsedBlueprint: ParsedBlueprintData }> {
  // Try 1: Dynamic import by package name (works when installed as npm dependency)
  try {
    const mod = await import(packageName);
    if (typeof mod.createLanguage === 'function') {
      return await mod.createLanguage(config);
    }
  } catch (err) {
    // Package not found or import failed
  }

  // Try 2: Resolve from monorepo directory structure (sibling packages)
  // e.g. @vict/lang-ai → appDir/../lang-ai/src/index.ts
  try {
    const pkgDirName = packageName.replace(/^@[^/]+\//, '');
    for (const candidate of [
      resolve(appDir, '..', pkgDirName, 'src', 'index.ts'),
      resolve(appDir, '..', '..', pkgDirName, 'src', 'index.ts'),
    ]) {
      if (existsSync(candidate)) {
        const mod = await import(pathToFileURL(candidate).href);
        if (typeof mod.createLanguage === 'function') {
          return await mod.createLanguage(config);
        }
      }
    }
  } catch {
    // Monorepo resolution failed — continue to fallback
  }

  // Fallback: build a pass-through grammar from grammar.yaml data
  // that forwards payloads along outgoing edges.
  console.warn(`  Warning: Could not import ${packageName}. Using generic pass-through for "${grammarName}".`);
  console.warn(`           Install ${packageName} for full support.`);
  const { parsedGrammar, parsedBlueprint } = config;

  // Store getOutgoing reference — populated during boot()
  let getOutgoingFn: (nodeId: string) => any[] = () => [];

  const grammar = {
    id: grammarName,
    types: parsedGrammar.types.map(t => t.name),
    validConnections: parsedGrammar.validConnections,
    validateEdge: () => ({ valid: true, errors: [] }),
    validateGraph: () => ({ valid: true, errors: [] }),

    /** Indicates this is a fallback pass-through, not a real language module */
    _fallback: true,

    // Pass-through: forward payload to all outgoing edges
    processNode: async (node: any, payload: any) => {
      const outgoing = getOutgoingFn(node.id);
      const targets = outgoing.map((edge: any) => ({
        edgeId: edge.id,
        payload,
      }));
      return { result: payload, targets };
    },

    processError: async () => ({ action: 'stop' }),

    // BootableGrammar: receive getOutgoing after engine loads
    preBoot(data: any) {
      // No-op — pieces/flows already available
    },

    async boot(data: any, getOutgoing: (nodeId: string) => any[]) {
      getOutgoingFn = getOutgoing;
    },

    // Schema data from parsed grammar.yaml
    getSchemaData() {
      return {
        id: grammarName,
        types: parsedGrammar.types.map(t => t.name),
        validConnections: parsedGrammar.validConnections,
        typeDefinitions: parsedGrammar.types.map(t => ({
          name: t.name,
          description: t.description,
          connectsTo: t.connectsTo,
          properties: t.properties.map(p => ({
            name: p.name,
            description: p.description,
            values: p.values,
            type: p.type,
          })),
          processor: t.processor,
          outputFormat: t.outputFormat,
          sideEffects: t.sideEffects,
        })),
        contracts: parsedGrammar.contracts?.map(c => ({
          name: c.name,
          fields: c.fields.map(f => ({
            name: f.name,
            type: f.type,
            required: f.required,
            values: f.values,
            of: f.of,
            description: f.description,
          })),
        })),
        behaviors: parsedGrammar.behaviors?.map(b => ({
          name: b.name,
          description: b.description,
          body: b.body,
          fields: b.fields,
        })),
        guide: parsedGrammar.guide,
      };
    },

    // Piece/flow maps for graph export and state inspection
    pieces: new Map((parsedBlueprint.pieces ?? []).map((p: any) => [p.id, p])),
    flows: new Map((parsedBlueprint.flows ?? []).map((f: any) => [f.name, f])),

    // Live edit sync — only sync pieces whose type belongs to this grammar
    syncPieces(engineNodes: any[], addedIds: string[], removedIds: string[]) {
      const myTypes = new Set(grammar.types);
      for (const id of removedIds) {
        grammar.pieces.delete(id);
      }
      for (const node of engineNodes) {
        if (addedIds.includes(node.id) && !grammar.pieces.has(node.id) && myTypes.has(node.type)) {
          grammar.pieces.set(node.id, {
            id: node.id,
            type: node.type,
            does: node.properties?.does ?? `Live-edited ${node.type}`,
            properties: node.properties ?? {},
          });
        }
      }
    },
  };

  return { grammar, parsedBlueprint };
}

function resolveGrammarPath(grammarFile: string): string {
  let path = join(appDir, grammarFile);
  if (existsSync(path)) return resolve(path);

  const pkgName = grammarFile.replace(/\.yaml$/, '');
  path = join(appDir, '..', pkgName, 'grammar.yaml');
  if (existsSync(path)) return resolve(path);

  throw new Error(`Grammar file not found: ${grammarFile}`);
}

function resolveBlueprintPath(blueprintFile: string): string {
  const path = join(appDir, blueprintFile);
  if (existsSync(path)) return resolve(path);
  throw new Error(`Blueprint file not found: ${blueprintFile}`);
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
  const grammarYaml = readFileSync(grammarPath, 'utf-8');
  const parsedGrammar = parseGrammar(grammarYaml);

  // Try factory-based construction first
  const packageName = grammarNameToPackage(parsedGrammar.id);
  const parsed = parseBlueprint(blueprintYaml);
  const parsedBlueprint: ParsedBlueprintData = {
    engine: parsed.engine,
    pieces: parsed.pieces,
    flows: parsed.flows,
    effects: parsed.effects,
  };

  let app: any;
  let languageStore = new LanguageStore();
  languageStore.register(parsedGrammar);

  try {
    const factory = await loadLanguageGrammar(parsedGrammar.id, packageName, {
      parsedGrammar,
      parsedBlueprint,
      appDir,
      blueprintDir: appDir,
      grammarDir: dirname(grammarPath),
      offline: false,
    });

    const checkParser = (yaml: string): ParsedBlueprintData => {
      const p = parseBlueprint(yaml);
      return { engine: p.engine, pieces: p.pieces, flows: p.flows, effects: p.effects };
    };

    app = await boot({ grammar: factory.grammar, parsedBlueprint: factory.parsedBlueprint, checkParser, blueprintPath });
  } catch {
    // Fallback to direct AppGrammar construction (backward compat)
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

    const handlers = await discoverHandlers(appDir, 'handlers');
    const effectHandlers = await discoverHandlers(appDir, 'effects');
    for (const [name, handler] of Object.entries(handlers)) {
      grammar.handlerRegistry.registerHandler(name, handler);
    }
    for (const [name, handler] of Object.entries(effectHandlers)) {
      grammar.handlerRegistry.registerEffectHandler(name, handler);
    }

    const checkParser = (yaml: string): ParsedBlueprintData => {
      const p = parseBlueprint(yaml);
      return { engine: p.engine, pieces: p.pieces, flows: p.flows, effects: p.effects };
    };

    app = await boot({ grammar, parsedBlueprint, checkParser, blueprintPath });

    console.log(`Booting ${appDir}`);
    console.log(`  Blueprint: ${blueprintPath}`);
    console.log(`  Grammar:   ${grammarPath}`);
    console.log(`  Handlers:  ${Object.keys(handlers).length}`);
    console.log(`  Effects:   ${Object.keys(effectHandlers).length}`);
  }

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

    // Find the matching blueprint
    const blueprintDecl = parsedApp.blueprints.find(bp => bp.grammar === grammarId);
    if (!blueprintDecl) {
      console.error(`Error: No blueprint declared for grammar "${grammarId}"`);
      process.exit(1);
    }

    const blueprintPathResolved = resolveBlueprintPath(blueprintDecl.file);
    const blueprintYaml = readFileSync(blueprintPathResolved, 'utf-8');
    const parsed = parseBlueprint(blueprintYaml);
    const parsedBlueprint: ParsedBlueprintData = {
      engine: parsed.engine,
      pieces: parsed.pieces,
      flows: parsed.flows,
      effects: parsed.effects,
    };

    // Get package and config from parsed grammar declaration
    const packageName = grammarDecl.package ?? grammarNameToPackage(parsedGrammar.id);
    const langConfig = resolveConfigEnvVars(grammarDecl.config);

    // Load language via factory convention
    const result = await loadLanguageGrammar(parsedGrammar.id, packageName, {
      parsedGrammar,
      parsedBlueprint,
      appDir,
      blueprintDir: dirname(blueprintPathResolved),
      grammarDir: dirname(grammarPath),
      config: langConfig,
    });

    grammarEntries[grammarId] = result;

    // Track whether this language is using fallback pass-through
    if (result.grammar._fallback) {
      languageStore.markFallback(grammarId);
    }

    console.log(`  ${grammarId}: ${parsedGrammar.types.length} types, ${parsed.engine.nodes.length} nodes`);
  }

  // Cross-language edges from app.yaml
  if (parsedApp.crossConnections.length > 0) {
    console.log(`  Cross-connections: ${parsedApp.crossConnections.length}`);
  }

  // Register cross-connections in language store
  languageStore.setCrossConnections(parsedApp.crossConnections);

  // Check parser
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

  const servable = toMultiServable(app, playbookStore, languageStore);

  // Record boot errors in language store
  if (app.bootErrors) {
    for (const [grammarId, error] of app.bootErrors) {
      languageStore.recordBootError(grammarId, error);
    }
  }

  // Log language status
  for (const lang of languageStore.list()) {
    if (lang.status && lang.status !== 'ready') {
      console.warn(`  ${lang.id}: status=${lang.status}${lang.bootError ? ' — ' + lang.bootError : ''}`);
    }
  }

  const server = await serve(servable, { port });

  console.log(`\nVict listening on ${server.url}`);
  printRoutes();
}

// ── Handler discovery ───────────────────────────────────────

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

// ── Route list ──────────────────────────────────────────────

function printRoutes() {
  console.log(`Routes: GET /grammar | GET /state | GET /graph | POST /execute | POST /edit | POST /test/:id | POST /check | POST /resume/:gateId | GET /trace/:id | GET /event-log | DELETE /event-log | POST /reset | GET /playbooks | GET /playbooks/:name | GET /language | GET /language/:id | POST /language/validate`);
}
