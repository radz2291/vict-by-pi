// ============================================================
// SCAFFOLD — Generates project skeletons from language setup
// ============================================================
//
// Reads grammar.yaml `setup` sections from specified languages
// and generates a complete project skeleton. Data-driven: new
// languages teach the scaffold without touching scaffold code.
//
// Usage:
//   import { scaffold } from './scaffold.js';
//   scaffold('my-app', ['app', 'supabase'], '/path/to/vict');
//
// Or via CLI:
//   vict init my-app --languages app,supabase

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { createRequire } from 'node:module';

// js-yaml is a dependency of @vict/grammar which we already depend on.
// Use createRequire to load it synchronously in ESM context.
const require = createRequire(import.meta.url);
const yamlLib = require('js-yaml');

function loadYaml(content: string): any {
  return yamlLib.load(content);
}

// ── Adapter Types ──────────────────────────────────────────────

interface AdapterDependency {
  package: string;
  version?: string;
  dev?: boolean;
}

interface AdapterFile {
  path: string;
  template: string;
}

interface AdapterInfo {
  /** Adapter name (e.g., 'kit-svelte') */
  name: string;
  /** Adapter directory path */
  dirPath: string;
  /** Condition: which language(s) must be present */
  condition: string;
  /** Dependencies to add to package.json */
  dependencies: AdapterDependency[];
  /** Files to copy from templates */
  files: AdapterFile[];
  /** Raw adapter.yaml data for reference */
  raw: any;
}

// ── Types ──────────────────────────────────────────────────

interface SetupConfigEntry {
  key: string;
  description: string;
  required: boolean;
  env?: string;
  secret?: boolean;
}

interface SetupBlueprint {
  description: string;
  default?: boolean;
}

interface SetupExtraFile {
  path: string;
  description: string;
  condition?: string;
}

interface LanguageSetup {
  config?: SetupConfigEntry[];
  handlers?: boolean;
  blueprints?: SetupBlueprint[];
  'extra-files'?: SetupExtraFile[];
}

interface LanguageInfo {
  /** The grammar id (grammar.yaml name field) */
  grammarName: string;
  /** The grammar id used in app.yaml (e.g., 'app', 'supabase') */
  grammarId: string;
  /** The npm package name (e.g., '@vict/lang-app') */
  packageName: string;
  /** The directory name in the monorepo (e.g., 'lang-app') */
  dirName: string;
  /** Parsed setup section */
  setup: LanguageSetup;
  /** The language types (for reference) */
  typeCount: number;
}

interface ScaffoldResult {
  success: boolean;
  directory: string;
  files: string[];
  errors: string[];
  warnings: string[];
  nextSteps: string[];
}

// ── Condition evaluation ────────────────────────────────────

const LANGUAGE_ID_MAP: Record<string, string> = {
  'app': 'app',
  'ai': 'ai',
  'space': 'space',
  'supabase': 'supabase',
};

/**
 * Check if an adapter's condition is satisfied by the given language list.
 *
 * Condition rules:
 *   'space'           → language list must contain 'space'
 *   '[app, supabase]' → language list must contain ALL listed languages
 *   'always'          → always satisfied
 */
function isConditionMet(condition: string, languageNames: string[]): boolean {
  if (condition === 'always') return true;

  // Try parsing as JSON array (e.g., '[app, supabase]')
  let required: string[];
  if (condition.startsWith('[')) {
    try {
      required = JSON.parse(condition);
    } catch {
      // Not valid JSON, treat as single language name
      required = [condition];
    }
  } else {
    required = [condition];
  }

  // Map language aliases to IDs for comparison
  const languageIds = new Set(
    languageNames.map(n => LANGUAGE_ID_MAP[n] ?? n)
  );

  // ALL required languages must be present
  return required.every(req => languageIds.has(req));
}

// ── Adapter discovery ──────────────────────────────────────

/**
 * Discover adapter packages in the monorepo.
 * Scans all directories for adapter.yaml files.
 */
