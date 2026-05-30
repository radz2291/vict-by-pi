// ============================================================
// SvelteKit server load — reads layout YAML, passes to client
// ============================================================
//
// This template is scaffolded by `vict init --adapter kit-svelte`.
//
// Architecture:
//   - Vict CLI server runs the engine (boots grammars, executes flows)
//   - SvelteKit renders the UI (browser-side)
//   - This file runs server-side in Node.js, reads layout YAML,
//     parses screens, and passes them to the client
//
// The client-side +page.svelte uses connectVict() to talk to
// the Vict server via HTTP. No grammar construction here.

import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Root of the Vict app (two dirs up from src/routes)
const APP_ROOT = resolve(__dirname, '../../');

export async function load() {
  // Read layout YAML — screens are parsed server-side
  const layoutPath = resolve(APP_ROOT, 'layout.yaml');
  let screens: any[] = [];

  if (existsSync(layoutPath)) {
    const layoutYaml = readFileSync(layoutPath, 'utf-8');

    // Parse layout using lang-space's parser
    // Dynamic import to avoid bundling lang-space in the client
    const { parseLayoutBlueprint } = await import('@vict/lang-space');
    const parsedLayout = parseLayoutBlueprint(layoutYaml);
    screens = parsedLayout.screens;
  }

  return {
    screens,
  };
}
