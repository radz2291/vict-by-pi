#!/usr/bin/env node
// ============================================================
// VICT CLI — Boots app-flow apps and exposes them over HTTP
// ============================================================
//
// Usage:
//   npx tsx runtime/src/cli.ts ./my-app --port=4321
//
// Convention-based discovery for app-flow apps:
//   blueprint.yaml     — required
//   grammar.yaml        — optional (falls back to ../app-flow/grammar.yaml)
//   handlers/*.ts       — each file's `handler` export, keyed by filename
//   effects/*.ts        — each file's `handler` export, keyed by filename

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve, join, parse as parsePath } from 'node:path';
import { pathToFileURL } from 'node:url';
import { boot } from './boot.js';
import { createAppFlowEntry } from '@vict/app-flow';
import { serve } from './http.js';
import { toServable } from './app-instance.js';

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
  grammarPath = join(appDir, '..', 'app-flow', 'grammar.yaml');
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

async function discoverHandlers(dir: string): Promise<Record<string, any>> {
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

const handlers = await discoverHandlers('handlers');
const effectHandlers = await discoverHandlers('effects');

// ── Boot ────────────────────────────────────────────────────

const handlerCount = Object.keys(handlers).length;
const effectCount = Object.keys(effectHandlers).length;

console.log(`Booting ${appDir}`);
console.log(`  Blueprint: ${blueprintPath}`);
console.log(`  Grammar:   ${grammarPath}`);
console.log(`  Handlers:  ${handlerCount} (${Object.keys(handlers).join(', ')})`);
console.log(`  Effects:   ${effectCount} (${Object.keys(effectHandlers).join(', ')})`);

const entry = createAppFlowEntry({ grammarYaml, blueprintYaml, handlers, effectHandlers });
const app = await boot({ grammar: entry.grammar, parsedBlueprint: entry.parsedBlueprint, checkParser: entry.checkParser });

// ── Serve ───────────────────────────────────────────────────

const servable = toServable(app);
const server = await serve(servable, { port });

console.log(`\nVict listening on ${server.url}`);
console.log(`Routes: GET /grammar | GET /state | GET /graph | POST /execute | POST /edit | POST /test/:id | POST /check | GET /trace/:id | GET /event-log | DELETE /event-log`);