export function discoverAdapters(victRoot: string): AdapterInfo[] {
  const adapters: AdapterInfo[] = [];

  let items: import('node:fs').Dirent[];
  try {
    items = readdirSync(victRoot, { withFileTypes: true });
  } catch {
    return adapters;
  }

  for (const item of items) {
    if (!item.isDirectory()) continue;

    const adapterYamlPath = join(victRoot, item.name, 'adapter.yaml');
    if (!existsSync(adapterYamlPath)) continue;

    try {
      const content = readFileSync(adapterYamlPath, 'utf-8');
      const parsed = loadYaml(content) as any;

      if (!parsed?.adapter?.name) continue;

      const scaffold = parsed.scaffold ?? {};
      const deps: AdapterDependency[] = (scaffold.dependencies ?? []).map((d: any) => ({
        package: d.package,
        version: d.version,
        dev: d.dev ?? false,
      }));

      const files: AdapterFile[] = (scaffold.files ?? []).map((f: any) => ({
        path: f.path,
        template: f.template,
      }));

      adapters.push({
        name: parsed.adapter.name,
        dirPath: join(victRoot, item.name),
        condition: scaffold.condition ?? 'always',
        dependencies: deps,
        files,
        raw: parsed,
      });
    } catch {
      // Skip adapters with parse errors
    }
  }

  return adapters;
}

// ── Scaffold with adapter support ─────────────────────────────

export interface ScaffoldOptions {
  /** Adapter names to include (e.g., ['kit-svelte']) */
  adapters?: string[];
}

// ── Language name mapping ──────────────────────────────────

const LANGUAGE_ALIASES: Record<string, string> = {
  'app': 'lang-app',
  'ai': 'lang-ai',
  'space': 'lang-space',
  'supabase': 'lang-supabase',
};

const GRAMMAR_NAME_TO_ID: Record<string, string> = {
  'ara-app': 'app',
  'pi-chat': 'ai',
  'supabase': 'supabase',
  'layout': 'space',
};

const DIR_TO_PACKAGE: Record<string, string> = {
  'lang-app': '@vict/lang-app',
  'lang-ai': '@vict/lang-ai',
  'lang-space': '@vict/lang-space',
  'lang-supabase': '@vict/lang-supabase',
};

// ── Main scaffold function ─────────────────────────────────

