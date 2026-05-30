// ============================================================
// SvelteKit server load — reads Vict config and passes to client
// ============================================================
//
// This template is scaffolded by `vict init --adapter kit-svelte`.
// It discovers language grammars by scanning for blueprint files
// that match the language entries in app.yaml.
//
// Convention:
//   - blueprint.yaml      → app language
//   - blueprint-<id>.yaml → additional language (e.g. blueprint-ai.yaml)
//   - layout.yaml         → layout (required by kit-svelte)
//   - handlers/           → handler modules for app language

import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Root of the Vict app (two dirs up from src/routes)
const APP_ROOT = resolve(__dirname, '../../');

export async function load() {
  // Read the app configuration
  const appYaml = readFileSync(resolve(APP_ROOT, 'app.yaml'), 'utf-8');
  const layoutYaml = readFileSync(resolve(APP_ROOT, 'layout.yaml'), 'utf-8');

  // Build grammar entries from convention:
  //   - blueprint.yaml always exists for the app language
  //   - blueprint-<id>.yaml for additional languages
  //   - layout.yaml is handled separately by bootVict
  const grammars: Record<string, { grammarYaml: string; blueprintYaml: string; handlers?: any }> = {};

  // App language — always present
  const grammarFiles: Record<string, string> = {
    app: resolve(APP_ROOT, '../lang-app/grammar.yaml'),
  };

  // Scan for additional blueprint files
  const fs = await import('node:fs');
  const path = await import('node:path');
  const handlersDir = resolve(APP_ROOT, 'handlers');

  // Additional languages from app.yaml directories
  // Convention: if lang-<id>/ exists, add it
  const langDir = resolve(APP_ROOT, '..');
  const entries = fs.readdirSync(langDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory() && entry.name.startsWith('lang-')) {
      const langId = entry.name.slice(4); // strip 'lang-'
      if (langId === 'app') continue; // app handled separately
      const grammarPath = path.join(langDir, entry.name, 'grammar.yaml');
      if (fs.existsSync(grammarPath)) {
        grammarFiles[langId] = grammarPath;
      }
    }
  }

  // Load each grammar
  for (const [id, grammarPath] of Object.entries(grammarFiles)) {
    const blueprintPath = id === 'app'
      ? resolve(APP_ROOT, 'blueprint.yaml')
      : resolve(APP_ROOT, `blueprint-${id}.yaml`);

    // Skip if no blueprint file exists
    if (!fs.existsSync(blueprintPath)) continue;

    const entry: { grammarYaml: string; blueprintYaml: string; handlers?: any } = {
      grammarYaml: readFileSync(grammarPath, 'utf-8'),
      blueprintYaml: readFileSync(blueprintPath, 'utf-8'),
    };

    // App language gets handler modules
    if (id === 'app' && fs.existsSync(handlersDir)) {
      // In SvelteKit, use import.meta.glob for handler auto-discovery
      // This is a static reference — SvelteKit resolves it at build time
      entry.handlers = import.meta.glob('./handlers/*.ts', { eager: true });
    }

    grammars[id] = entry;
  }

  return {
    appYaml,
    grammars,
    layoutYaml,
  };
}