export function scaffold(
  appName: string,
  languageNames: string[],
  victRoot: string,
  targetBase?: string,
  options?: ScaffoldOptions,
): ScaffoldResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const files: string[] = [];
  const nextSteps: string[] = [];

  // 1. Validate app name
  if (!appName || !/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(appName)) {
    return {
      success: false,
      directory: '',
      files: [],
      errors: [`Invalid app name: "${appName}". Use letters, numbers, hyphens, underscores. Must start with a letter.`],
      warnings: [],
      nextSteps: [],
    };
  }

  // 2. Resolve target directory
  const targetDir = targetBase ? resolve(targetBase, appName) : resolve(appName);

  if (existsSync(targetDir)) {
    return {
      success: false,
      directory: targetDir,
      files: [],
      errors: [`Directory already exists: ${targetDir}. Remove it or choose a different name.`],
      warnings: [],
      nextSteps: [],
    };
  }

  // 3. Resolve language info
  const languages: LanguageInfo[] = [];

  for (const name of languageNames) {
    const dirName = LANGUAGE_ALIASES[name] ?? (name.startsWith('lang-') ? name : null);

    if (!dirName) {
      errors.push(`Unknown language: "${name}". Available: app, ai, space, supabase`);
      continue;
    }

    const grammarPath = resolve(victRoot, dirName, 'grammar.yaml');
    if (!existsSync(grammarPath)) {
      errors.push(`Language not found: "${name}" (expected grammar.yaml at ${grammarPath})`);
      continue;
    }

    try {
      const grammarYaml = readFileSync(grammarPath, 'utf-8');
      const parsed = loadYaml(grammarYaml) as any;

      if (!parsed?.grammar?.name) {
        errors.push(`Invalid grammar.yaml for "${name}": missing grammar.name`);
        continue;
      }

      const grammarName = parsed.grammar.name;
      const grammarId = GRAMMAR_NAME_TO_ID[grammarName] ?? grammarName;
      const packageName = DIR_TO_PACKAGE[dirName] ?? `@vict/lang-${grammarId}`;
      const setupSection: LanguageSetup = parsed.grammar.setup ?? {};
      const typeCount = parsed.grammar.types?.length ?? 0;

      languages.push({
        grammarName,
        grammarId,
        packageName,
        dirName,
        setup: setupSection,
        typeCount,
      });
    } catch (err) {
      errors.push(`Failed to read grammar.yaml for "${name}": ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (errors.length > 0) {
    return {
      success: false,
      directory: targetDir,
      files,
      errors,
      warnings,
      nextSteps: [],
    };
  }

  if (languages.length === 0) {
    return {
      success: false,
      directory: targetDir,
      files: [],
      errors: ['No languages specified. Use --languages app, or --languages app,supabase'],
      warnings: [],
      nextSteps: [],
    };
  }

  // 4. Create directory
  mkdirSync(targetDir, { recursive: true });

  // 5. Generate files
  try {
    // --- app.yaml ---
    const appYaml = generateAppYaml(appName, languages);
    writeFileSync(join(targetDir, 'app.yaml'), appYaml, 'utf-8');
    files.push('app.yaml');

    // --- package.json ---
    const packageJson = generatePackageJson(appName, languages);
    writeFileSync(join(targetDir, 'package.json'), packageJson, 'utf-8');
    files.push('package.json');

    // --- tsconfig.json ---
    const tsconfig = generateTsconfig();
    writeFileSync(join(targetDir, 'tsconfig.json'), tsconfig, 'utf-8');
    files.push('tsconfig.json');

    // --- Blueprint files ---
    // Naming convention:
    //   Single language: blueprint.yaml
    //   Multi-language: first language → blueprint.yaml, others → blueprint-<grammarId>.yaml
    const writtenFiles = new Set<string>();

    for (let langIdx = 0; langIdx < languages.length; langIdx++) {
      const lang = languages[langIdx];
      const blueprints = lang.setup.blueprints ?? [{ description: `${lang.grammarName} flows`, default: true }];

      // Determine the blueprint filename for this language
      let bpFileName: string;
      if (languages.length === 1) {
        bpFileName = 'blueprint.yaml';
      } else if (langIdx === 0) {
        bpFileName = 'blueprint.yaml';
      } else {
        bpFileName = `blueprint-${lang.grammarId}.yaml`;
      }

      if (!writtenFiles.has(bpFileName)) {
        const bpDesc = blueprints[0]?.description ?? `${lang.grammarName} flows`;
        const bpContent = generateBlueprint(appName, bpDesc);
        writeFileSync(join(targetDir, bpFileName), bpContent, 'utf-8');
        files.push(bpFileName);
        writtenFiles.add(bpFileName);
      }
    }

    // --- .env.example ---
    const allConfig = languages.flatMap(l => (l.setup.config ?? []).map(c => ({ ...c, _lang: l.grammarId })));
    if (allConfig.length > 0) {
      const envContent = generateEnvExample(allConfig);
      writeFileSync(join(targetDir, '.env.example'), envContent, 'utf-8');
      files.push('.env.example');
      writtenFiles.add('.env.example');
    }

    // --- handlers/ directory ---
    if (languages.some(l => l.setup.handlers === true)) {
      const handlersDir = join(targetDir, 'handlers');
      mkdirSync(handlersDir, { recursive: true });
      writeFileSync(join(handlersDir, '.gitkeep'), '', 'utf-8');
      files.push('handlers/.gitkeep');
    }

    // --- Extra files ---
    for (const lang of languages) {
      const extraFiles = lang.setup['extra-files'] ?? [];
      for (const ef of extraFiles) {
        // Skip files already generated by other mechanisms
        if (ef.path === 'handlers/.gitkeep') continue; // handled by handlers dir creation
        if (ef.path === '.env.example' && writtenFiles.has('.env.example')) continue; // handled by config generation
        const filePath = join(targetDir, ef.path);
        const fileDir = dirname(filePath);
        if (!existsSync(fileDir)) {
          mkdirSync(fileDir, { recursive: true });
        }
        const content = generateExtraFile(ef);
        writeFileSync(filePath, content, 'utf-8');
        files.push(ef.path);
        writtenFiles.add(ef.path);
      }
    }

    // 6. Handle adapters (--adapter flag)
    const adapterNames = options?.adapters ?? [];
    if (adapterNames.length > 0) {
      const allAdapters = discoverAdapters(victRoot);

      for (const adapterName of adapterNames) {
        const adapter = allAdapters.find(a => a.name === adapterName);

        if (!adapter) {
          errors.push(`Unknown adapter: "${adapterName}". ${allAdapters.length > 0 ? `Available: ${allAdapters.map(a => a.name).join(', ')}` : 'No adapters found. Make sure adapter.yaml exists in the adapter package directory.'}`);
          continue;
        }

        // Check condition against language list
        if (!isConditionMet(adapter.condition, languageNames)) {
          const conditionDesc = adapter.condition === 'always'
            ? '(always)'
            : `requires: ${adapter.condition}`;
          errors.push(`Adapter "${adapterName}" condition not met (${conditionDesc}). Add the required language(s) to --languages.`);
          continue;
        }

        // Add adapter dependencies to package.json
        // We need to read the current package.json and merge in deps
        const pkgPath = join(targetDir, 'package.json');
        if (existsSync(pkgPath)) {
          const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8'));
          for (const dep of adapter.dependencies) {
            if (dep.dev) {
              pkg.devDependencies = pkg.devDependencies ?? {};
              pkg.devDependencies[dep.package] = dep.version ?? `file:../${adapterName}`;
            } else {
              pkg.dependencies[dep.package] = dep.version ?? `file:../${adapterName}`;
            }
          }
          writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf-8');
        }

        // Copy template files
        for (const file of adapter.files) {
          const templatePath = resolve(adapter.dirPath, file.template);
          if (!existsSync(templatePath)) {
            warnings.push(`Adapter template not found: ${file.template} (expected at ${templatePath})`);
            continue;
          }

          const targetPath = join(targetDir, file.path);
          const targetDir2 = dirname(targetPath);
          if (!existsSync(targetDir2)) {
            mkdirSync(targetDir2, { recursive: true });
          }

          try {
            const content = readFileSync(templatePath, 'utf-8');
            writeFileSync(targetPath, content, 'utf-8');
            files.push(file.path);
          } catch (err) {
            errors.push(`Failed to copy adapter template ${file.template}: ${err instanceof Error ? err.message : String(err)}`);
          }
        }
      }

      // If adapter errors occurred, return failure
      if (errors.length > 0) {
        return {
          success: false,
          directory: targetDir,
          files,
          errors,
          warnings,
          nextSteps: [],
        };
      }

      // Generate +page.server.ts dynamically based on selected languages
      // This file reads YAML configs and builds grammar entries for bootVict()
      const hasKitSvelte = adapterNames.includes('kit-svelte');
      if (hasKitSvelte) {
        const pageServerDir = join(targetDir, 'src', 'routes');
        if (!existsSync(pageServerDir)) {
          mkdirSync(pageServerDir, { recursive: true });
        }

        // Build grammar entry lines
        const grammarEntries: string[] = [];
        const grammarImports: string[] = [];

        for (const lang of languages) {
          const grammarDir = lang.dirName; // e.g., 'lang-app'
          const langId = lang.grammarId; // e.g., 'app'
          // Handlers only for the app language
          if (langId === 'app') {
            grammarEntries.push(`      app: {
        grammarYaml: readFileSync(resolve(APP_ROOT, '../${grammarDir}/grammar.yaml'), 'utf-8'),
        blueprintYaml: readFileSync(resolve(APP_ROOT, 'blueprint.yaml'), 'utf-8'),
        handlers: import.meta.glob('./handlers/*.ts', { eager: true }),
      },`);
          } else if (langId === 'space') {
            // Space is handled separately by bootVict (layout grammar)
            continue;
          } else {
            grammarEntries.push(`      ${langId}: {
        grammarYaml: readFileSync(resolve(APP_ROOT, '../${grammarDir}/grammar.yaml'), 'utf-8'),
        blueprintYaml: readFileSync(resolve(APP_ROOT, 'blueprint-${langId}.yaml'), 'utf-8'),
      },`);
          }
        }

        const pageServerContent = `import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const APP_ROOT = resolve(__dirname, '../../');

export async function load() {
  const appYaml = readFileSync(resolve(APP_ROOT, 'app.yaml'), 'utf-8');
  const layoutYaml = readFileSync(resolve(APP_ROOT, 'layout.yaml'), 'utf-8');

  const grammars = {
${grammarEntries.join('\n')}
  };

  return { appYaml, grammars, layoutYaml };
}
`;

        writeFileSync(join(pageServerDir, '+page.server.ts'), pageServerContent, 'utf-8');
        files.push('src/routes/+page.server.ts');
      }
    }

    // 7. Build next steps
    nextSteps.push(`cd ${appName}`);
    nextSteps.push('npm install');

    if (allConfig.length > 0) {
      nextSteps.push('cp .env.example .env  # then fill in your credentials');
    }

    const hasHandlers = languages.some(l => l.setup.handlers === true);
    if (hasHandlers) {
      nextSteps.push('# Add handler files to handlers/ directory');
    }

    // If an adapter was applied that includes a dev server, mention it
    const hasAdapter = adapterNames.length > 0;
    if (hasAdapter) {
      nextSteps.push('npm run dev  # start SvelteKit dev server');
    } else {
      nextSteps.push('npx tsx ../runtime/src/cli.ts . --port=4321');
    }

    if (languages.length > 1) {
      nextSteps.push('# Edit app.yaml to add cross-connections between languages');
    }

    return {
      success: true,
      directory: targetDir,
      files,
      errors: [],
      warnings,
      nextSteps,
    };
  } catch (err) {
    return {
      success: false,
      directory: targetDir,
      files,
      errors: [`Failed to generate files: ${err instanceof Error ? err.message : String(err)}`],
      warnings,
      nextSteps: [],
    };
  }
}

// ── File generators ────────────────────────────────────────

function generateAppYaml(appName: string, languages: LanguageInfo[]): string {
  const lines: string[] = [];
  lines.push(`app:`);
  lines.push(`  name: ${appName}`);
  lines.push('');

  lines.push('grammars:');
  for (let i = 0; i < languages.length; i++) {
    const lang = languages[i];
    const bpFileName = languages.length === 1 ? 'blueprint.yaml'
      : i === 0 ? 'blueprint.yaml'
      : `blueprint-${lang.grammarId}.yaml`;

    lines.push(`  - id: ${lang.grammarId}`);
    lines.push(`    file: ../${lang.dirName}/grammar.yaml`);

    // Config entries
    if (lang.setup.config && lang.setup.config.length > 0) {
      lines.push('    config:');
      for (const c of lang.setup.config) {
        if (c.env) {
          lines.push(`      ${c.key}: "\${${c.env}}"`);
        } else {
          lines.push(`      ${c.key}: ""  # ${c.description}`);
        }
      }
    }

    lines.push('');
  }

  lines.push('blueprints:');
  for (let i = 0; i < languages.length; i++) {
    const lang = languages[i];
    const bpFileName = languages.length === 1 ? 'blueprint.yaml'
      : i === 0 ? 'blueprint.yaml'
      : `blueprint-${lang.grammarId}.yaml`;

    lines.push(`  - grammar: ${lang.grammarId}`);
    lines.push(`    file: ${bpFileName}`);
  }

  lines.push('');
  if (languages.length > 1) {
    lines.push('cross-connections: []  # Add type pairs between languages, e.g.:');
    const first = languages[0];
    const second = languages[1];
    lines.push(`  # - from: ${first.grammarId}.source`);
    lines.push(`  #   to: ${second.grammarId}.${second.grammarName === 'supabase' ? 'query' : 'sink'}`);
  } else {
    lines.push('# cross-connections: []  # Only needed for multi-language apps');
  }

  lines.push('');
  if (languages.length > 1) {
    lines.push('cross-flows: []  # Add wires between specific pieces across languages');
  } else {
    lines.push('# cross-flows: []  # Only needed for multi-language apps');
  }

  return lines.join('\n') + '\n';
}

function generatePackageJson(appName: string, languages: LanguageInfo[]): string {
  const deps: Record<string, string> = {
    '@vict/runtime': 'file:../runtime',
  };

  for (const lang of languages) {
    deps[lang.packageName] = `file:../${lang.dirName}`;
  }

  const pkg = {
    name: appName,
    version: '0.1.0',
    type: 'module',
    scripts: {
      start: 'npx tsx ../runtime/src/cli.ts . --port=4321',
      vict: 'npx tsx ../agent/src/cli.ts',
    },
    dependencies: deps,
    devDependencies: {
      'typescript': '^5.7.0',
    },
  };

  return JSON.stringify(pkg, null, 2) + '\n';
}

function generateTsconfig(): string {
  const tsconfig = {
    compilerOptions: {
      target: 'ES2022',
      module: 'ES2022',
      moduleResolution: 'bundler',
      esModuleInterop: true,
      strict: true,
      skipLibCheck: true,
      outDir: './dist',
      rootDir: '.',
    },
    include: ['handlers/**/*.ts'],
    exclude: ['node_modules'],
  };

  return JSON.stringify(tsconfig, null, 2) + '\n';
}

function generateBlueprint(appName: string, description: string): string {
  return `app:
  name: ${appName}

# ${description}
pieces: []
flows: []
effects: []
`;
}

function generateEnvExample(configEntries: Array<SetupConfigEntry & { _lang: string }>): string {
  const lines: string[] = [];
  lines.push('# Environment variables for your Vict app');
  lines.push('# Copy this file to .env and fill in the values');
  lines.push('');

  for (const entry of configEntries) {
    lines.push(`# ${entry.description} (${entry._lang})`);
    if (entry.required) {
      lines.push(`${entry.env ?? entry.key}=  # REQUIRED`);
    } else {
      lines.push(`${entry.env ?? entry.key}=  # optional`);
    }
    lines.push('');
  }

  return lines.join('\n');
}

function generateExtraFile(ef: SetupExtraFile): string {
  const lines: string[] = [];
  lines.push(`# ${ef.description}`);
  if (ef.condition) {
    lines.push(`# Condition: ${ef.condition}`);
  }
  lines.push('');
  return lines.join('\n');
}

// ── Language discovery ─────────────────────────────────────

export interface LanguageDiscoveryEntry {
  name: string;
  dirName: string;
  grammarName: string;
  typeCount: number;
}

/**
 * Discover available languages in the monorepo.
 * Scans for lang-* directories with grammar.yaml files.
 */
export function discoverLanguages(victRoot: string): LanguageDiscoveryEntry[] {
  const entries: LanguageDiscoveryEntry[] = [];

  // Use already-imported fs since we have it at the top
  let items: import('node:fs').Dirent[];
  try {
    items = readdirSync(victRoot, { withFileTypes: true });
  } catch (err) {
    // Cannot read directory
    return entries;
  }

  for (const item of items) {
    if (!item.isDirectory() || !item.name.startsWith('lang-')) continue;

    const grammarPath = join(victRoot, item.name, 'grammar.yaml');
    if (!existsSync(grammarPath)) continue;

    try {
      const content = readFileSync(grammarPath, 'utf-8');
      const parsed = loadYaml(content) as any;
      const grammarName = parsed?.grammar?.name ?? '';
      const typeCount = parsed?.grammar?.types?.length ?? 0;

      entries.push({
        name: item.name.replace('lang-', ''),
        dirName: item.name,
        grammarName,
        typeCount,
      });
    } catch {
      // Skip languages with parse errors
    }
  }

  return entries;
}
